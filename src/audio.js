// WebAudio로 직접 합성하는 효과음
window.Sfx = (() => {
  let ctx = null;
  let master = null;
  let muted = false;
  let volume = 0.6;
  let amb = null; // 현재 배경 앰비언스 노드들
  let alarmNodes = null;
  let ambGain = null;
  let ambVol = 0.7;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : volume;
      master.connect(ctx.destination);
      ambGain = ctx.createGain();
      ambGain.gain.value = ambVol;
      ambGain.connect(master);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function noiseBuffer(dur) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  function out(vol, pan) {
    const g = ctx.createGain();
    g.gain.value = vol;
    if (ctx.createStereoPanner && pan !== undefined) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p);
      p.connect(master);
    } else {
      g.connect(master);
    }
    return g;
  }

  function noise(dur, freq, q, vol, pan, type = 'bandpass') {
    if (!ensure() || muted) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(dur);
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = out(0, pan);
    const t = ctx.currentTime;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  function tone(freq, dur, vol, type = 'sine', pan, slideTo) {
    if (!ensure() || muted) return;
    const o = ctx.createOscillator();
    o.type = type;
    const t = ctx.currentTime;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = out(0, pan);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  return {
    unlock: ensure,
    toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : volume; return muted; },
    setVolume(v) { volume = v; if (master && !muted) master.gain.value = v; },
    setAmbVolume(v) { ambVol = v; if (ambGain) ambGain.gain.value = v; },
    stereoTest() {
      noise(0.09, 220, 1.2, 0.5, -1); setTimeout(() => noise(0.09, 220, 1.2, 0.5, -1), 250);
      setTimeout(() => { noise(0.09, 220, 1.2, 0.5, 1); setTimeout(() => noise(0.09, 220, 1.2, 0.5, 1), 250); }, 900);
    },
    guardClap(vol, pan) { noise(0.16, 1500, 0.8, 0.75 * vol, pan); noise(0.3, 700, 2, 0.2 * vol, pan); },
    clang(pan) { tone(180, 1.2, 0.18, 'square', pan, 90); noise(0.3, 600, 1, 0.5, pan); setTimeout(() => noise(0.5, 300, 1, 0.3, pan), 120); },
    // 레벨 배경음: 공간의 성격을 소리로 (hall | wind | cathedral | vault)
    ambience(type) {
      if (!ensure()) return;
      this.stopAmbience();
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(4);
      src.loop = true;
      const f = ctx.createBiquadFilter();
      const g = ctx.createGain();
      const P = {
        hall: ['lowpass', 260, 0.7, 0.05],
        wind: ['bandpass', 650, 0.6, 0.07],
        cathedral: ['bandpass', 420, 1.5, 0.05],
        vault: ['lowpass', 180, 0.7, 0.06],
      }[type] || ['lowpass', 260, 0.7, 0.05];
      f.type = P[0]; f.frequency.value = P[1]; f.Q.value = P[2];
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(P[3], t + 1.5);
      src.connect(f); f.connect(g); g.connect(ambGain);
      src.start(t);
      const nodes = [src];
      // 바람과 대성당은 천천히 숨 쉬듯 출렁인다
      if (type === 'wind' || type === 'cathedral') {
        const lfo = ctx.createOscillator();
        const lg = ctx.createGain();
        lfo.frequency.value = type === 'wind' ? 0.13 : 0.07;
        lg.gain.value = P[3] * 0.6;
        lfo.connect(lg); lg.connect(g.gain);
        lfo.start(t);
        nodes.push(lfo);
      }
      // 금고는 낮은 환풍기 웅웅거림
      if (type === 'vault' || type === 'cathedral') {
        const o = ctx.createOscillator();
        const og = ctx.createGain();
        o.frequency.value = type === 'vault' ? 55 : 82;
        og.gain.value = type === 'vault' ? 0.03 : 0.015;
        o.connect(og); og.connect(ambGain);
        o.start(t);
        nodes.push(o);
      }
      amb = nodes;
    },
    stopAmbience() {
      if (amb) { amb.forEach((n) => { try { n.stop(); } catch (e) { /* 이미 멈춤 */ } }); amb = null; }
      this.alarmLoop(false);
    },
    // 경보 중 깔리는 맥동하는 저음
    alarmLoop(on) {
      if (!on) {
        if (alarmNodes) { alarmNodes.forEach((n) => { try { n.stop(); } catch (e) { /* 무시 */ } }); alarmNodes = null; }
        return;
      }
      if (alarmNodes || !ensure()) return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = 73;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 400;
      const g = ctx.createGain();
      g.gain.value = 0.0;
      const lfo = ctx.createOscillator();
      lfo.type = 'square';
      lfo.frequency.value = 2.2;
      const lg = ctx.createGain();
      lg.gain.value = 0.035;
      lfo.connect(lg); lg.connect(g.gain);
      o.connect(f); f.connect(g); g.connect(master);
      o.start(t); lfo.start(t);
      alarmNodes = [o, lfo];
    },
    get muted() { return muted; },
    get volume() { return volume; },
    clap() { noise(0.18, 1800, 0.8, 0.9); noise(0.35, 900, 2, 0.25); },
    step(soft) { noise(soft ? 0.05 : 0.08, soft ? 300 : 220, 1.2, soft ? 0.12 : 0.3); },
    guardStep(vol, pan) { noise(0.09, 150, 1.5, 0.35 * vol, pan); },
    stone(vol, pan) { noise(0.06, 3200, 3, 0.5 * vol, pan); tone(1400, 0.08, 0.08 * vol, 'triangle', pan); },
    treasureHum(vol, pan) { tone(880, 0.6, 0.05 * vol, 'sine', pan); tone(1320, 0.5, 0.025 * vol, 'sine', pan); },
    exitHum(vol, pan) { tone(330, 0.7, 0.05 * vol, 'sine', pan); },
    pickup() { [880, 1108, 1320, 1760].forEach((f, i) => setTimeout(() => tone(f, 0.25, 0.12, 'triangle'), i * 60)); },
    suspicious(pan) { tone(440, 0.25, 0.08, 'square', pan, 660); },
    alert(pan) { tone(520, 0.15, 0.12, 'square', pan, 1040); setTimeout(() => tone(1040, 0.2, 0.1, 'square', pan), 120); },
    caught() { tone(400, 0.8, 0.2, 'sawtooth', 0, 80); },
    win() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.35, 0.12, 'triangle'), i * 110)); },
    locked() { tone(200, 0.2, 0.1, 'square'); },
    echo(delay, vol) { setTimeout(() => { noise(0.22, 1400, 1.2, 0.9 * vol); noise(0.4, 700, 2, 0.25 * vol); }, Math.max(30, delay * 1000)); },
    gravel(soft) { noise(soft ? 0.09 : 0.14, 2600, 0.6, soft ? 0.18 : 0.4); noise(0.06, 900, 1, soft ? 0.08 : 0.2); },
    bell(vol, pan) {
      [[220, 3.2, 0.22], [440, 2.6, 0.12], [554, 2.2, 0.06], [880, 1.6, 0.04]].forEach(([f, d, v]) => tone(f, d, v * vol, 'sine', pan));
      noise(0.08, 3000, 2, 0.15 * vol, pan);
    },
    siren() { tone(600, 0.45, 0.08, 'sawtooth', 0, 900); setTimeout(() => tone(900, 0.45, 0.08, 'sawtooth', 0, 600), 450); },
    heart(vol) { tone(60, 0.14, 0.25 * vol, 'sine', 0, 45); setTimeout(() => tone(55, 0.12, 0.18 * vol, 'sine', 0, 40), 160); },
  };
})();
