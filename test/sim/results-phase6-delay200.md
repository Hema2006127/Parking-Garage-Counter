| ID | Test | Expected | Actual | Result |
|---|---|---|---|---|
| P6-01 | Boot: both barriers closed, green LED only | entrance 0 deg, exit 0 deg, LEDs G-- | entrance 0 deg, exit 0 deg, LEDs G-- | PASS |
| P6-02 | Vehicle at entrance: entrance barrier opens, one short beep | entrance 90 deg, exit 0 deg, 1 beep ~1500 Hz ~80 ms | entrance 90 deg, exit 0 deg, beeps: 1506Hz/85ms | PASS |
| P6-03 | Vehicle passed: entrance barrier closes, count 1 | entrance 0 deg, parked 1 | entrance 0 deg, parked 1 | PASS |
| P6-04 | Vehicle at exit: exit barrier opens then closes | exit 90 -> 0 deg, entrance stays 0, parked 0 | exit 90 -> 0 deg, entrance 0, parked 0 | PASS |
| P6-05 | LEDs for 0..10 parked (G >50% free, Y 1-50%, R full) | G-- G-- G-- G-- G-- -Y- -Y- -Y- -Y- -Y- --R | G-- G-- G-- G-- G-- -Y- -Y- -Y- -Y- -Y- --R | PASS |
| P6-06 | Entry when full (car waits 5.6 s): barrier closed, 3 beeps once | max angle <= 5 (closed; servo jitter allowed), exactly 3 beeps ~2000 Hz ~120 ms | max entrance angle 0, beeps: 2000Hz/125ms, 2000Hz/125ms, 2000Hz/125ms | PASS |
| P6-07 | New car at full entrance gets its own alert | 3 beeps | beeps: 2000Hz/125ms, 2000Hz/125ms, 2000Hz/125ms | PASS |
| P6-08 | Invalid exit (empty, car waits 4 s): barrier closed, 2 long low beeps once | parked 0, max exit angle <= 5 (closed), exactly 2 beeps ~400 Hz ~500 ms | parked 0, max exit angle 1, beeps: 401Hz/510ms, 401Hz/515ms | PASS |
| P6-09 | Shift register: TRIG updates never touch LEDs; always exactly 1 LED on | 0 LED glitches, 0 states with 0 or 2+ LEDs | 0 glitches in 4996 TRIG updates, 0 bad LED states | PASS |
