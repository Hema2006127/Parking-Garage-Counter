/*
 * ============================================================================
 *  Smart Parking Management System  (Project #34 - Parking Garage Counter)
 *  Board: Arduino Uno R3        Simulator: Wokwi (VS Code extension)
 * ============================================================================
 *  PHASE 4 - Core parking counter
 *    - Entrance / exit ultrasonic detection (TRIG via 74HC595, ECHO direct)
 *    - Independent lane state machines (entrance and exit)
 *    - Counting rules: never negative, never above capacity
 *    - 16x2 I2C LCD status screen + temporary event messages
 *  PHASE 6 - Barriers, LEDs, buzzer
 *    - Two servo barriers (0 deg closed, 90 deg open)
 *    - Green / yellow / red LEDs through the 74HC595
 *    - Non-blocking buzzer patterns with priorities
 *  PHASE 7 - Keypad admin mode (password 1234)
 *    - Set capacity, reset statistics, view totals, reset count, restart
 *  PHASE 8 - EEPROM persistence
 *    - Capacity, parked cars and totals survive a restart (validated)
 *
 *  All functions listed in the project specification are implemented.
 * ============================================================================
 */

#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <Servo.h>
#include <Keypad.h>
#include <EEPROM.h>
#include <avr/wdt.h>

// ============================================================================
// 1. PIN MAP  -  must match diagram.json exactly
// ============================================================================
const uint8_t PIN_SERVO_ENTRANCE = 10;  // Entrance barrier servo
const uint8_t PIN_SERVO_EXIT     = 11;  // Exit barrier servo
const uint8_t PIN_ECHO_ENTRANCE  = 12;  // Entrance HC-SR04 ECHO
const uint8_t PIN_ECHO_EXIT      = 13;  // Exit HC-SR04 ECHO
const uint8_t PIN_BUZZER         = A0;  // Buzzer (+)
const uint8_t PIN_SR_DATA        = A1;  // 74HC595 DS   (serial data)
const uint8_t PIN_SR_CLOCK       = A2;  // 74HC595 SHCP (shift clock)
const uint8_t PIN_SR_LATCH       = A3;  // 74HC595 STCP (latch)
// Used in Phase 7: keypad rows D2-D5, columns D6-D9.
// LCD uses the hardware I2C pins A4 (SDA) / A5 (SCL).

// 74HC595 output bit numbers (Q0..Q7)
const uint8_t SR_LED_GREEN     = 0;     // Q0
const uint8_t SR_LED_YELLOW    = 1;     // Q1
const uint8_t SR_LED_RED       = 2;     // Q2
const uint8_t SR_TRIG_ENTRANCE = 3;     // Q3 -> entrance HC-SR04 TRIG
const uint8_t SR_TRIG_EXIT     = 4;     // Q4 -> exit HC-SR04 TRIG
const uint8_t SR_LED_MASK      = (1 << SR_LED_GREEN) | (1 << SR_LED_YELLOW) | (1 << SR_LED_RED);

// ============================================================================
// 2. CONFIGURATION CONSTANTS
// ============================================================================
const uint8_t  DEFAULT_CAPACITY      = 10;
const uint8_t  MIN_CAPACITY          = 1;
const uint8_t  MAX_CAPACITY          = 99;     // 2 digits on the LCD

const uint16_t DETECT_DISTANCE_CM    = 50;     // closer than this = vehicle
const uint16_t CLEAR_DISTANCE_CM     = 70;     // farther than this = no vehicle
const uint16_t NO_ECHO_CM            = 999;    // "nothing in range"
const uint8_t  DETECT_CONFIRM_COUNT  = 3;      // 3 readings x 60 ms = 180 ms
const uint8_t  CLEAR_CONFIRM_COUNT   = 5;      // 5 readings x 60 ms = 300 ms

const unsigned long SENSOR_INTERVAL_MS = 30;   // sensors alternate -> each every 60 ms
const unsigned long ECHO_START_TIMEOUT_US = 5000; // ECHO must start within 5 ms
const unsigned long ECHO_TIMEOUT_US    = 12000;// ~2 m; farther = no vehicle
const unsigned int  TRIG_PULSE_US      = 10;   // HC-SR04 needs >= 10 us

const unsigned long GATE_CLOSE_TIME_MS = 1000; // time for the barrier to close
const unsigned long COOLDOWN_MS        = 1000; // lane rests before re-arming
const unsigned long MESSAGE_TIME_MS    = 2000; // event messages on the LCD

const uint8_t GATE_CLOSED_ANGLE = 0;
const uint8_t GATE_OPEN_ANGLE   = 90;

const char          ADMIN_PASSWORD[]  = "1234";
const uint8_t       MAX_INPUT_LENGTH  = 8;
const unsigned long ADMIN_TIMEOUT_MS  = 30000; // leave admin after 30 s idle
const unsigned long MENU_SCROLL_MS    = 1500;  // menu items rotate on line 2

const int     EEPROM_ADDRESS = 0;
const uint8_t EEPROM_MAGIC   = 0x5A;
const uint8_t EEPROM_VERSION = 1;

const bool          PRINT_DISTANCES        = true;  // Serial debug for testing
const unsigned long DISTANCE_PRINT_MS      = 1000;

