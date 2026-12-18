| ID | Test | Expected | Actual | Result |
|---|---|---|---|---|
| P5-01 | Boot: welcome then status screen | WELCOME -> "Parking: 00/10" / "Available: 10" | WELCOME -> "Parking: 00/10" / "Available: 10" | PASS |
| P5-02 | TRIG pulse width from 74HC595 >= 10 us | >= 10 us | 85 pulses, min 131.1 us, max 155.3 us | PASS |
| P5-03 | Only one TRIG line high at a time | 0 latches with both TRIG bits high | 0 | PASS |
| P5-04 | TRIG updates never change LED bits (Q0-Q2) | 0 LED changes in TRIG updates | 0 of 170 TRIG updates | PASS |
| P5-05 | Measured distance matches sensor (120 cm / 150 cm) | entrance 118-122, exit 148-152 | entrance 119 cm, exit 149 cm | PASS |
| P5-06 | Exit when garage empty: refused once, count stays 0 | "NO CARS INSIDE", 1 refusal in 3.6 s, parked 0 | "NO CARS INSIDE", 1 refusal(s), parked 0 | PASS |
| P5-07 | One vehicle enters | "ENTRY ALLOWED", counted once, parked 1, LCD "Parking: 01/10" | "ENTRY ALLOWED", counted 1x, parked 1, LCD "Parking: 01/10" | PASS |
| P5-08 | Debounce: 70 ms blip at 30 cm is ignored | no detection, parked 1 | 0 detections, parked 1 | PASS |
| P5-09 | Hysteresis: 60 cm neither detects nor clears | no detect at 60; car 30->60 not counted; counted once at 400 | detect@60: false, counted while at 60: false, total counted 1, parked 2 | PASS |
| P5-10 | Vehicle waits 5 s at open gate: counted once | 1 entry, parked 3 | 1 entries, parked 3 | PASS |
| P5-11 | Simultaneous entry and exit | 1 entry + 1 exit, parked stays 3 | 1 entry, 1 exit, parked 3 | PASS |
| P5-12 | Garage becomes completely full | parked 10, LCD "Parking: 10/10" / "GARAGE FULL" | parked 10, LCD "Parking: 10/10" / "GARAGE FULL" | PASS |
| P5-13 | Entry when full: refused once while waiting 5.6 s | "GARAGE FULL", 1 refusal, 0 entries, parked 10 | "GARAGE FULL", 1 refusal(s), 0 entries, parked 10 | PASS |
| P5-14 | Space frees up: waiting car is let in automatically | exit counted, entrance DENIED->GATE_OPEN, parked back to 10 | exits 1, auto-open true, entries 1, parked 10 | PASS |
| P5-15 | Empty garage, then one more exit attempt | parked 0, extra exit refused, no negative count | parked 0, refusals 1, exits 0 | PASS |
