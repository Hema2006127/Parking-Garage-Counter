/* ==========================================================================
   Sound engine - every sound is synthesised with the Web Audio API,
   so the presentation needs no audio files and works offline.
   Nothing plays before the first click / key press (browser rule).
   ========================================================================== */
window.SFX = (() => {
  let ctx = null, master, musicBus, ambBus, sfxBus, noise;
  let muted = false;
  const amb = { nodes: [], on: false };
  const music = { nodes: [], timer: null, on: false, level: 0 };

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.9; master.connect(ctx.destination);
    musicBus = gain(0, master); ambBus = gain(0, master); sfxBus = gain(0.8, master);
    // shared white-noise buffer
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const ready = () => !!ctx;
  function gain(v, to) { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; }
  function ramp(param, v, sec) {
    const t = ctx.currentTime;
    param.cancelScheduledValues(t); param.setValueAtTime(param.value, t);
    param.linearRampToValueAtTime(v, t + sec);
  }
  function noiseSrc() { const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true; return s; }

  // ---------- ambient city: low traffic rumble + distant hiss + soft horns
  function city(on) {
    if (!ready() || amb.on === on) return;
    amb.on = on;
    if (on) {
      const rumble = noiseSrc(), lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 180;
      rumble.connect(lp).connect(gain(0.9, ambBus)); rumble.start();
      const hiss = noiseSrc(), bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.6;
      const swell = gain(0.05, ambBus);
      const lfo = ctx.createOscillator(), lg = gain(0.04);
      lfo.frequency.value = 0.13; lfo.connect(lg).connect(swell.gain); lfo.start();
      hiss.connect(bp).connect(swell); hiss.start();
      amb.nodes = [rumble, hiss, lfo];
      amb.horn = setInterval(() => { if (Math.random() < 0.5) horn(); }, 2600);
      ramp(ambBus.gain, 0.5, 2.5);
    } else {
      clearInterval(amb.horn);
      ramp(ambBus.gain, 0, 1.5);
      const n = amb.nodes; amb.nodes = [];
      setTimeout(() => n.forEach(x => { try { x.stop(); } catch (e) {} }), 1700);
    }
  }
  function horn() {
    const t = ctx.currentTime, f = 300 + Math.random() * 120;
    const g = gain(0, ambBus), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    [f, f * 1.26].forEach(fr => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr; o.connect(lp); o.start(t); o.stop(t + 0.5); });
    lp.connect(g);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.025, t + 0.04); g.gain.linearRampToValueAtTime(0, t + 0.45);
  }

  // ---------- music: slow futuristic pad (A minor) - level 0..1
  const CHORDS = [[57, 60, 64, 69], [53, 57, 60, 65], [48, 55, 60, 64], [55, 59, 62, 67]];
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  function pad(level) {
    if (!ready()) return;
    music.level = level;
    ramp(musicBus.gain, level * 0.16, 2.5);
    if (level > 0 && !music.on) {
      music.on = true; let i = 0;
      const play = () => { chord(CHORDS[i++ % CHORDS.length]); };
      play(); music.timer = setInterval(play, 7000);
    }
    if (level === 0 && music.on) {
      music.on = false; clearInterval(music.timer);
    }
  }
  function chord(notes) {
    const t = ctx.currentTime, lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.7;
    const env = gain(0, musicBus); lp.connect(env);
    env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(0.5, t + 2.5); env.gain.linearRampToValueAtTime(0, t + 8.2);
    notes.forEach((m, k) => [-6, 6].forEach(dt => {
      const o = ctx.createOscillator(); o.type = k === 0 ? 'triangle' : 'sawtooth';
      o.frequency.value = hz(m - (k === 0 ? 12 : 0)); o.detune.value = dt;
      const g = gain(k === 0 ? 0.35 : 0.08); o.connect(g).connect(lp); o.start(t); o.stop(t + 8.4);
    }));
    // sparkle
    const s = ctx.createOscillator(), sg = gain(0, musicBus); s.type = 'sine'; s.frequency.value = hz(notes[3] + 12);
    s.connect(sg); sg.gain.setValueAtTime(0, t + 1); sg.gain.linearRampToValueAtTime(0.05, t + 1.4); sg.gain.exponentialRampToValueAtTime(0.0001, t + 4);
    s.start(t + 1); s.stop(t + 4.2);
  }

  // ---------- effects
  function whoosh(dur = 1.2, up = true) {
    if (!ready()) return;
    const t = ctx.currentTime, s = noiseSrc(), bp = ctx.createBiquadFilter(), g = gain(0, sfxBus);
    bp.type = 'bandpass'; bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(up ? 300 : 3000, t); bp.frequency.exponentialRampToValueAtTime(up ? 3200 : 250, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.35, t + dur * 0.6); g.gain.linearRampToValueAtTime(0, t + dur);
    s.connect(bp).connect(g); s.start(t); s.stop(t + dur + 0.1);
  }
  function impact() {
    if (!ready()) return;
    const t = ctx.currentTime, o = ctx.createOscillator(), g = gain(0, sfxBus);
    o.type = 'sine'; o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(32, t + 1.4);
    g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
    o.connect(g); o.start(t); o.stop(t + 1.7);
    const s = noiseSrc(), hp = ctx.createBiquadFilter(), ng = gain(0, sfxBus); hp.type = 'highpass'; hp.frequency.value = 2000;
    ng.gain.setValueAtTime(0.4, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
    s.connect(hp).connect(ng); s.start(t); s.stop(t + 0.9);
  }
  function blip(f = 1200, dur = 0.08, vol = 0.12, type = 'sine', when = 0) {
    if (!ready()) return;
    const t = ctx.currentTime + when, o = ctx.createOscillator(), g = gain(0, sfxBus);
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.setValueAtTime(vol, t + dur - 0.01); g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g); o.start(t); o.stop(t + dur + 0.02);
  }
  function signal() { [880, 1320, 1760, 2640].forEach((f, i) => blip(f, 0.07, 0.07, 'sine', i * 0.07)); }
  function data() { for (let i = 0; i < 6; i++) blip(1800 + Math.random() * 1600, 0.025, 0.04, 'square', i * 0.045); }
  function type() { blip(2400 + Math.random() * 400, 0.012, 0.03, 'square'); }
  function reveal() {
    if (!ready()) return;
    const t = ctx.currentTime;
    [45, 52, 57, 64, 69].forEach((m, i) => {
      const o = ctx.createOscillator(), g = gain(0, sfxBus); o.type = i ? 'sawtooth' : 'sine'; o.frequency.value = hz(m);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(300, t); lp.frequency.linearRampToValueAtTime(2400, t + 2.5);
      o.connect(lp).connect(g);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(i ? 0.035 : 0.25, t + 1.2); g.gain.exponentialRampToValueAtTime(0.0005, t + 6);
      o.start(t); o.stop(t + 6.2);
    });
    impact();
  }
  // the project's real buzzer patterns (same frequencies / durations as sketch.ino)
  const PATTERNS = {
    key: [[2500, 30]], ok: [[1500, 80]], error: [[300, 700]],
    invalid: [[400, 500], [0, 150], [400, 500]],
    full: [[2000, 120], [0, 80], [2000, 120], [0, 80], [2000, 120]],
  };
  function buzzer(name) {
    let at = 0;
    for (const [f, ms] of PATTERNS[name]) { if (f) blip(f, ms / 1000, 0.07, 'square', at); at += ms / 1000; }
    return at * 1000;
  }

  function setMuted(m) {
    muted = m;
    if (ready()) ramp(master.gain, m ? 0 : 0.9, 0.3);
  }

  return { init, city, pad, whoosh, impact, blip, signal, data, type, reveal, buzzer, setMuted, get muted() { return muted; }, PATTERNS };
})();