// ============================================================================
// 3. TYPES - lane state machine
// ============================================================================
enum LaneState : uint8_t {
  LANE_IDLE,       // waiting for a vehicle
  LANE_GATE_OPEN,  // vehicle allowed, waiting for it to pass
  LANE_DENIED,     // vehicle present but not allowed (full / empty)
  LANE_CLOSING,    // vehicle passed, barrier closing
  LANE_COOLDOWN    // short rest before the lane can detect again
};

enum LaneEvent : uint8_t {
  EVENT_NONE,
  EVENT_ALLOWED,   // a vehicle may pass -> open barrier
  EVENT_DENIED,    // a vehicle was refused (fires ONCE per vehicle)
  EVENT_PASSED     // the vehicle has passed -> count it (fires ONCE)
};

// Everything one lane needs. The entrance and exit each own one instance,
// so the two state machines never share or read each other's variables.
struct Lane {
  const char   *name;
  uint8_t       trigBit;          // 74HC595 bit that drives TRIG
  uint8_t       echoPin;          // Arduino pin that reads ECHO
  LaneState     state;
  unsigned long stateStartMs;     // when the current state began
  bool          vehiclePresent;   // debounced detection result
  uint8_t       presentReadings;  // consecutive "close" readings
  uint8_t       clearReadings;    // consecutive "far" readings
  uint16_t      lastDistanceCm;
};

// Buzzer: a pattern is a list of steps; frequency 0 = silence.
struct BeepStep {
  uint16_t freqHz;
  uint16_t durationMs;
};

// Listed from LOWEST to HIGHEST priority. A pattern can interrupt
// a pattern of the same or lower priority, never a higher one.
enum BuzzerPattern : uint8_t {
  BUZZ_NONE,
  BUZZ_KEY,           // keypad click            (Phase 7)
  BUZZ_OK,            // entry / exit accepted
  BUZZ_ERROR,         // wrong password / value  (Phase 7)
  BUZZ_INVALID_EXIT,  // exit attempt while empty
  BUZZ_FULL           // entry attempt while full
};

// Admin mode screens (keypad menu)
enum AdminScreen : uint8_t {
  ADMIN_OFF,            // normal operation
  ADMIN_PASSWORD_ENTRY, // typing the password
  ADMIN_MENU,           // choose 1..6
  ADMIN_SET_CAPACITY,   // typing a new capacity
  ADMIN_CONFIRM,        // "#=Yes *=No" for a reset / restart
  ADMIN_VIEW_ENTRIES,   // shows totalEntries
  ADMIN_VIEW_EXITS      // shows totalExits
};

enum AdminAction : uint8_t {
  ACTION_NONE,
  ACTION_RESET_STATS,
  ACTION_RESET_COUNT,
  ACTION_RESTART
};

// What is stored in EEPROM (13 bytes at address 0)
struct StoredData {
  uint8_t  magic;       // EEPROM_MAGIC when the block was written by us
  uint8_t  version;     // layout version
  uint8_t  capacity;
  uint8_t  vehicles;
  uint32_t entries;
  uint32_t exits;
  uint8_t  checksum;    // detects corrupted data
};

// ============================================================================
// 4. GLOBAL STATE
// ============================================================================
LiquidCrystal_I2C lcd(0x27, 16, 2);
Servo entranceServo;
Servo exitServo;
uint8_t entranceGateAngle = GATE_CLOSED_ANGLE;
uint8_t exitGateAngle     = GATE_CLOSED_ANGLE;

uint8_t  garageCapacity  = DEFAULT_CAPACITY;
uint8_t  currentVehicles = 0;
uint8_t  availableSpaces = DEFAULT_CAPACITY;
uint32_t totalEntries    = 0;
uint32_t totalExits      = 0;

Lane entranceLane = { "ENTRANCE", SR_TRIG_ENTRANCE, PIN_ECHO_ENTRANCE,
                      LANE_IDLE, 0, false, 0, 0, NO_ECHO_CM };
Lane exitLane     = { "EXIT",     SR_TRIG_EXIT,     PIN_ECHO_EXIT,
                      LANE_IDLE, 0, false, 0, 0, NO_ECHO_CM };

uint8_t shiftRegisterState = 0;      // RAM copy of the 8 outputs of the 595

unsigned long lastSensorReadMs    = 0;
bool          readEntranceNext    = true;
unsigned long lastDistancePrintMs = 0;

// LCD: cache of what is on screen (to avoid redrawing = no flicker)
char lcdCache[2][17] = { "", "" };
char messageLine1[17];
char messageLine2[17];
bool messageActive = false;
unsigned long messageStartMs = 0;

// Buzzer patterns
const BeepStep BEEPS_KEY[]          = { {2500, 30} };
const BeepStep BEEPS_OK[]           = { {1500, 80} };
const BeepStep BEEPS_ERROR[]        = { {300, 700} };
const BeepStep BEEPS_INVALID_EXIT[] = { {400, 500}, {0, 150}, {400, 500} };
const BeepStep BEEPS_FULL[]         = { {2000, 120}, {0, 80}, {2000, 120},
                                        {0, 80},    {2000, 120} };
