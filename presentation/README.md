# Smart Parking Management System — cinematic presentation

A fullscreen, 16:9 interactive presentation for Project 34 (Embedded Systems).
It runs entirely offline: no server, no internet, no installs.

## How to run

1. Open `presentation/index.html` in **Chrome** or **Edge** (double-click it).
2. Press **F** for fullscreen.
3. Click the screen or press **Space** to begin. Sound starts only after this first click; browsers block audio before it.

Keep the whole `presentation` folder together. The page needs `css/`, `js/` and `fonts/` next to it.

## Controls

| Key | Action |
|---|---|
| **→**, **Space**, **Page Down** | Next step. On a slide with reveals, it shows the next item first. |
| **←**, **Page Up** | Previous slide |
| **F** | Fullscreen on / off |
| **M** | Mute / unmute (remembered) |
| **L** | Light / dark mode for the presenter slides (remembered). The cinematic intro and outro stay at night. |
| **Home** / **End** | First / last slide |

A clicker (presentation remote) works too, because it sends Page Up / Page Down.
Move the mouse to show the on-screen buttons (bottom right). They hide after 2.5 s.

The intro (scenes 1–5) and the outro (scenes 42–45) play by themselves. Press **→** to skip ahead at any time.

## Running order (46 scenes)

| # | Part | Presenter |
|---|---|---|
| 1–5 | Intro: the city → a signal → inside the chip → the team → title | (cinematic) |
| 6–15 | Introduction, problem, objectives, architecture, components, how it works, **extra features part 1** (servo gates, LEDs, buzzer tones, admin menu) | **Ibrahim Mohamed** — Team Leader |
| 16–23 | **Extra features part 2**: EEPROM, statistics, 74HC595, RAM, ultrasonic measurement, Serial logging, technical challenges | **Ahmed Tarek** |
| 24–28 | Hardware, circuit, pin map, signal types | **Sohaila Hossam** |
| 29–31 | Detection & hysteresis, counting rules | **Taha Ali** |
| 32–34 | State machine, millis(), main loop | **Ibrahim Mohamed** |
| 35–41 | How we tested, 45/45 results, the 11 scenarios, demo, limitations, future | **Abdulaziz Sami** |
| 42–46 | Outro: system status → the way back → the last decision → final message → thank you | (cinematic) |

All extra features (beyond the basic requirements) are presented only by Ibrahim Mohamed and Ahmed Tarek.
The presenter's name is shown at the top left of each slide. The last slide of each part shows "NEXT · name".

## Interactive slides

- **Gates & LEDs (13)**: move the slider to change the number of parked cars, then press "A vehicle arrives".
- **Buzzer (14)**: ▶ Play plays each tone with the same frequency and timing as the firmware.
- **Admin menu (15)**: a working keypad and LCD. Try **A 1 2 3 4 #**, then **1 1 5 #**.
- **EEPROM (17)**: "A car enters" lights up the 3 bytes that are actually written.
- **Detection (30)**: drag the distance slider and watch the 3 / 5 reading counters (slowed 4× so you can follow them).
- **State machine (32)**: replay an allowed car and a refused car.
- **Demo (39)**: cars enter and leave. This is an illustrative replay of the firmware's rules; the live demo runs in Wokwi.

## Review mode

Open `index.html?all#scene-id` (for example `index.html?all#admin`) to open any scene with all of its reveals already shown.

## Files

```
presentation/
├── index.html        all scenes (HTML)
├── css/style.css     design: colours, fonts, layouts, animations
├── js/audio.js       all sound, generated with the Web Audio API (no audio files)
├── js/visuals.js     city canvas, particles, LCD / keypad / garage widgets
├── js/engine.js      navigation, timing, per-scene behaviour
└── fonts/            Inter, Space Grotesk, Orbitron (SIL Open Font License)
```

## Honesty notes

- Every number shown comes from the project itself: pin map, buzzer frequencies, 45/45 tests, RAM 74% → 43%, 0 glitches in 4,996 TRIG updates, 3 EEPROM bytes per car.
- The statistics slide (18) uses example values and says so on the slide.
- The automated tests use part models we wrote from the datasheets, not Wokwi's own. Slide 36 says this.
- The "Future improvements" slide lists ideas only. None of them is implemented.

## Checks run

- `test/sim/deck.check.js`: jsdom walk through all 46 scenes, presses every button, checks the keypad and EEPROM logic. Result: no errors.
- `test/sim/deck.shots.js`: real Chrome screenshots of every scene, plus a check for anything outside the 1600×900 stage. Result: no errors, nothing off-stage.

## PDF version

`submission/Smart_Parking_Presentation.pdf` contains one page per scene, each in its finished state (46 pages, 16:9).
It was generated from this HTML. To rebuild it after a change:

```
cd test/sim
node deck.pdf.js <imagesFolder>      # renders every scene at 3200x1800
```

Then join the images into a PDF (we used Python Pillow: `Image.save(..., save_all=True)`).
