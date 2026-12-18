| ID | Test | Expected | Actual | Result |
|---|---|---|---|---|
| P8-01 | First boot (erased EEPROM): defaults loaded and saved | "no valid data" + 13 bytes written, capacity 10 | defaults, 13 bytes, capacity 10 | PASS |
| P8-02 | No EEPROM writes while nothing changes (10 s idle) | 0 writes | 0 writes | PASS |
| P8-03 | One car enters: only changed bytes are written | 3 bytes (vehicles, entries, checksum) | 3 bytes, parked 1 | PASS |
| P7-01 | Key A opens the password screen | "ENTER PASSWORD" / "Pass:" | "ENTER PASSWORD" / "Pass:" | PASS |
| P7-02 | Password digits are hidden on LCD and Serial | LCD "Pass: ****", Serial shows * not digits | "ENTER PASSWORD" / "Pass: ****", serial digits printed: 0, stars: 4 | PASS |
| P7-03 | Wrong password (1111#): refused, error tone | "WRONG PASSWORD", tone ~300 Hz ~700 ms, admin closed | "WRONG PASSWORD" / "Access denied", tones: 300Hz/705ms, closed: true | PASS |
| P7-04 | Password 1234#: admin menu, items rotate on line 2 | "ADMIN MENU (1-6)" + 7 items | "ADMIN MENU (1-6)", 7 items: 1 Set capacity \| 2 Reset stats \| 3 Total entries \| 4 Total exits \| 5 Reset count \| 6 Restart \| D Exit | PASS |
| P7-05 | Every key press gives a short click | 1 tone ~2500 Hz ~30 ms | 2500Hz/35ms | PASS |
| P7-06 | Set capacity: 1 -> 15# -> saved | "SET CAPACITY 10" then "CAPACITY SAVED" / "Capacity: 15", EEPROM written | "SET CAPACITY 10" / "New 1-99: _" -> "CAPACITY SAVED" / "Capacity: 15", capacity 15, 2 EEPROM bytes | PASS |
| P7-07 | Capacity 0 is rejected | "INVALID VALUE" / "Range 1-99", capacity stays 15 | "INVALID VALUE" / "Range 1-99", capacity 15 | PASS |
| P7-08 | Cars are still counted while admin menu is open | parked 3, LCD still in admin | parked 3, LCD "ADMIN MENU (1-6)" / "5 Reset count" | PASS |
| P7-09 | Capacity below parked cars (2 < 3) is rejected | "TOO SMALL" / "Cars inside: 03", capacity 15 | "TOO SMALL" / "Cars inside: 03", capacity 15 | PASS |
| P7-10 | View total entries / exits | "TOTAL ENTRIES" / "3", "TOTAL EXITS" / "0" | "TOTAL ENTRIES" / "3", "TOTAL EXITS" / "0" | PASS |
| P7-11 | Reset statistics: * cancels, # confirms | "RESET STATS?", cancel keeps 3, confirm -> entries 0, parked stays 3 | "RESET STATS?" / "#=Yes    *=No", after cancel 3, after confirm entries 0 exits 0, parked 3 | PASS |
| P7-12 | Key D leaves admin mode | "Parking: 03/15" / "Available: 12" | "Parking: 03/15" / "Available: 12" | PASS |
| P7-13 | Admin mode closes after 30 s without keys | "ADMIN TIMEOUT" then status screen | timeout logged: true, "ADMIN TIMEOUT" / "" then "Parking: 03/15" / "Available: 12" | PASS |
| P8-04 | Power off/on: data restored from EEPROM | "valid data restored", parked 3/15, entries 0 | restored, LCD "Parking: 03/15" / "Available: 12" | PASS |
| P8-05 | Admin "6 Restart" resets the MCU and data survives | "RESTART?", watchdog reset, then "Parking: 04/15" | "RESTART?" / "#=Yes    *=No", resets 1, restored true, LCD "Parking: 04/15" / "Available: 11" | PASS |
| P7-15 | Admin "5 Reset count" sets parked cars to 0 | "Parking: 00/15" | "Parking: 00/15" / "Available: 15" | PASS |
| P8-06 | Corrupted EEPROM byte is detected by the checksum | defaults: "Parking: 00/10" | rejected, LCD "Parking: 00/10" | PASS |
| P8-07 | Stored vehicles > capacity is rejected (valid checksum) | defaults: "Parking: 00/10" | rejected, LCD "Parking: 00/10" | PASS |