#define STEPS(pattern) pattern, (uint8_t)(sizeof(pattern) / sizeof(pattern[0]))
struct PatternInfo { const BeepStep *steps; uint8_t count; };
const PatternInfo BUZZER_PATTERNS[] = {   // same order as enum BuzzerPattern
  { nullptr, 0 },
  { STEPS(BEEPS_KEY) },
  { STEPS(BEEPS_OK) },
  { STEPS(BEEPS_ERROR) },
  { STEPS(BEEPS_INVALID_EXIT) },
  { STEPS(BEEPS_FULL) },
};
// Keypad (rows D2-D5, columns D6-D9)
const byte KEYPAD_ROWS = 4;
const byte KEYPAD_COLS = 4;
char keyMap[KEYPAD_ROWS][KEYPAD_COLS] = {
  { '1', '2', '3', 'A' },
  { '4', '5', '6', 'B' },
  { '7', '8', '9', 'C' },
  { '*', '0', '#', 'D' }
};
byte keypadRowPins[KEYPAD_ROWS] = { 2, 3, 4, 5 };
byte keypadColPins[KEYPAD_COLS] = { 6, 7, 8, 9 };
Keypad keypad = Keypad(makeKeymap(keyMap), keypadRowPins, keypadColPins,
                       KEYPAD_ROWS, KEYPAD_COLS);

// Admin mode
AdminScreen   adminScreen   = ADMIN_OFF;
AdminAction   pendingAction = ACTION_NONE;
char          inputBuffer[MAX_INPUT_LENGTH + 1] = "";
uint8_t       inputLength   = 0;
unsigned long lastKeyMs     = 0;
unsigned long menuStartMs   = 0;
// Menu texts live in flash memory (PROGMEM) to save RAM.
const char MENU_1[] PROGMEM = "1 Set capacity";
const char MENU_2[] PROGMEM = "2 Reset stats";
const char MENU_3[] PROGMEM = "3 Total entries";
const char MENU_4[] PROGMEM = "4 Total exits";
const char MENU_5[] PROGMEM = "5 Reset count";
const char MENU_6[] PROGMEM = "6 Restart";
const char MENU_D[] PROGMEM = "D Exit";
const char *const MENU_ITEMS[] PROGMEM = {
  MENU_1, MENU_2, MENU_3, MENU_4, MENU_5, MENU_6, MENU_D
};
const uint8_t MENU_ITEM_COUNT = sizeof(MENU_ITEMS) / sizeof(MENU_ITEMS[0]);

BuzzerPattern activePattern = BUZZ_NONE;
uint8_t       activeStep    = 0;
unsigned long stepStartMs   = 0;

// ============================================================================
// 5. 74HC595 SHIFT REGISTER
// ============================================================================
// Sends the whole 8-bit state to the 595. The outputs change only on the
// latch rising edge, all at the same time, so unchanged bits never glitch.
void writeShiftRegister() {
  digitalWrite(PIN_SR_LATCH, LOW);
  shiftOut(PIN_SR_DATA, PIN_SR_CLOCK, MSBFIRST, shiftRegisterState);
  digitalWrite(PIN_SR_LATCH, HIGH);
}

void setOutputBit(uint8_t bit, bool on) {
  if (on) shiftRegisterState |=  (1 << bit);
  else    shiftRegisterState &= ~(1 << bit);
  writeShiftRegister();
}

// ============================================================================
// 6. COUNTER RULES
// ============================================================================
void updateAvailableSpaces() {
  availableSpaces = garageCapacity - currentVehicles;
}

bool canEnter() { return currentVehicles < garageCapacity; }
bool canExit()  { return currentVehicles > 0; }

bool registerEntry() {
  if (!canEnter()) {                       // safety guard, should not happen
    Serial.println(F("[COUNT] entry ignored: garage full"));
    return false;
  }
  currentVehicles++;
  totalEntries++;
  updateAvailableSpaces();
  saveDataToEEPROM();
  logCounters(F("[COUNT] vehicle entered"));
  return true;
}

bool registerExit() {
  if (!canExit()) {                        // safety guard, should not happen
    Serial.println(F("[COUNT] exit ignored: garage empty"));
    return false;
  }
  currentVehicles--;
  totalExits++;
  updateAvailableSpaces();
  saveDataToEEPROM();
  logCounters(F("[COUNT] vehicle exited"));
  return true;
}

void logCounters(const __FlashStringHelper *title) {
  Serial.print(title);
  Serial.print(F(" -> parked "));
  Serial.print(currentVehicles);
  Serial.print('/');
  Serial.print(garageCapacity);
  Serial.print(F(", available "));
  Serial.print(availableSpaces);
  Serial.print(F(", entries "));
  Serial.print(totalEntries);
  Serial.print(F(", exits "));
  Serial.println(totalExits);
}

// ============================================================================
// 7. ULTRASONIC SENSORS
// ============================================================================
// One measurement. Blocks at most ECHO_START_TIMEOUT_US + ECHO_TIMEOUT_US.
//
// Why not pulseIn()? pulseIn() first waits for the pin to be LOW. Writing the
// TRIG falling edge through the 74HC595 takes ~100 us, and if the sensor
// raises ECHO very quickly, ECHO is already HIGH when pulseIn() starts, so
// pulseIn() skips that pulse and times out (found in Phase 5 testing).
// This version accepts an ECHO that is already HIGH and times it from now.
uint16_t measureDistanceCm(Lane &lane) {
  setOutputBit(lane.trigBit, true);        // TRIG high (via 595)
  delayMicroseconds(TRIG_PULSE_US);
  setOutputBit(lane.trigBit, false);       // falling edge starts the ping

  unsigned long waitStartUs = micros();
  while (digitalRead(lane.echoPin) == LOW) {          // wait for ECHO to rise
    if (micros() - waitStartUs > ECHO_START_TIMEOUT_US) return NO_ECHO_CM;
  }
  unsigned long riseUs = micros();
  while (digitalRead(lane.echoPin) == HIGH) {         // time the HIGH pulse
    if (micros() - riseUs > ECHO_TIMEOUT_US) return NO_ECHO_CM;  // > ~2 m
  }
  return (micros() - riseUs) / 58;         // HC-SR04: cm = us / 58
}

// Debounce + hysteresis: turns raw distances into a stable yes/no.
void updatePresence(Lane &lane, uint16_t distanceCm) {
  if (distanceCm < DETECT_DISTANCE_CM) {
    lane.clearReadings = 0;
    if (lane.presentReadings < 255) lane.presentReadings++;
    if (lane.presentReadings >= DETECT_CONFIRM_COUNT) lane.vehiclePresent = true;
  } else if (distanceCm > CLEAR_DISTANCE_CM) {
    lane.presentReadings = 0;
    if (lane.clearReadings < 255) lane.clearReadings++;
    if (lane.clearReadings >= CLEAR_CONFIRM_COUNT) lane.vehiclePresent = false;
  } else {
    // 50..70 cm "hysteresis band": keep the previous decision
    lane.presentReadings = 0;
    lane.clearReadings = 0;
  }
}

void readLaneSensor(Lane &lane) {
  uint16_t distanceCm = measureDistanceCm(lane);
  lane.lastDistanceCm = distanceCm;

  bool wasPresent = lane.vehiclePresent;
  updatePresence(lane, distanceCm);

  if (lane.vehiclePresent != wasPresent) {
    Serial.print('[');
    Serial.print(lane.name);
    Serial.print(lane.vehiclePresent ? F("] vehicle detected at ")
                                     : F("] sensor clear at "));
    printDistance(distanceCm);
    Serial.println();
  }
}

void readEntranceSensor() { readLaneSensor(entranceLane); }
void readExitSensor()     { readLaneSensor(exitLane); }

void printDistance(uint16_t distanceCm) {
  if (distanceCm == NO_ECHO_CM) {
    Serial.print(F(">200 cm"));
  } else {
    Serial.print(distanceCm);
    Serial.print(F(" cm"));
  }
}

// ============================================================================
// 8. LANE STATE MACHINE (shared code, separate data per lane)
// ============================================================================
const __FlashStringHelper *laneStateName(LaneState state) {
  switch (state) {
    case LANE_IDLE:      return F("IDLE");
    case LANE_GATE_OPEN: return F("GATE_OPEN");
    case LANE_DENIED:    return F("DENIED");
    case LANE_CLOSING:   return F("CLOSING");
    case LANE_COOLDOWN:  return F("COOLDOWN");
  }
  return F("?");
}

void setLaneState(Lane &lane, LaneState newState) {
  Serial.print('[');
  Serial.print(lane.name);
  Serial.print(F("] "));
  Serial.print(laneStateName(lane.state));
  Serial.print(F(" -> "));
  Serial.println(laneStateName(newState));
  lane.state = newState;
  lane.stateStartMs = millis();
}

// Runs one step of a lane. passAllowed = the counting rule for this lane
// (canEnter() for the entrance, canExit() for the exit).
// Returns an event at most once per vehicle, so the caller can count,
// show messages or beep exactly once.
LaneEvent updateLaneState(Lane &lane, bool passAllowed) {
  unsigned long now = millis();

  switch (lane.state) {
    case LANE_IDLE:
      if (lane.vehiclePresent) {
        if (passAllowed) {
          setLaneState(lane, LANE_GATE_OPEN);
          return EVENT_ALLOWED;
        }
        setLaneState(lane, LANE_DENIED);
        return EVENT_DENIED;               // only on entering DENIED
      }
      break;

    case LANE_DENIED:
      if (!lane.vehiclePresent) {
        setLaneState(lane, LANE_IDLE);     // vehicle drove away
      } else if (passAllowed) {
        setLaneState(lane, LANE_GATE_OPEN);// e.g. a space became free
        return EVENT_ALLOWED;
      }
      break;                               // no repeated DENIED event

    case LANE_GATE_OPEN:
      if (!lane.vehiclePresent) {          // vehicle has driven through
        setLaneState(lane, LANE_CLOSING);
        return EVENT_PASSED;
      }
      break;

    case LANE_CLOSING:
      if (now - lane.stateStartMs >= GATE_CLOSE_TIME_MS) {
        setLaneState(lane, LANE_COOLDOWN);
      }
      break;

    case LANE_COOLDOWN:
      // The sensor already reported "clear" before CLOSING, so after the
      // rest period the lane re-arms. A vehicle seen now is a NEW vehicle.
      if (now - lane.stateStartMs >= COOLDOWN_MS) {
        setLaneState(lane, LANE_IDLE);
      }
      break;
  }
  return EVENT_NONE;
}

void handleVehicleEntry() {
  switch (updateLaneState(entranceLane, canEnter())) {
    case EVENT_ALLOWED:
      showMessage(F("ENTRY ALLOWED"), F("Welcome!"));
      playBuzzer(BUZZ_OK);
      break;
    case EVENT_DENIED:                     // happens once per waiting vehicle
      showMessage(F("GARAGE FULL"), F("Please wait"));
      Serial.println(F("[ENTRANCE] refused: garage full"));
      playBuzzer(BUZZ_FULL);
      break;
    case EVENT_PASSED:
      registerEntry();
      break;
    default:
      break;
  }
}

void handleVehicleExit() {
  switch (updateLaneState(exitLane, canExit())) {
    case EVENT_ALLOWED:
      showMessage(F("EXIT ALLOWED"), F("Goodbye!"));
      playBuzzer(BUZZ_OK);
      break;
    case EVENT_DENIED:                     // happens once per waiting vehicle
      showMessage(F("NO CARS INSIDE"), F("Exit refused"));
      Serial.println(F("[EXIT] refused: no cars inside"));
      playBuzzer(BUZZ_INVALID_EXIT);
      break;
    case EVENT_PASSED:
      registerExit();
      break;
    default:
      break;
  }
}

// ============================================================================
// 9. LCD
// ============================================================================
// Writes a line only if it differs from what is already displayed.
void lcdWriteLine(uint8_t row, const char *text) {
  char padded[17];
  snprintf_P(padded, sizeof(padded), PSTR("%-16s"), text);
  if (strcmp(padded, lcdCache[row]) != 0) {
    lcd.setCursor(0, row);
    lcd.print(padded);
    strcpy(lcdCache[row], padded);
  }
}

// Shows a temporary message for MESSAGE_TIME_MS, then the status returns.
void showMessage(const char *line1, const char *line2) {
  strncpy(messageLine1, line1, 16);
  messageLine1[16] = '\0';
  strncpy(messageLine2, line2, 16);
  messageLine2[16] = '\0';
  messageActive = true;
  messageStartMs = millis();
}

// Same functions for texts stored in flash with F("...") - saves RAM.
void copyFlashText(char *buffer, const __FlashStringHelper *text) {
  strncpy_P(buffer, (PGM_P)text, 16);
  buffer[16] = '\0';
}

void lcdWriteLine(uint8_t row, const __FlashStringHelper *text) {
  char buffer[17];
  copyFlashText(buffer, text);
  lcdWriteLine(row, buffer);
}

void showMessage(const __FlashStringHelper *line1, const char *line2) {
  char buffer[17];
  copyFlashText(buffer, line1);
  showMessage(buffer, line2);
}

void showMessage(const __FlashStringHelper *line1, const __FlashStringHelper *line2) {
  char buffer[17];
  copyFlashText(buffer, line2);
  showMessage(line1, buffer);
}

void updateLCD() {
  if (messageActive && millis() - messageStartMs >= MESSAGE_TIME_MS) {
    messageActive = false;
  }

  if (messageActive) {
    lcdWriteLine(0, messageLine1);
    lcdWriteLine(1, messageLine2);
    return;
  }

  if (adminScreen != ADMIN_OFF) {          // admin menu replaces the status
    drawAdminScreen();
    return;
  }

  char line[17];
  snprintf_P(line, sizeof(line), PSTR("Parking: %02u/%02u"),
           (unsigned)currentVehicles, (unsigned)garageCapacity);
  lcdWriteLine(0, line);

  if (availableSpaces == 0) {
    lcdWriteLine(1, F("GARAGE FULL"));
  } else {
    snprintf_P(line, sizeof(line), PSTR("Available: %02u"), (unsigned)availableSpaces);
    lcdWriteLine(1, line);
  }
}

// ============================================================================
// 10. BARRIERS (servos)
// ============================================================================
// The barrier is open only while its lane is in GATE_OPEN. The servo is
// written only when the target angle changes.
void setGate(Servo &servo, uint8_t &currentAngle, bool open, const char *laneName) {
  uint8_t target = open ? GATE_OPEN_ANGLE : GATE_CLOSED_ANGLE;
  if (target == currentAngle) return;
  servo.write(target);
  currentAngle = target;
  Serial.print('[');
  Serial.print(laneName);
  Serial.println(open ? F("] barrier OPEN") : F("] barrier CLOSED"));
}

void controlEntranceGate() {
  setGate(entranceServo, entranceGateAngle,
          entranceLane.state == LANE_GATE_OPEN, entranceLane.name);
}

void controlExitGate() {
  setGate(exitServo, exitGateAngle,
          exitLane.state == LANE_GATE_OPEN, exitLane.name);
}

// ============================================================================
// 11. LED INDICATORS (through the 74HC595)
// ============================================================================
//   Green : more than 50 % of the spaces are free
//   Yellow: 1 .. 50 % free
//   Red   : no free space
void updateLEDIndicators() {
  uint8_t leds;
  if (availableSpaces == 0) {
    leds = 1 << SR_LED_RED;
  } else if (availableSpaces * 2 > garageCapacity) {   // integer "> 50 %"
    leds = 1 << SR_LED_GREEN;
  } else {
    leds = 1 << SR_LED_YELLOW;
  }
  if ((shiftRegisterState & SR_LED_MASK) != leds) {    // only on change
    shiftRegisterState = (shiftRegisterState & ~SR_LED_MASK) | leds;
    writeShiftRegister();
  }
}

// ============================================================================
// 12. BUZZER (non-blocking patterns)
// ============================================================================
void startBuzzerStep() {
  const BeepStep &step = BUZZER_PATTERNS[activePattern].steps[activeStep];
  if (step.freqHz > 0) tone(PIN_BUZZER, step.freqHz);
  else                 noTone(PIN_BUZZER);
  stepStartMs = millis();
}

void playBuzzer(BuzzerPattern pattern) {
  if (activePattern != BUZZ_NONE && pattern < activePattern) return; // busy with a more important one
  activePattern = pattern;
  activeStep = 0;
  startBuzzerStep();
}

// Called every loop: moves to the next step when the current one is over.
void handleBuzzer() {
  if (activePattern == BUZZ_NONE) return;
  const BeepStep &step = BUZZER_PATTERNS[activePattern].steps[activeStep];
  if (millis() - stepStartMs < step.durationMs) return;

  activeStep++;
  if (activeStep >= BUZZER_PATTERNS[activePattern].count) {
    noTone(PIN_BUZZER);
    activePattern = BUZZ_NONE;
    return;
  }
  startBuzzerStep();
}

// ============================================================================
// 13. KEYPAD + ADMIN MODE
// ============================================================================
//   A        : enter admin mode (asks for the password)
//   0-9      : type digits
//   *        : delete last digit / go back
//   #        : confirm
//   D        : leave admin mode at any time
// Gates and counting keep working while admin mode is open.
void clearInput() {
  inputLength = 0;
  inputBuffer[0] = '\0';
}

void addInputDigit(char key) {
  if (inputLength >= MAX_INPUT_LENGTH) return;
  inputBuffer[inputLength++] = key;
  inputBuffer[inputLength] = '\0';
}

void removeInputDigit() {
  if (inputLength == 0) return;
  inputBuffer[--inputLength] = '\0';
}

void leaveAdmin() {
  adminScreen = ADMIN_OFF;
  pendingAction = ACTION_NONE;
  clearInput();
  Serial.println(F("[ADMIN] closed"));
}

void backToMenu() {
  adminScreen = ADMIN_MENU;
  pendingAction = ACTION_NONE;
  clearInput();
  menuStartMs = millis();
}

void askConfirm(AdminAction action) {
  pendingAction = action;
  adminScreen = ADMIN_CONFIRM;
}

void applyNewCapacity() {
  if (inputLength == 0) {
    playBuzzer(BUZZ_ERROR);
    return;
  }
  int value = atoi(inputBuffer);
  clearInput();

  if (value < MIN_CAPACITY || value > MAX_CAPACITY) {
    showMessage(F("INVALID VALUE"), F("Range 1-99"));
    Serial.print(F("[ADMIN] capacity rejected (out of range): "));
    Serial.println(value);
    playBuzzer(BUZZ_ERROR);
    return;
  }
  if (value < currentVehicles) {           // never more cars than spaces
    char line[17];
    snprintf_P(line, sizeof(line), PSTR("Cars inside: %02u"), (unsigned)currentVehicles);
    showMessage(F("TOO SMALL"), line);
    Serial.print(F("[ADMIN] capacity rejected (below parked cars): "));
    Serial.println(value);
    playBuzzer(BUZZ_ERROR);
    return;
  }

  garageCapacity = value;
  updateAvailableSpaces();
  saveDataToEEPROM();
  char line[17];
  snprintf_P(line, sizeof(line), PSTR("Capacity: %02u"), (unsigned)garageCapacity);
  showMessage(F("CAPACITY SAVED"), line);
  logCounters(F("[ADMIN] capacity changed"));
  backToMenu();
}

void restartController() {
  saveDataToEEPROM();
  lcdWriteLine(0, F("RESTARTING..."));
  lcdWriteLine(1, F(""));
  Serial.println(F("[ADMIN] restarting (watchdog reset)"));
  Serial.flush();
  wdt_enable(WDTO_250MS);                  // the watchdog resets the MCU
  while (true) { }                         // wait for the reset
}

void runPendingAction() {
  switch (pendingAction) {
    case ACTION_RESET_STATS:
      totalEntries = 0;
      totalExits = 0;
      saveDataToEEPROM();
      showMessage(F("STATS RESET"), F("Entries/exits 0"));
      logCounters(F("[ADMIN] statistics reset"));
      break;
    case ACTION_RESET_COUNT:
      currentVehicles = 0;
      updateAvailableSpaces();
      saveDataToEEPROM();
      showMessage(F("COUNT RESET"), F("Parked cars: 00"));
      logCounters(F("[ADMIN] vehicle count reset"));
      break;
    case ACTION_RESTART:
      restartController();
      break;
    default:
      break;
  }
  backToMenu();
}

void handleAdminMode(char key) {
  if (key == 'D' && adminScreen != ADMIN_OFF) {
    leaveAdmin();
    showMessage(F("ADMIN MODE"), F("Closed"));
    return;
  }

  switch (adminScreen) {
    case ADMIN_OFF:
      if (key == 'A') {
        adminScreen = ADMIN_PASSWORD_ENTRY;
        clearInput();
        Serial.println(F("[ADMIN] password requested"));
      }
      break;

    case ADMIN_PASSWORD_ENTRY:
      if (isDigit(key)) {
        addInputDigit(key);
      } else if (key == '*') {
        if (inputLength == 0) leaveAdmin();
        else removeInputDigit();
      } else if (key == '#') {
        if (strcmp(inputBuffer, ADMIN_PASSWORD) == 0) {
          Serial.println(F("[ADMIN] access granted"));
          backToMenu();
        } else {
          Serial.println(F("[ADMIN] wrong password"));
          showMessage(F("WRONG PASSWORD"), F("Access denied"));
          playBuzzer(BUZZ_ERROR);
          leaveAdmin();
        }
      }
      break;

    case ADMIN_MENU:
      switch (key) {
        case '1': adminScreen = ADMIN_SET_CAPACITY; clearInput(); break;
        case '2': askConfirm(ACTION_RESET_STATS); break;
        case '3': adminScreen = ADMIN_VIEW_ENTRIES; break;
        case '4': adminScreen = ADMIN_VIEW_EXITS; break;
        case '5': askConfirm(ACTION_RESET_COUNT); break;
        case '6': askConfirm(ACTION_RESTART); break;
        default: break;
      }
      break;

    case ADMIN_SET_CAPACITY:
      if (isDigit(key) && inputLength < 2) {
        addInputDigit(key);
      } else if (key == '*') {
        if (inputLength == 0) backToMenu();
        else removeInputDigit();
      } else if (key == '#') {
        applyNewCapacity();
      }
      break;

    case ADMIN_CONFIRM:
      if (key == '#') runPendingAction();
      else if (key == '*') backToMenu();
      break;

    case ADMIN_VIEW_ENTRIES:
    case ADMIN_VIEW_EXITS:
      backToMenu();                        // any key returns to the menu
      break;
  }
}

void handleKeypad() {
  char key = keypad.getKey();              // non-blocking
  if (key == NO_KEY) {
    if (adminScreen != ADMIN_OFF && millis() - lastKeyMs >= ADMIN_TIMEOUT_MS) {
      Serial.println(F("[ADMIN] timeout"));
      leaveAdmin();
      showMessage(F("ADMIN TIMEOUT"), F(""));
    }
    return;
  }

  lastKeyMs = millis();
  playBuzzer(BUZZ_KEY);
  if (adminScreen != ADMIN_OFF) messageActive = false;   // a key hides old messages

  Serial.print(F("[KEYPAD] "));
  // never print password digits
  Serial.println((adminScreen == ADMIN_PASSWORD_ENTRY && isDigit(key)) ? '*' : key);

  handleAdminMode(key);
}

void drawAdminScreen() {
  char line[17];
  switch (adminScreen) {
    case ADMIN_PASSWORD_ENTRY: {
      lcdWriteLine(0, F("ENTER PASSWORD"));
      char stars[MAX_INPUT_LENGTH + 1];
      memset(stars, '*', inputLength);
      stars[inputLength] = '\0';
      snprintf_P(line, sizeof(line), PSTR("Pass: %s"), stars);
      lcdWriteLine(1, line);
      break;
    }
    case ADMIN_MENU:
      lcdWriteLine(0, F("ADMIN MENU (1-6)"));
      lcdWriteLine(1, (const __FlashStringHelper *)pgm_read_ptr(
                          &MENU_ITEMS[((millis() - menuStartMs) / MENU_SCROLL_MS) % MENU_ITEM_COUNT]));
      break;
    case ADMIN_SET_CAPACITY:
      snprintf_P(line, sizeof(line), PSTR("SET CAPACITY %02u"), (unsigned)garageCapacity);
      lcdWriteLine(0, line);
      snprintf_P(line, sizeof(line), PSTR("New 1-99: %s_"), inputBuffer);
      lcdWriteLine(1, line);
      break;
    case ADMIN_CONFIRM:
      lcdWriteLine(0, pendingAction == ACTION_RESET_STATS ? F("RESET STATS?") :
                      pendingAction == ACTION_RESET_COUNT ? F("RESET COUNT?") : F("RESTART?"));
      lcdWriteLine(1, F("#=Yes    *=No"));
      break;
    case ADMIN_VIEW_ENTRIES:
      lcdWriteLine(0, F("TOTAL ENTRIES"));
      snprintf_P(line, sizeof(line), PSTR("%lu"), (unsigned long)totalEntries);
      lcdWriteLine(1, line);
      break;
    case ADMIN_VIEW_EXITS:
      lcdWriteLine(0, F("TOTAL EXITS"));
      snprintf_P(line, sizeof(line), PSTR("%lu"), (unsigned long)totalExits);
      lcdWriteLine(1, line);
      break;
    default:
      break;
  }
}

// ============================================================================
// 14. EEPROM PERSISTENCE
// ============================================================================
uint8_t calcChecksum(const StoredData &data) {
  const uint8_t *bytes = (const uint8_t *)&data;
  uint8_t sum = 0;
  for (uint8_t i = 0; i < offsetof(StoredData, checksum); i++) {
    sum = (uint8_t)((sum << 1) | (sum >> 7)) ^ bytes[i];   // rotate + xor
  }
  return sum;
}

// Writes only the bytes that differ from what is already stored.
// Reading EEPROM does not wear it out; writing does (~100,000 writes/cell).
void saveDataToEEPROM() {
  StoredData data = { EEPROM_MAGIC, EEPROM_VERSION, garageCapacity,
                      currentVehicles, totalEntries, totalExits, 0 };
  data.checksum = calcChecksum(data);

  const uint8_t *bytes = (const uint8_t *)&data;
  uint8_t written = 0;
  for (uint8_t i = 0; i < sizeof(data); i++) {
    if (EEPROM.read(EEPROM_ADDRESS + i) != bytes[i]) {
      EEPROM.write(EEPROM_ADDRESS + i, bytes[i]);
      written++;
    }
  }
  if (written > 0) {
    Serial.print(F("[EEPROM] saved, bytes written: "));
    Serial.println(written);
  }
}

void loadDataFromEEPROM() {
  StoredData data;
  EEPROM.get(EEPROM_ADDRESS, data);

  bool valid = data.magic == EEPROM_MAGIC &&
               data.version == EEPROM_VERSION &&
               data.checksum == calcChecksum(data) &&
               data.capacity >= MIN_CAPACITY && data.capacity <= MAX_CAPACITY &&
               data.vehicles <= data.capacity;

  if (valid) {
    garageCapacity  = data.capacity;
    currentVehicles = data.vehicles;
    totalEntries    = data.entries;
    totalExits      = data.exits;
    Serial.println(F("[EEPROM] valid data restored"));
  } else {
    garageCapacity  = DEFAULT_CAPACITY;
    currentVehicles = 0;
    totalEntries    = 0;
    totalExits      = 0;
    Serial.println(F("[EEPROM] no valid data, using defaults"));
    saveDataToEEPROM();
  }
}

// ============================================================================
// 15. DEBUG OUTPUT (for testing in the Serial Monitor)
// ============================================================================
void printDistances() {
  if (!PRINT_DISTANCES) return;
  if (millis() - lastDistancePrintMs < DISTANCE_PRINT_MS) return;
  lastDistancePrintMs = millis();
  Serial.print(F("[SENSORS] entrance "));
  printDistance(entranceLane.lastDistanceCm);
  Serial.print(F(" | exit "));
  printDistance(exitLane.lastDistanceCm);
  Serial.println();
}

// ============================================================================
// 16. SETUP AND LOOP
// ============================================================================
void setup() {
  MCUSR = 0;                               // clear reset flags and make sure
  wdt_disable();                           // the watchdog is off after a restart
  Serial.begin(9600);
  Serial.println(F("=== Smart Parking Management System ==="));

  pinMode(PIN_ECHO_ENTRANCE, INPUT);
  pinMode(PIN_ECHO_EXIT, INPUT);
  pinMode(PIN_SR_DATA, OUTPUT);
  pinMode(PIN_SR_CLOCK, OUTPUT);
  pinMode(PIN_SR_LATCH, OUTPUT);
  writeShiftRegister();                    // all 595 outputs LOW

  pinMode(PIN_BUZZER, OUTPUT);
  entranceServo.write(GATE_CLOSED_ANGLE);  // set the angle first, then attach,
  exitServo.write(GATE_CLOSED_ANGLE);      // so the barriers do not jump
  entranceServo.attach(PIN_SERVO_ENTRANCE);
  exitServo.attach(PIN_SERVO_EXIT);

  lcd.init();
  lcd.backlight();

  loadDataFromEEPROM();                    // restore capacity + counters
  updateAvailableSpaces();
  logCounters(F("[BOOT]"));
  updateLEDIndicators();

  showMessage(F("    WELCOME"), F(" Smart Parking"));
}

void loop() {
  // Read ONE sensor per slot; the two sensors alternate every 30 ms,
  // so each sensor is pinged every 60 ms and their echoes never overlap.
  if (millis() - lastSensorReadMs >= SENSOR_INTERVAL_MS) {
    lastSensorReadMs = millis();
    if (readEntranceNext) readEntranceSensor();
    else                  readExitSensor();
    readEntranceNext = !readEntranceNext;
  }

  handleVehicleEntry();      // entrance state machine
  handleVehicleExit();       // exit state machine (independent)

  controlEntranceGate();
  controlExitGate();
  handleKeypad();
  handleBuzzer();
  updateLEDIndicators();
  updateLCD();
  printDistances();
}
