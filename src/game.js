// 메아리 도둑 (Echo Thief) — 메인 게임
(() => {
  'use strict';

  const TILE = 32;
  const VIEW_W = 960;
  const VIEW_H = 600;
  const HUD_H = 34;
  const ZOOM = 1.3;
  const VW = VIEW_W / ZOOM; // 화면에 보이는 월드 폭
  const VH = (VIEW_H - HUD_H) / ZOOM;
  const PLAYER_R = 8;
  const GUARD_R = 9;

  const COLORS = {
    player: [80, 240, 255],
    guard: [255, 70, 70],
    treasure: [255, 205, 80],
    exit: [90, 255, 140],
    stone: [200, 200, 255],
    gravel: [190, 175, 150],
    curtain: [190, 120, 255],
    bell: [255, 235, 190],
    marble: [170, 200, 255],
  };

  const TUNING = {
    walkSpeed: 90,
    sneakSpeed: 42,
    walkStepEvery: 0.42,
    sneakStepEvery: 0.6,
    walkStepR: 60,
    sneakStepR: 18,
    gravelWalkR: 150,
    gravelSneakR: 70,
    clapR: 300,
    clapCooldown: 1.0,
    stoneR: 210,
    stoneRange: 260,
    stoneMin: 36,
    pulseSpeed: 340,
    guardSpeed: 55,
    guardAlertSpeed: 40,
    guardChaseSpeed: 80,
    guardStepEvery: 0.55,
    guardStepR: 70,
    guardShoutR: 380,
    visionRange: 140,
    visionHalfAngle: 0.78,
    nearSense: 36,
    catchDist: 14,
    loseSight: 1.8,
    chaseBurst: 1.2, // 발견 직후 이 시간 동안 경비원이 플레이어보다 빠르다
    chaseBurstMul: 1.3,
    chaseBurstD: 70,
    chaseReact: 0.25,
    occludedHearing: 0.5,
    humEvery: 2.4,
    humR: 60,
    memoryAlpha: 0.3,
    bellR: 440,
    bellMask: 3.0,
    breathEvery: 1.1,
    breathR: 40,
    alarmEvery: 5,
    blindR: 260,
    challengeClaps: 21,
  };

  const BASE = { ...TUNING };

  // ---------- 설정 (localStorage) ----------
  const SETTINGS = loadSettings();
  function loadSettings() {
    const d = { volume: 0.6, amb: 0.7, shake: true, captions: true, contrast: false, speed: 1, hard: false, bestGhost: true, lang: /^ko/i.test(navigator.language || 'ko') ? 'ko' : 'en' };
    try { return { ...d, ...JSON.parse(localStorage.getItem('echoThief.settings') || '{}') }; } catch (e) { return d; }
  }
  // 한국어/영어: tr(한국어, 영어)
  function tr(ko, en) { return SETTINGS.lang === 'en' ? en : ko; }
  function lvName(L) { return SETTINGS.lang === 'en' && L.nameEn ? L.nameEn : L.name; }
  // 터치 기기에서는 키보드·마우스 표현을 터치 표현으로 바꾼다
  function hintFor(L) {
    const h = lvHint(L);
    if (!S.isTouch) return h;
    return h.replace('Space로', '박수 버튼으로').replace('Shift로', '조이스틱을 살짝 기울여').replace('클릭해서', '돌 버튼을 누르고 탭해서').replace('마우스로 겨눈', '탭해서 겨눈')
      .replace('Press Space', 'Press the clap button').replace('hold Shift', 'tilt the joystick slightly').replace('Click to throw', 'Use the stone button to throw').replace('you aim at with the mouse', 'you tap to aim at');
  }
  function lvHint(L) { return SETTINGS.lang === 'en' && L.hintEn ? L.hintEn : L.hint; }
  document.documentElement.lang = SETTINGS.lang;
  function saveSettings() {
    try { localStorage.setItem('echoThief.settings', JSON.stringify(SETTINGS)); } catch (e) { /* 무시 */ }
  }
  // 오늘의 의뢰는 모두에게 같은 난이도: 하드 모드를 무시한다
  function hardNow() { return SETTINGS.hard && !S.daily; }
  function applyDifficulty() {
    const h = hardNow();
    TUNING.visionRange = BASE.visionRange * (h ? 1.25 : 1);
    TUNING.guardSpeed = BASE.guardSpeed * (h ? 1.15 : 1);
    TUNING.guardAlertSpeed = BASE.guardAlertSpeed * (h ? 1.15 : 1);
    TUNING.guardChaseSpeed = BASE.guardChaseSpeed * (h ? 1.1 : 1);
  }
  const contrast = () => (SETTINGS.contrast ? 1.7 : 1);

  // ---------- 유틸 ----------
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);
  const angDiff = (a, b) => {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  };
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${clamp(a, 0, 1).toFixed(3)})`;
  const FACE_DIR = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 };
  const SOUND_NAME_KO = { step: '발소리', clap: '박수 소리', stone: '돌 소리', gravel: '자갈 밟는 소리', shout: '동료의 외침', alarm: '경보' };
  const SOUND_NAME_EN = { step: 'footsteps', clap: 'clap', stone: 'stone landing', gravel: 'steps on gravel', shout: "partner's shout", alarm: 'alarm' };
  const SOUND_NAME = new Proxy({}, { get: (o, k) => (SETTINGS.lang === 'en' ? SOUND_NAME_EN : SOUND_NAME_KO)[k] });

  // ---------- 캔버스 ----------
  const canvas = document.getElementById('game');
  const g = canvas.getContext('2d');
  canvas.width = VIEW_W;
  canvas.height = VIEW_H;

  function fitCanvas() {
    const s = Math.min(window.innerWidth / VIEW_W, window.innerHeight / VIEW_H);
    canvas.style.width = Math.floor(VIEW_W * s) + 'px';
    canvas.style.height = Math.floor(VIEW_H * s) + 'px';
  }
  window.addEventListener('resize', fitCanvas);
  fitCanvas();
  setTimeout(() => { Sfx.setVolume(SETTINGS.volume); Sfx.setAmbVolume(SETTINGS.amb); }, 0);

  // ---------- 상태 ----------
  const S = {
    screen: 'title', // title | intro | play | caught | win | paused | end
    screenT: 0,
    levelIndex: 0,
    level: null,
    grid: null, // 0 바닥, 1 벽, 2 자갈, 3 커튼, 4 대리석
    W: 0,
    H: 0,
    player: null,
    guards: [],
    treasures: [],
    pickups: [],
    exit: null,
    pulses: [],
    stones: [],
    known: null, // 벽 면 기억: (타일*4 + 면) → 0..1
    knownGravel: null, // 기억된 특수 바닥(자갈/커튼)
    time: 0,
    levelTime: 0,
    cam: { x: 0, y: 0 },
    clapCd: 0,
    stats: null,
    msg: '',
    msgT: 0,
    shake: 0,
    progress: loadProgress(),
    mouse: { x: 0, y: 0 },
    lastNoise: { r: 0, t: -99, heard: false },
    checkpoint: null,
    caughtInfo: null,
    heartT: 0,
    noisePar: 0,
    cues: [],
    bell: null,
    maskT: 0,
    alarm: false,
    alarmT: 0,
    graceT: 0,
    trail: [],
    ghost: [],
    ghostT: 0,
    ghostReplay: null,
    decoys: [],
    maskFlashed: false,
    exits: [],
    slowT: 0,
    captions: {},
    tip: null,
    tipsSeen: new Set(),
    menuIndex: 0,
    menuFrom: 'play',
    isTouch: (() => { try { return matchMedia('(pointer: coarse)').matches; } catch (e) { return false; } })(),
    joyId: null,
    touchOrigin: null,
    touchMove: null,
    stoneArmed: false,
    tutorial: null,
    challenge: null,
    daily: null,
    dailyClaps: null,
  };

  function loadProgress() {
    try {
      const p = JSON.parse(localStorage.getItem('echoThief.progress') || '{}');
      const out = { v: 2, unlocked: p.unlocked || 1, stars: p.stars || {}, best: p.best || {}, challengeBest: p.challengeBest ?? null, daily: p.daily || {} };
      if (!p.v) migrateProgress(out);
      return out;
    } catch (e) {
      return { v: 2, unlocked: 1, stars: {}, best: {}, challengeBest: null };
    }
  }
  // v1 저장은 레벨 순번(0,1,..., 하드는 h0...)을 키로 썼다. v0.7에서 '맹인 파수꾼'이 7번째로 끼어들었으므로
  // 그 이전 저장(키 '7'이 없고 해금 7 이하)은 v0.6 순서로 해석한다.
  function migrateProgress(p) {
    const v6 = ['echo1', 'behind', 'stone', 'gallery', 'belltower', 'cathedral', 'vault'];
    const v7 = ['echo1', 'behind', 'stone', 'gallery', 'belltower', 'cathedral', 'blind', 'vault'];
    const keys = Object.keys(p.stars).concat(Object.keys(p.best));
    const oldOrder = p.unlocked <= 7 && !keys.some((k) => k.replace('h', '') === '7') ? v6 : v7;
    const conv = (obj) => {
      const o = {};
      for (const k of Object.keys(obj)) {
        const m = /^(h?)(\d+)$/.exec(k);
        if (m && oldOrder[+m[2]]) o[m[1] + oldOrder[+m[2]]] = obj[k];
        else o[k] = obj[k];
      }
      return o;
    };
    p.stars = conv(p.stars);
    p.best = conv(p.best);
    // 해금: 새 순서에서 기록이 있는 마지막 레벨 다음까지
    if (oldOrder === v6) {
      let u = 1;
      window.LEVELS.forEach((L, i) => { if (p.stars[L.id] || p.stars['h' + L.id]) u = Math.max(u, i + 2); });
      const vi = window.LEVELS.findIndex((L) => L.id === 'vault');
      if (p.unlocked >= 7) u = Math.max(u, vi); // 옛 금고까지 열었던 사람은 새 레벨(맹인 파수꾼)도 바로 열어 준다
      p.unlocked = Math.min(window.LEVELS.length, Math.max(p.unlocked, u));
    }
    p.v = 2;
    try { localStorage.setItem('echoThief.progress', JSON.stringify(p)); } catch (e) { /* 무시 */ }
  }
  function lvKey(i, hard = SETTINGS.hard) { return (hard ? 'h' : '') + (window.LEVELS[i].id || String(i)); }
  // 도전 「세 번의 박수」 등급: 박수 횟수 상한
  const CHALLENGE_TIERS = [[9, '금', 'Gold'], [14, '은', 'Silver'], [21, '동', 'Bronze']];
  function challengeTier(used) { const t = CHALLENGE_TIERS.find(([n]) => used <= n); return t ? tr(t[1], t[2]) : null; }
  // ---------- 최고 기록 유령: 레벨별 가장 조용했던 클리어의 이동 경로 (0.1초 간격) ----------
  function loadGhosts() { try { return JSON.parse(localStorage.getItem('echoThief.ghosts') || '{}'); } catch (e) { return {}; } }
  function encodePath(pts) { const out = []; let px = 0, py = 0; for (const [x, y] of pts) { out.push(x - px, y - py); px = x; py = y; } return out.join(','); }
  function decodePath(str) { const a = str.split(',').map(Number), pts = []; let x = 0, y = 0; for (let i = 0; i + 1 < a.length; i += 2) { x += a[i]; y += a[i + 1]; pts.push([x, y]); } return pts; }
  // URL용 경로 압축: 첫 점(uint16×2) 뒤로 0.1초마다 int8 델타 쌍. 큰 점프는 -128 뒤에 절대 좌표.
  function packPath(pts) {
    const b = [];
    const u16 = (v) => { v = clamp(Math.round(v), 0, 65535); b.push(v >> 8, v & 255); };
    let px = 0, py = 0;
    pts.forEach(([x, y], i) => {
      const dx = x - px, dy = y - py;
      if (i === 0 || Math.abs(dx) > 127 || Math.abs(dy) > 127) { if (i) b.push(128); u16(x); u16(y); }
      else b.push(dx & 255, dy & 255);
      px = x; py = y;
    });
    let s2 = '';
    for (const c of b) s2 += String.fromCharCode(c);
    return btoa(s2).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  // 공유 링크의 해시(#) 부분: 서버로 가지 않는다. 1500자를 넘지 않게 표본 간격(r)을 늘린다.
  function friendHash(st) {
    let step = 2, g2;
    for (;;) {
      g2 = packPath(S.runPath.filter((_, i) => i % step === 0));
      if (g2.length <= 1500 || step >= 10) break;
      step++;
    }
    return `g=${g2}&r=${step}&t=${st.time.toFixed(1)}&n=${Math.round(st.noise)}&s=${st.stars}`;
  }
  function unpackPath(str) {
    try {
      const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
      const b = Array.from(bin, (c) => c.charCodeAt(0));
      const pts = [];
      let i = 0, x = 0, y = 0;
      const u16 = () => { const v = (b[i] << 8) | b[i + 1]; i += 2; return v; };
      const s8 = (v) => (v > 127 ? v - 256 : v);
      x = u16(); y = u16(); pts.push([x, y]);
      while (i < b.length && pts.length < 6000) {
        if (b[i] === 128) { i++; x = u16(); y = u16(); }
        else { x += s8(b[i]); y += s8(b[i + 1]); i += 2; }
        pts.push([x, y]);
      }
      return pts;
    } catch (e) { return null; }
  }
  function mapHash(L) { let h = 0; for (const c of L.map.join('') + JSON.stringify(L.guards)) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0; return h; }
  function saveGhost(key, time, pts) {
    const all = loadGhosts();
    all[key] = { t: +time.toFixed(1), m: mapHash(S.level), p: encodePath(pts) };
    try { localStorage.setItem('echoThief.ghosts', JSON.stringify(all)); } catch (e) { /* 용량 초과 등은 무시 */ }
  }
  function saveProgress() {
    try { localStorage.setItem('echoThief.progress', JSON.stringify(S.progress)); } catch (e) { /* 무시 */ }
  }

  function setScreen(s) {
    if (s === 'title' || s === 'end') Sfx.stopAmbience();
    if (s === 'title') { S.challenge = null; S.daily = null; S.msgT = 0; applyDifficulty(); }
    if (s === 'paused' || s === 'settings') S.menuIndex = 0;
    S.screen = s;
    S.soundMap = false;
    S.screenT = 0;
  }

  // ---------- 레벨 로딩 ----------
  function loadLevel(i) {
    const L = window.LEVELS[i];
    applyDifficulty(); // 오늘의 의뢰 변형이 TUNING을 바꿨을 수 있으므로 매번 기준값으로
    S.levelIndex = i;
    S.level = L;
    const H = L.map.length;
    const W = Math.max(...L.map.map((r) => r.length));
    S.W = W;
    S.H = H;
    S.grid = new Uint8Array(W * H);
    S.known = new Float32Array(W * H * 4);
    S.knownGravel = new Uint8Array(W * H);
    S.guards = [];
    S.treasures = [];
    S.pickups = [];
    S.pulses = [];
    S.stones = [];
    S.exit = null;
    S.exits = [];
    S.bell = null;
    S.cues = [];
    S.maskT = 0;
    S.alarm = false;
    S.alarmSeen = null;
    S.alarmT = 0;
    S.graceT = 0;
    S.trail = [];
    S.ghost = [];
    S.ghostT = 0;
    S.ghostReplay = null;
    S.runPath = [];
    S.soundLog = []; // 소리 지도: 이번 판에 낸 소리 {x, y, r, k, h(들킴), m(종소리에 묻힘), t}
    S.decoys = [];
    const waypoints = {};
    for (let y = 0; y < H; y++) {
      const row = L.map[y];
      for (let x = 0; x < W; x++) {
        const ch = x < row.length ? row[x] : '#';
        const cx = x * TILE + TILE / 2;
        const cy = y * TILE + TILE / 2;
        S.grid[y * W + x] = ch === '#' ? 1 : ch === ',' ? 2 : ch === '%' ? 3 : ch === '~' ? 4 : 0;
        if (ch === 'P') S.player = makePlayer(cx, cy, L.stones || 0);
        else if (ch === '$') S.treasures.push({ x: cx, y: cy, taken: false, humT: Math.random() * 2, seenT: -99, known: false });
        else if (ch === 'E') S.exits.push({ x: cx, y: cy, humT: 0.5 + S.exits.length, seenT: -99, known: false, sealed: false });
        else if (ch === 'B') S.bell = { x: cx, y: cy, t: L.bell || 9, every: L.bell || 9, seenT: -99, known: true };
        else if (ch === '*') S.pickups.push({ x: cx, y: cy, taken: false, seenT: -99, known: false });
        else if (ch >= 'a' && ch <= 'z') waypoints[ch] = { tx: x, ty: y };
      }
    }
    for (const def of L.guards) {
      const path = typeof def === 'string' ? def : def.path;
      const pts = [...path].map((c) => waypoints[c]).filter(Boolean);
      if (!pts.length) continue;
      const gd = makeGuard(pts);
      if (typeof def === 'object' && def.face) { gd.postDir = FACE_DIR[def.face] ?? 0; gd.dir = gd.postDir; }
      if (typeof def === 'object' && def.blind) { gd.blind = true; gd.clapT = 2.5; gd.echo = null; }
      S.guards.push(gd);
    }
    S.levelTime = 0;
    S.clapCd = 0;
    S.stats = { claps: 0, stonesThrown: 0, noise: 0, spotted: 0, retries: 0, masked: 0, by: {} }; // by: 종류별 소음 (재시도해도 유지)
    S.spotLog = []; // 들킨 곳 (재시도해도 지우지 않고, 되감긴 것만 흐리게)
    S.msg = '';
    S.msgT = 0;
    S.shake = 0;
    S.lastNoise = { r: 0, t: -99, heard: false };
    S.caughtInfo = null;
    S.exit = S.exits[0] || null;
    S.slowT = 0;
    S.captions = {};
    S.tip = null;
    S.tutorial = { start: 0, clapped: false, moved: false };
    applyDailyMods();
    S.noisePar = computeNoisePar();
    if (S.daily && S.daily.mods.includes('quiet')) S.noisePar = Math.round(S.noisePar * 0.8 / 50) * 50;
    if (L.chaseTip) for (let k = 0; k < S.grid.length; k++) if (S.grid[k] === 3) S.knownGravel[k] = 1;
    updateCamera(true);
  }

  function makePlayer(x, y, stones) {
    return { x, y, stones, stepT: 0, moving: false, sneaking: false, facing: 0, treasure: 0, heardT: -99, vx: 0, vy: 0, breathT: 0, hidden: false };
  }

  function makeGuard(pts) {
    const p0 = pts[0];
    return {
      x: p0.tx * TILE + TILE / 2,
      y: p0.ty * TILE + TILE / 2,
      path: pts,
      pi: 0,
      state: 'patrol', // patrol | investigate | look | alert | chase
      route: [],
      dir: 0,
      postDir: null,
      stepT: Math.random() * 0.5,
      idleT: 1 + Math.random() * 2,
      wait: 0.5,
      suspicion: 0,
      seenT: -99,
      lostT: 0,
      lastKnown: null,
      icon: '',
      iconT: -99,
      lookT: 0,
      heardKind: null,
      heardT: -99,
      suspStart: -99,
      predicted: false,
      lastVel: { x: 0, y: 0 },
    };
  }

  // 레벨 소음 목표치: 보물들을 거쳐 출구까지의 최단 경로를 걸을 때 소음의 일부 + 박수 몇 번
  function computeNoisePar() {
    let len = 0;
    let gravel = 0;
    let cur = S.player;
    const count = (path) => { len += path.length; for (const q of path) if (isGravelAt(q.x, q.y)) gravel++; };
    const rest2 = S.treasures.slice();
    while (rest2.length) {
      let bi = 0, bp = null;
      rest2.forEach((t, i) => { const pth = findPath(cur.x, cur.y, t.x, t.y); if (!bp || pth.length < bp.length) { bp = pth; bi = i; } });
      count(bp);
      cur = rest2.splice(bi, 1)[0];
    }
    if (S.exit) count(findPath(cur.x, cur.y, S.exit.x, S.exit.y));
    const walkNoisePerTile = (TILE / TUNING.walkSpeed) / TUNING.walkStepEvery * TUNING.walkStepR;
    const gravelNoisePerTile = (TILE / TUNING.sneakSpeed) / TUNING.sneakStepEvery * TUNING.gravelSneakR;
    const base = (len - gravel) * walkNoisePerTile * 0.7 + gravel * gravelNoisePerTile + TUNING.clapR * (2 + S.treasures.length) + (S.level.parBonus || 0);
    return Math.round(base / 50) * 50;
  }

  // ---------- 격자 ----------
  function isWall(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= S.W || ty >= S.H) return true;
    return S.grid[ty * S.W + tx] === 1;
  }
  function tileAt(px, py) {
    const tx = Math.floor(px / TILE), ty = Math.floor(py / TILE);
    if (tx < 0 || ty < 0 || tx >= S.W || ty >= S.H) return 1;
    return S.grid[ty * S.W + tx];
  }
  function isGravelAt(px, py) {
    const tx = Math.floor(px / TILE), ty = Math.floor(py / TILE);
    return tx >= 0 && ty >= 0 && tx < S.W && ty < S.H && S.grid[ty * S.W + tx] === 2;
  }

  // DDA 광선 투사. hitOut에 맞은 타일과 면(0 북,1 동,2 남,3 서)을 기록
  function castRay(ox, oy, ang, maxD, hitOut) {
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    let mx = Math.floor(ox / TILE);
    let my = Math.floor(oy / TILE);
    const stepX = dx < 0 ? -1 : 1;
    const stepY = dy < 0 ? -1 : 1;
    const adx = Math.abs(dx);
    const ady = Math.abs(dy);
    const tDX = adx < 1e-9 ? Infinity : TILE / adx;
    const tDY = ady < 1e-9 ? Infinity : TILE / ady;
    let tMX = adx < 1e-9 ? Infinity : (dx < 0 ? ox - mx * TILE : (mx + 1) * TILE - ox) / adx;
    let tMY = ady < 1e-9 ? Infinity : (dy < 0 ? oy - my * TILE : (my + 1) * TILE - oy) / ady;
    let t = 0;
    let face = -1;
    while (t < maxD) {
      if (tMX < tMY) { t = tMX; tMX += tDX; mx += stepX; face = stepX > 0 ? 3 : 1; }
      else { t = tMY; tMY += tDY; my += stepY; face = stepY > 0 ? 0 : 2; }
      if (isWall(mx, my)) {
        if (hitOut) { hitOut.tx = mx; hitOut.ty = my; hitOut.face = face; }
        return Math.min(t, maxD);
      }
    }
    if (hitOut) { hitOut.tx = -1; hitOut.ty = -1; hitOut.face = -1; }
    return maxD;
  }

  function lineOfSight(ax, ay, bx, by) {
    const d = dist(ax, ay, bx, by);
    if (d < 1) return true;
    return castRay(ax, ay, Math.atan2(by - ay, bx - ax), d) >= d - 0.5;
  }

  // BFS 경로 (타일 중심 좌표 목록)
  function findPath(sx, sy, gx, gy) {
    const W = S.W, H = S.H;
    const s = Math.floor(sy / TILE) * W + Math.floor(sx / TILE);
    let gtx = Math.floor(gx / TILE), gty = Math.floor(gy / TILE);
    if (isWall(gtx, gty)) {
      let best = null, bd = Infinity;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!isWall(gtx + ox, gty + oy)) {
          const d = Math.abs(ox) + Math.abs(oy);
          if (d < bd) { bd = d; best = [gtx + ox, gty + oy]; }
        }
      }
      if (!best) return [];
      [gtx, gty] = best;
    }
    const goal = gty * W + gtx;
    const prev = new Int32Array(W * H).fill(-1);
    const q = new Int32Array(W * H);
    let qh = 0, qt = 0;
    q[qt++] = s;
    prev[s] = s;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    while (qh < qt) {
      const c = q[qh++];
      if (c === goal) break;
      const cx = c % W, cy = (c / W) | 0;
      for (const [ox, oy] of dirs) {
        const nx = cx + ox, ny = cy + oy;
        if (isWall(nx, ny)) continue;
        if (ox && oy && (isWall(cx + ox, cy) || isWall(cx, cy + oy))) continue;
        const n = ny * W + nx;
        if (prev[n] !== -1) continue;
        prev[n] = c;
        q[qt++] = n;
      }
    }
    if (prev[goal] === -1) return [];
    const out = [];
    let c = goal;
    while (c !== s) {
      out.push({ x: (c % W) * TILE + TILE / 2, y: ((c / W) | 0) * TILE + TILE / 2 });
      c = prev[c];
    }
    out.reverse();
    return out;
  }

  // ---------- 소리 파동 ----------
  // kind: 'player' | 'guard' | 'treasure' | 'exit' | 'stone'
  // opts.reveals: 엔티티를 드러내는가 / opts.remember: 지도에 기록하는가 / opts.sound: 경비원이 듣는 소리 종류
  function emitPulse(x, y, radius, kind, opts = {}) {
    const n = Math.round(clamp(radius * 1.6, 40, 520));
    const hits = new Array(n);
    const hit = { tx: 0, ty: 0, face: -1 };
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const d = castRay(x, y, a, radius, hit);
      hits[i] = {
        d,
        x: x + Math.cos(a) * d,
        y: y + Math.sin(a) * d,
        wall: d < radius,
        tx: hit.tx,
        ty: hit.ty,
        face: hit.face,
        rev: -1,
      };
    }
    const p = {
      x, y, radius, kind, hits, t: 0,
      speed: opts.speed || TUNING.pulseSpeed,
      fade: opts.fade || 1.6,
      color: COLORS[opts.color || kind] || COLORS.player,
      ringAlpha: opts.ringAlpha ?? 0.8,
      dir: opts.dir, // 경비원 발소리: 바라보는 쪽 링을 더 밝게
      ringWidth: opts.ringWidth || 1.5,
      wallAlpha: opts.wallAlpha ?? 1,
      reveals: opts.reveals ?? false,
      revealGuards: opts.revealGuards ?? true,
      remember: opts.remember ?? false,
    };
    S.pulses.push(p);
    if (p.remember) markGravel(x, y, radius);
    if (opts.sound) {
      const heard = hearSound(x, y, radius, opts.source, opts.sound, opts.target);
      if (kind === 'player' || kind === 'stone') {
        S.lastNoise = { r: radius, t: S.time, heard: heard > 0 };
        if (S.soundLog && S.soundLog.length < 2000) S.soundLog.push({ x, y, r: radius, k: opts.sound, h: heard > 0, m: S.maskT > 0, c: kind === 'player' && !opts.quiet && !(S.maskT > 0), t: S.levelTime });
        if (heard && kind === 'player') S.player.heardT = S.time;
      }
    }
    if (kind === 'player' && !opts.quiet) {
      if (S.maskT > 0) {
        S.stats.masked += radius;
        if (!S.maskFlashed) { S.maskFlashed = true; flash(tr('종소리에 묻혔다 — 이 소리는 들리지 않는다', 'Masked by the bell — nobody heard that')); }
      } else { S.stats.noise += radius; const k = opts.sound || 'other'; S.stats.by[k] = (S.stats.by[k] || 0) + radius; }
    }
    if (opts.cue) addCue(x, y, p.color, opts.cue);
    return p;
  }

  // 화면 밖 소리의 방향 표시
  function addCue(x, y, color, maxD) {
    const sx = (x - S.cam.x) * ZOOM, sy = (y - S.cam.y) * ZOOM + HUD_H;
    if (sx > 0 && sx < VIEW_W && sy > HUD_H && sy < VIEW_H) return;
    const d = dist(x, y, S.player.x, S.player.y);
    if (d > maxD) return;
    S.cues.push({ x, y, color, t: S.time, k: 1 - d / maxD });
  }

  // 소리 자막: 화면 아래에 소리의 종류와 방향을 글로 보여 준다
  const ARROWS = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];
  function caption(key, label, x, y) {
    if (!SETTINGS.captions || !S.player) return;
    const p = S.player;
    const d = dist(p.x, p.y, x, y);
    const a = Math.atan2(y - p.y, x - p.x);
    const arrow = d < 40 ? '•' : ARROWS[(Math.round(a / (Math.PI / 4)) + 8) % 8];
    const near = d < 120 ? tr('아주 가까이', 'very close') : d < 280 ? tr('가까이', 'near') : tr('멀리', 'far');
    const ears = S.daily && S.daily.mods.includes('ears'); // 귀로만: 무슨 소리인지만, 방향·거리는 숨김
    const danger = key[0] === 'g' || key === 'alarm' || key === 'shout';
    if (ears) key = 'ears:' + label; // 방향이 없으니 같은 소리는 한 줄로
    S.captions[key] = { text: ears ? label : `${arrow} ${label} · ${near}`, t: S.time, danger };
  }

  function markGravel(x, y, radius) {
    const t0x = Math.max(0, Math.floor((x - radius) / TILE)), t1x = Math.min(S.W - 1, Math.floor((x + radius) / TILE));
    const t0y = Math.max(0, Math.floor((y - radius) / TILE)), t1y = Math.min(S.H - 1, Math.floor((y + radius) / TILE));
    for (let ty = t0y; ty <= t1y; ty++) for (let tx = t0x; tx <= t1x; tx++) {
      const k = ty * S.W + tx;
      if (S.grid[k] < 2 || S.knownGravel[k]) continue;
      const cx = tx * TILE + TILE / 2, cy = ty * TILE + TILE / 2;
      if (dist(x, y, cx, cy) <= radius && lineOfSight(x, y, cx, cy)) S.knownGravel[k] = 1;
    }
  }

  function updatePulses(dt) {
    const now = S.time;
    for (const p of S.pulses) {
      const prevR = p.t * p.speed;
      p.t += dt;
      const r = p.t * p.speed;
      for (const h of p.hits) {
        if (h.rev < 0 && h.wall && r >= h.d) {
          h.rev = now;
          if (p.remember && h.tx >= 0) {
            const k = (h.ty * S.W + h.tx) * 4 + h.face;
            S.known[k] = Math.max(S.known[k], p.wallAlpha);
          }
        }
      }
      if (p.reveals && prevR < p.radius) {
        const reveal = (e) => {
          const d = dist(p.x, p.y, e.x, e.y);
          if (d > prevR - 2 && d <= r + 2 && d <= p.radius && lineOfSight(p.x, p.y, e.x, e.y)) {
            e.seenT = now;
            if ('known' in e) e.known = true;
          }
        };
        if (p.revealGuards) S.guards.forEach(reveal);
        S.treasures.forEach((t) => !t.taken && reveal(t));
        S.pickups.forEach((t) => !t.taken && reveal(t));
        S.exits.forEach(reveal);
      }
    }
    S.pulses = S.pulses.filter((p) => p.t * p.speed < p.radius + 10 || p.t < p.radius / p.speed + p.fade);
  }

  // 경비원이 소리를 듣는다. 들은 경비원 수를 반환
  function hearSound(x, y, radius, source, kind, target) {
    let count = 0;
    if (S.maskT > 0 && kind !== 'shout' && kind !== 'alarm' && kind !== 'stone') return 0; // 종소리에 묻힘 (돌은 예외)
    const tx = target ? target.x : x, ty = target ? target.y : y;
    for (const gd of S.guards) {
      if (gd === source) continue;
      // 반사된 소리는 반사 지점에서 퍼진 것처럼 들린다
      const d = dist(tx, ty, gd.x, gd.y);
      if (d > radius) continue;
      const los = lineOfSight(tx, ty, gd.x, gd.y); // 외침도 벽 너머로는 절반만 닿는다
      const eff = los ? radius : radius * TUNING.occludedHearing;
      if (d > eff) continue;
      count++;
      if (gd.state === 'chase') continue;
      gd.state = 'investigate';
      gd.heardKind = kind;
      gd.heardT = S.time;
      gd.route = findPath(gd.x, gd.y, tx, ty);
      gd.lastKnown = { x: tx, y: ty };
      if (gd.icon !== '?' || S.time - gd.iconT > 1) {
        gd.icon = '?';
        gd.iconT = S.time;
        Sfx.suspicious(panFor(gd.x));
      }
    }
    return count;
  }

  function panFor(x) {
    return clamp((x - (S.cam.x + VW / 2)) / (VW / 2), -1, 1);
  }
  function volFor(x, y) {
    return clamp(1 - dist(x, y, S.player.x, S.player.y) / 520, 0, 1);
  }

  // ---------- 입력 ----------
  const keys = new Set();
  window.addEventListener('keydown', (e) => {
    Sfx.unlock();
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
    keys.add(e.code);
    if (!e.repeat) onKey(e.code);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  const autoPause = () => { keys.clear(); if (S.screen === 'play') setScreen('paused'); };
  window.addEventListener('blur', autoPause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) autoPause(); });

  function toCanvas(e) {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * VIEW_W, y: ((e.clientY - r.top) / r.height) * VIEW_H };
  }
  const toWorld = (m) => ({ x: m.x / ZOOM + S.cam.x, y: (m.y - HUD_H) / ZOOM + S.cam.y });

  canvas.addEventListener('mousemove', (e) => { S.mouse = toCanvas(e); });
  canvas.addEventListener('mousedown', (e) => {
    Sfx.unlock();
    canvas.focus();
    S.mouse = toCanvas(e);
    if (S.screen === 'play') {
      if (S.mouse.y > HUD_H) { const w = toWorld(S.mouse); throwStone(w.x, w.y); }
    } else if (S.screen === 'title') handleTitleClick(S.mouse);
    else if (S.screen === 'paused' || S.screen === 'settings') menuClick(S.mouse);
    else if (S.screen === 'win' && S.soundMap) S.soundMap = false;
    else advanceScreen();
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------- 터치 ----------
  const touchPt = (t) => toCanvas(t);
  const inCircle = (m, b) => dist(m.x, m.y, b.x, b.y) <= b.r;
  window.addEventListener('touchstart', (e) => {
    e.preventDefault();
    Sfx.unlock();
    S.isTouch = true;
    if (isPortrait()) return;
    for (const t of e.changedTouches) {
      const m = touchPt(t);
      if (S.screen === 'win' && S.soundMap) { S.soundMap = false; return; }
      if (S.screen === 'win' || S.screen === 'caught') {
        const hit = resultButtons().find((b) => m.x >= b.x && m.x <= b.x + b.w && m.y >= b.y && m.y <= b.y + b.h);
        if (hit) { if (S.screenT > 0.8) hit.act(); return; }
      }
      if (S.screen !== 'play') {
        S.mouse = m;
        if (S.screen === 'title') handleTitleClick(m);
        else if (S.screen === 'paused' || S.screen === 'settings') menuClick(m);
        else if (S.screen === 'end') { if (S.screenT > 2) setScreen('title'); }
        else advanceScreen();
        return;
      }
      const T = touchLayout();
      if (inCircle(m, T.clap)) { clap(); continue; }
      if (inCircle(m, T.pause)) { setScreen('paused'); continue; }
      if (S.player.stones > 0 && inCircle(m, T.stone)) { S.stoneArmed = !S.stoneArmed; continue; }
      if (m.x < VIEW_W * 0.45 && S.joyId == null) {
        S.joyId = t.identifier;
        S.touchOrigin = m;
        S.touchMove = { dx: 0, dy: 0 };
        continue;
      }
      // 오른쪽 탭: 조준 지점 지정, 돌이 준비됐으면 던지기
      S.mouse = m;
      if (S.stoneArmed && m.y > HUD_H) { const w = toWorld(m); throwStone(w.x, w.y); S.stoneArmed = false; }
    }
  }, { passive: false });
  window.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier !== S.joyId) continue;
      const m = touchPt(t);
      let dx = m.x - S.touchOrigin.x, dy = m.y - S.touchOrigin.y;
      const d = Math.hypot(dx, dy);
      if (d > 60) { dx *= 60 / d; dy *= 60 / d; }
      S.touchMove = { dx, dy };
    }
  }, { passive: false });
  const endTouch = (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) if (t.identifier === S.joyId) { S.joyId = null; S.touchMove = null; S.touchOrigin = null; }
  };
  window.addEventListener('touchend', endTouch, { passive: false });
  window.addEventListener('touchcancel', endTouch, { passive: false });

  const inputReady = () => S.screenT > 0.6;

  function onKey(code) {
    switch (S.screen) {
      case 'title':
        if (code === 'Enter' || code === 'Space') startLevel(Math.min(S.progress.unlocked, window.LEVELS.length) - 1);
        else if (/^Digit[1-9]$/.test(code)) {
          const n = +code.slice(5) - 1;
          if (n < S.progress.unlocked && n < window.LEVELS.length) startLevel(n);
        } else if (code === 'KeyM') Sfx.toggleMute();
        else if (code === 'KeyO') setScreen('settings');
        else if (code === 'KeyC') startChallenge();
        else if (code === 'KeyD') startDaily(localDateKey(), !allCleared());
        break;
      case 'intro':
        if ((code === 'Enter' || code === 'Space') && S.screenT > 0.3) setScreen('play');
        else if (code === 'Escape') setScreen('title');
        break;
      case 'play':
        if (code === 'Space') clap();
        else if (code === 'KeyR') startLevel(S.levelIndex, true);
        else if (code === 'Escape' || code === 'KeyP') setScreen('paused');
        else if (code === 'KeyM') Sfx.toggleMute();
        break;
      case 'paused':
      case 'settings':
        if (code === 'KeyM') Sfx.toggleMute();
        else menuInput(code);
        break;
      case 'caught':
        if (S.screenT < 0.8) break;
        if (code === 'Enter' || code === 'Space') retry();
        else if (code === 'KeyR') startLevel(S.levelIndex, true);
        else if (code === 'Escape') setScreen('title');
        break;
      case 'win':
        if (S.soundMap) { S.soundMap = false; break; }
        if (code === 'KeyV') { S.soundMap = true; break; }
        if (code === 'KeyC') { copyResult(); break; }
        if (!inputReady()) break;
        if (code === 'Enter' || code === 'Space') advanceScreen();
        else if (code === 'KeyR') startLevel(S.levelIndex, true);
        else if (code === 'Escape') setScreen('title');
        break;
      case 'end':
        if ((code === 'Enter' || code === 'Escape') && S.screenT > 2) setScreen('title');
        break;
    }
  }

  function advanceScreen() {
    if (S.screen === 'intro') { if (S.screenT > 0.3) setScreen('play'); }
    else if (S.screen === 'caught') { if (S.screenT >= 0.8) retry(); }
    else if (S.screen === 'win') {
      if (!inputReady()) return;
      if (S.daily && S.daily.trial) startFromTrial();
      else if (S.daily) setScreen('title');
      else if (S.levelIndex + 1 < window.LEVELS.length) startLevel(S.levelIndex + 1);
      else { S.lastChallenge = S.challenge ? S.challenge.used : null; setScreen('end'); }
    } else if (S.screen === 'end') { if (inputReady()) setScreen('title'); }
  }

  // ---------- 오늘의 의뢰: 날짜를 시드로 레벨 1개 + 변형 규칙 2개 ----------
  const DAILY_MODS = {
    nostones: { ko: '돌 없음', en: 'No stones', skip: ['echo1', 'behind', 'stone', 'vault', 'gallery'] },
    morestones: { ko: '돌 +2', en: '+2 stones', skip: [] },
    claps: { ko: '박수 3회', en: '3 claps', skip: ['cathedral', 'blind'] },
    fast: { ko: '빠른 경비원', en: 'Fast guards', skip: ['echo1'] },
    eagle: { ko: '매의 눈', en: 'Eagle eyes', skip: ['echo1'] },
    ears: { ko: '귀로만 (방향 표시 없음)', en: 'Ears only (no direction hints)', skip: [] },
    fade: { ko: '흐려지는 기억', en: 'Fading memory', skip: [] },
    quiet: { ko: '소음 목표 -20%', en: 'Noise target -20%', skip: [] },
    fastbell: { ko: '종 두 배', en: 'Double bell', only: ['belltower'] },
  };
  const DAILY_CLASH = [['nostones', 'morestones'], ['claps', 'nostones']];
  function localDateKey(d = new Date()) { return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; }
  function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function shiftDate(key, n) { const d = new Date(+key.slice(0, 4), +key.slice(4, 6) - 1, +key.slice(6)); d.setDate(d.getDate() + n); return localDateKey(d); }
  function dailySeed(key) { let h = 2166136261; for (const c of 'echo-thief-' + key) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h; }
  function dailyLevelRaw(key, rnd = mulberry32(dailySeed(key))) { return 1 + Math.floor(rnd() * (window.LEVELS.length - 1)); } // 튜토리얼인 1레벨은 제외
  // 회차 번호: 첫 의뢰(2026-12-06)가 #1
  function dailyNumber(key) { return Math.round((new Date(+key.slice(0, 4), +key.slice(4, 6) - 1, +key.slice(6)) - new Date(2026, 11, 6)) / 864e5) + 1; }
  // 전날의 '최종' 레벨과 같으면 다시 뽑는다 (전날도 같은 규칙으로 정해짐, 깊이 제한)
  function dailyLevel(key, depth) {
    const rnd = mulberry32(dailySeed(key));
    let lv = dailyLevelRaw(key, rnd);
    if (depth > 0 && lv === dailyLevel(shiftDate(key, -1), depth - 1)[0]) lv = 1 + ((lv - 1 + 1 + Math.floor(rnd() * (window.LEVELS.length - 2))) % (window.LEVELS.length - 1));
    return [lv, rnd];
  }
  function dailyFor(key) {
    const [level, rnd] = dailyLevel(key, 4);
    const id = window.LEVELS[level].id;
    const pool = Object.keys(DAILY_MODS).filter((k) => { const m = DAILY_MODS[k]; return m.only ? m.only.includes(id) : !m.skip.includes(id); });
    const mods = [];
    const own = pool.filter((k) => DAILY_MODS[k].only); // 레벨 전용 규칙은 반드시 넣는다
    for (const k of own) { mods.push(k); pool.splice(pool.indexOf(k), 1); }
    while (mods.length < 2 && pool.length) {
      const k = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
      if (mods.some((m) => DAILY_CLASH.some((c) => c.includes(m) && c.includes(k)))) continue;
      mods.push(k);
    }
    return { key, level, mods };
  }
  function dailyLabel(d) { return d.mods.map((m) => tr(DAILY_MODS[m].ko, DAILY_MODS[m].en)).join(' + '); }
  function dailyStreak() {
    const rec = S.progress.daily || {};
    const d = new Date();
    if (!rec[localDateKey(d)]) d.setDate(d.getDate() - 1); // 오늘 아직 안 했으면 어제부터 센다
    let n = 0;
    while (rec[localDateKey(d)]) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  // trial: 친구 링크로 처음 온 사람도 그 의뢰를 '체험'으로 바로 해 볼 수 있다 (기록은 남지 않음)
  function startDaily(key = localDateKey(), trial = false) {
    if (!allCleared() && !trial) { flash(tr('엔딩을 본 뒤 열립니다', 'Unlocks after the ending')); return; }
    const today = localDateKey();
    const asked = key;
    if (key > today) key = today; // 미래 의뢰는 열 수 없다
    if (key < '20261206') key = '20261206'; // 첫 의뢰(#1) 이전 날짜도 없다
    S.challenge = null;
    S.daily = dailyFor(key);
    S.daily.trial = trial && !allCleared();
    S.daily.live = key === today && !S.daily.trial; // 오늘 의뢰만 기록·연속 기록에 남는다 (지난 날짜는 연습)
    S.daily.friend = S.friendGhost && S.friendGhost.key === key ? S.friendGhost : null;
    const hadFriend = !!S.daily.friend;
    startLevel(S.daily.level);
    const friendFailed = hadFriend && !S.daily.friend; // 경로 검증 실패 알림이 우선
    if (S.daily.trial && !friendFailed && S.daily.level >= S.progress.unlocked) flash(tr('아직 열지 않은 레벨의 체험 — 조금 어려울 수 있어요', "A level you haven't reached yet — it may be tough"), 6);
    if (S.friendGhost && asked !== key) flash(tr('링크의 의뢰를 열 수 없어 오늘 의뢰로 엽니다', "Couldn't open that heist — opening today's"));
  }
  // 체험을 마친 사람을 1레벨로 이어 준다
  // 처음 온 사람은 1레벨부터, 이미 진행 중인 사람은 열어 둔 마지막 레벨로
  function trialResume() { return Math.min(S.progress.unlocked, window.LEVELS.length); }
  function trialNextLabel(key) {
    const n = trialResume();
    if (S.daily && n - 1 === S.daily.level) return key ? tr('Enter: 정식 도전', 'Enter: play it for real') : tr('정식 도전 ▸', 'Play for real ▸'); // 방금 체험한 레벨이 곧 이어 할 레벨
    if (key) return n > 1 ? tr(`Enter: ${n}레벨 이어서`, `Enter: continue level ${n}`) : tr('Enter: 1레벨부터 배우기', 'Enter: learn from level 1');
    return n > 1 ? tr('이어서 하기 ▸', 'Continue ▸') : tr('처음부터 배우기 ▸', 'Learn from Lv 1 ▸');
  }
  function startFromTrial() {
    S.daily = null;
    S.challenge = null;
    const n = trialResume();
    if (n <= 1) S.tipsSeen.clear(); // 체험에서 본 팁을 1레벨에서 다시 보여 준다
    startLevel(n - 1);
    flash(n > 1 ? tr('엔딩을 보면 매일 의뢰가 기록되고 친구와 겨룰 수 있어요', 'Finish the game to record daily heists and race friends')
      : tr('1레벨부터 배워 보세요 — 엔딩을 보면 매일 친구와 겨룰 수 있어요', 'Learn from level 1 — finish the game to race friends every day'));
  }
  // 레벨을 불러올 때마다 변형 규칙을 적용한다
  function applyDailyMods() {
    const d = S.daily;
    if (!d) return;
    const has = (m) => d.mods.includes(m);
    const p = S.player;
    if (has('nostones')) { p.stones = 0; S.pickups = []; }
    if (has('morestones')) p.stones += 2;
    if (has('fast')) { TUNING.guardSpeed *= 1.15; TUNING.guardAlertSpeed *= 1.15; TUNING.guardChaseSpeed *= 1.1; }
    if (has('eagle')) TUNING.visionRange *= 1.25;
    if (has('fastbell') && S.bell) { S.bell.every = S.bell.every / 2 + 1; S.bell.t = S.bell.every; }
  }

  function startChallenge() {
    S.daily = null;
    if (!allCleared()) { flash(tr('엔딩을 본 뒤 열립니다', 'Unlocks after the ending')); return; }
    S.challenge = { left: TUNING.challengeClaps, used: 0 };
    startLevel(0);
  }
  function challengeButtonRect() { return { x: VIEW_W / 2 - 350, y: 528, w: 340, h: 30 }; }
  function dailyButtonRect() { return { x: VIEW_W / 2 + 10, y: 528, w: 340, h: 30 }; }

  function settingsButtonRect() { return { x: VIEW_W - 90, y: 16, w: 70, h: 28 }; }

  function handleTitleClick(m) {
    const sb = settingsButtonRect();
    if (m.x >= sb.x && m.x <= sb.x + sb.w && m.y >= sb.y && m.y <= sb.y + sb.h) { setScreen('settings'); return; }
    const cb = challengeButtonRect();
    if (m.x >= cb.x && m.x <= cb.x + cb.w && m.y >= cb.y && m.y <= cb.y + cb.h) { startChallenge(); return; }
    const db = dailyButtonRect();
    if (m.x >= db.x && m.x <= db.x + db.w && m.y >= db.y && m.y <= db.y + db.h) { startDaily(localDateKey(), !allCleared()); return; }
    const n = window.LEVELS.length;
    for (let i = 0; i < n; i++) {
      const b = levelButtonRect(i, n);
      if (m.x >= b.x && m.x <= b.x + b.w && m.y >= b.y && m.y <= b.y + b.h) {
        if (i < S.progress.unlocked) startLevel(i);
        return;
      }
    }
  }

  function startLevel(i, skipIntro = false) {
    loadLevel(i);
    S.dailyClaps = S.daily && S.daily.mods.includes('claps') ? { left: 3, used: 0, max: 3 } : null;
    // 하드 모드는 '흐려지는 기억'이 핵심이라 길잡이가 되는 유령을 띄우지 않는다
    const gh = !S.daily && !S.challenge && !hardNow() ? loadGhosts()[lvKey(i)] : null;
    S.bestGhost = gh && gh.m === mapHash(S.level) ? { t: gh.t, pts: decodePath(gh.p) } : null;
    // 오늘의 의뢰에서는 내 유령 대신, 공유 링크로 받은 친구의 유령만 달린다
    if (S.daily && S.daily.friend) {
      // 맵 밖 좌표나 시작점에서 먼 경로는 버린다 (깨진·임의 링크 방지)
      const fg = S.daily.friend, pl = S.player, mw = S.W * TILE, mh = S.H * TILE;
      const ok = fg.pts.every(([x, y]) => x >= 0 && y >= 0 && x < mw && y < mh) && Math.hypot(fg.pts[0][0] - pl.x, fg.pts[0][1] - pl.y) < 64;
      if (ok) S.bestGhost = { ...fg, friend: true };
      else { S.daily.friend = null; flash(tr('친구의 경로를 읽을 수 없어 혼자 시작합니다', "Couldn't read your friend's path — starting solo")); }
    }
    Sfx.ambience(window.LEVELS[i].ambience || 'hall');
    S.checkpoint = null;
    setScreen(skipIntro ? 'play' : 'intro');
    keys.clear();
  }

  // 체크포인트: 보물을 훔칠 때마다 저장
  // 고정 경비원의 시야 안이면 위험한 위치
  function postSees(x, y) {
    for (const gd of S.guards) {
      if (gd.path.length !== 1) continue;
      const px = gd.path[0].tx * TILE + TILE / 2, py = gd.path[0].ty * TILE + TILE / 2;
      const d = dist(px, py, x, y);
      const a = Math.atan2(y - py, x - px);
      if (d < TUNING.visionRange + 24 && Math.abs(angDiff(gd.postDir ?? 0, a)) < TUNING.visionHalfAngle + 0.25 && lineOfSight(px, py, x, y)) return true;
      if (d < TUNING.walkStepR + 40) return true; // 걸음 소리가 들리는 거리
    }
    return false;
  }

  function saveCheckpoint() {
    const p = S.player;
    // 체크포인트는 최근 1.5초의 발자취 중 고정 경비원에게 보이지 않는 가장 최근 위치
    let safe = { x: p.x, y: p.y };
    if (postSees(p.x, p.y)) {
      const cand = S.trail.slice().reverse().find((q) => !postSees(q.x, q.y)) || (S.checkpoint && { x: S.checkpoint.x, y: S.checkpoint.y });
      safe = cand ? { x: cand.x, y: cand.y } : S.trail[0] || safe;
    }
    S.checkpoint = {
      x: safe.x, y: safe.y, stones: p.stones, treasure: p.treasure,
      taken: S.treasures.map((t) => t.taken),
      pickups: S.pickups.map((t) => t.taken),
      known: S.known.slice(),
      knownGravel: S.knownGravel.slice(),
      knownEnt: [S.treasures.map((t) => t.known), S.pickups.map((t) => t.known), S.exits.map((e) => e.known)],
      sealed: S.exits.map((e) => e.sealed),
      stats: { ...S.stats },
      time: S.levelTime,
      path: S.runPath.slice(),
      sound: (S.soundLog || []).slice(),
      alarm: S.alarm,
    };
  }

  function retry() {
    const cp = S.checkpoint;
    const prevStats = { ...S.stats, by: { ...S.stats.by } };
    const prevSpots = S.spotLog || [];
    loadLevel(S.levelIndex);
    if (cp) {
      const p = S.player;
      p.x = cp.x; p.y = cp.y; p.stones = cp.stones; p.treasure = cp.treasure;
      S.treasures.forEach((t, i) => { t.taken = cp.taken[i]; t.known = cp.knownEnt[0][i]; });
      S.pickups.forEach((t, i) => { t.taken = cp.pickups[i]; t.known = cp.knownEnt[1][i]; });
      S.exits.forEach((e, i) => { e.known = cp.knownEnt[2][i]; e.sealed = cp.sealed[i]; });
      S.known.set(cp.known);
      S.knownGravel.set(cp.knownGravel);
      S.levelTime = cp.time;
      S.runPath = (cp.path || []).slice();
      S.soundLog = (cp.sound || []).slice();

      S.checkpoint = cp;
      // 체크포인트 근처 경비원은 순찰 다음 지점에서 시작하도록 밀어낸다
      for (const gd of S.guards) {
        if (dist(gd.x, gd.y, p.x, p.y) < 160 && gd.path.length > 1) {
          // 플레이어에게서 160 이상 떨어진 지점 중 가장 가까운 순찰 지점으로
          let best = 0, bd = Infinity;
          gd.path.forEach((wp, i) => { const d = dist(wp.tx * TILE + 16, wp.ty * TILE + 16, p.x, p.y); const score = d >= 160 ? d : 1e6 - d; if (score < bd) { bd = score; best = i; } });
          gd.x = gd.path[best].tx * TILE + 16; gd.y = gd.path[best].ty * TILE + 16; gd.pi = best;
        }
      }
      updateCamera(true);
      flash(tr('체크포인트에서 다시 시작', 'Restarting from checkpoint'));
      if (cp.alarm) { startAlarm(true); S.alarmT = TUNING.alarmEvery; }
    }
    // 발각·소음 기록은 재시작해도 유지된다 (별 평가 공정성)
    S.stats = { ...prevStats, retries: (prevStats.retries || 0) + 1 };
    S.spotLog = prevSpots.map((e) => ({ ...e, rew: e.rew || !cp || e.t > cp.time })); // 되감긴 구간의 '!'는 흐리게
    S.graceT = 1.5;
    setScreen('play');
    keys.clear();
  }

  // ---------- 플레이어 행동 ----------
  function clap() {
    if (S.clapCd > 0) return;
    const lim = S.challenge || S.dailyClaps;
    if (lim) {
      if (lim.left <= 0) { if (S.msgT <= 0) { flash(tr('박수가 남지 않았다 — 숨 고르기와 돌로 버텨라', 'No claps left — get by with breathing and stones')); Sfx.locked(); } return; }
      lim.left--;
      lim.used++;
    }
    S.clapCd = TUNING.clapCooldown;
    S.stats.claps++;
    const p = S.player;
    const target = reverbTarget(p.x, p.y);
    const pulse = emitPulse(p.x, p.y, TUNING.clapR, 'player', {
      sound: 'clap', fade: 2.4, reveals: true, remember: true, ringWidth: 3, target,
    });
    if (target) { S.decoys.push({ x: target.x, y: target.y, t: S.time }); addCue(target.x, target.y, COLORS.guard, 5000); }
    Sfx.clap();
    // 실제 메아리: 벽까지 거리에 따라 늦게 돌아오는 반향
    const ds = pulse.hits.filter((h) => h.wall).map((h) => h.d).sort((a, b) => a - b);
    if (ds.length) {
      const q = (f) => ds[Math.floor(f * (ds.length - 1))];
      const open = 1 - ds.length / pulse.hits.length; // 열린 공간일수록 메아리가 약함
      Sfx.echo(q(0.2) * 0.0012, 0.35 * (1 - open * 0.5));
      Sfx.echo(q(0.55) * 0.0012, 0.22 * (1 - open * 0.5));
      Sfx.echo(q(0.9) * 0.0012, 0.12 * (1 - open * 0.5));
    }
    S.shake = 3;
  }

  // 대리석 위의 박수: 겨눈 방향에서 가장 멀리 반사되는 벽 지점이 소리의 출처로 들린다
  // 소리가 들리는 범위: 실선 = 시야가 트인 곳, 안쪽 점선 = 벽 너머(반경 절반).
  // 지금 보이는 경비원 중 실제로 듣게 될 경비원에게는 붉은 고리 (hearSound와 같은 조건)
  function drawHearRange(x, y, R, col) {
    g.strokeStyle = rgba(col, 0.2);
    g.lineWidth = 1;
    g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.stroke();
    g.setLineDash([2, 6]);
    g.strokeStyle = rgba(col, 0.16);
    g.beginPath(); g.arc(x, y, R * TUNING.occludedHearing, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    for (const gd of S.guards) {
      if (seenAlpha(gd, 1.8) <= 0 && gd.state !== 'chase') continue;
      const d = dist(x, y, gd.x, gd.y);
      if (d > (lineOfSight(x, y, gd.x, gd.y) ? R : R * TUNING.occludedHearing)) continue;
      g.strokeStyle = rgba(COLORS.guard, 0.85);
      g.lineWidth = 2;
      g.beginPath(); g.arc(gd.x, gd.y, GUARD_R + 7, 0, Math.PI * 2); g.stroke();
    }
  }

  function reverbTarget(x, y) {
    if (!S.level.reverb || tileAt(x, y) !== 4) return null;
    const w = toWorld(S.mouse);
    const aim = Math.atan2(w.y - y, w.x - x);
    // 겨눈 방향의 벽 (좁은 부채꼴 안에서 중앙값)
    const ds = [];
    for (let i = -4; i <= 4; i++) ds.push({ d: castRay(x, y, aim + i * 0.02, TUNING.clapR * 1.6), a: aim + i * 0.02 });
    ds.sort((a, b) => a.d - b.d);
    const best = ds[4];
    const d = Math.max(0, best.d - 14);
    return { x: x + Math.cos(best.a) * d, y: y + Math.sin(best.a) * d };
  }

  function throwStone(wx, wy) {
    const p = S.player;
    if (p.stones <= 0) { flash(tr('돌이 없습니다', 'No stones left')); return; }
    const land = stoneLanding(wx, wy);
    if (land.d < TUNING.stoneMin) { flash(tr('너무 가깝습니다 — 더 멀리 조준하세요', 'Too close — aim farther away')); return; }
    p.stones--;
    S.stats.stonesThrown++;
    S.stones.push({ sx: p.x, sy: p.y, ex: land.x, ey: land.y, t: 0, dur: 0.25 + land.d / 700 });
  }

  function stoneLanding(wx, wy) {
    const p = S.player;
    const a = Math.atan2(wy - p.y, wx - p.x);
    const want = Math.min(dist(p.x, p.y, wx, wy), TUNING.stoneRange);
    const wallD = castRay(p.x, p.y, a, want);
    const d = wallD < want ? Math.max(0, wallD - 6) : want;
    return { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d, d, a };
  }

  function flash(m, t = 2.2) { S.msg = m; S.msgT = t; }

  // ---------- 업데이트 ----------
  function updatePlayer(dt) {
    const p = S.player;
    let mx = 0, my = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
    p.sneaking = keys.has('ShiftLeft') || keys.has('ShiftRight');
    if (S.touchMove) {
      const d = Math.hypot(S.touchMove.dx, S.touchMove.dy);
      if (d > 10) { mx = S.touchMove.dx / d; my = S.touchMove.dy / d; p.sneaking = d < 40; }
      else p.sneaking = true; // 손가락을 대고 멈추면 숨 고르기
      // 대리석 위에서 박수 방향: 이동 방향
      if (d > 10) S.mouse = { x: (p.x - S.cam.x) * ZOOM + mx * 200, y: (p.y - S.cam.y) * ZOOM + HUD_H + my * 200 };
    }
    p.moving = mx !== 0 || my !== 0;
    const ox = p.x, oy = p.y;
    const wasHidden = p.hidden;
    p.hidden = tileAt(p.x, p.y) === 3;
    if (p.hidden && !wasHidden) onHide();
    S.trail.push({ t: S.time, x: p.x, y: p.y });
    while (S.trail.length && S.time - S.trail[0].t > 4) S.trail.shift();
    if (p.moving) {
      p.breathT = 0;
      const len = Math.hypot(mx, my);
      mx /= len; my /= len;
      p.facing = Math.atan2(my, mx);
      const sp = p.sneaking ? TUNING.sneakSpeed : TUNING.walkSpeed;
      moveCircle(p, mx * sp * dt, my * sp * dt, PLAYER_R);
      p.stepT -= dt;
      if (p.stepT <= 0) {
        p.stepT = p.sneaking ? TUNING.sneakStepEvery : TUNING.walkStepEvery;
        const gravel = isGravelAt(p.x, p.y);
        let r = p.sneaking ? TUNING.sneakStepR : TUNING.walkStepR;
        if (gravel) r = p.sneaking ? TUNING.gravelSneakR : TUNING.gravelWalkR;
        if (tileAt(p.x, p.y) === 3) r *= 0.5; // 커튼이 소리를 흡수
        emitPulse(p.x, p.y, r, 'player', {
          sound: gravel ? 'gravel' : 'step', fade: 1.0, ringAlpha: gravel ? 0.6 : 0.35,
          wallAlpha: 0.7, reveals: true, remember: true,
        });
        if (gravel) Sfx.gravel(p.sneaking); else Sfx.step(p.sneaking);
      }
    } else {
      p.stepT = Math.min(p.stepT, 0.12);
      // 멈춰서 Shift: 숨을 고르며 아주 작은 소리로 주변을 느낀다 (경비원은 못 들음)
      if (p.sneaking) {
        p.breathT += dt;
        if (p.breathT >= TUNING.breathEvery) {
          p.breathT = 0;
          emitPulse(p.x, p.y, TUNING.breathR, 'player', { quiet: true, fade: 1.2, ringAlpha: 0.3, wallAlpha: 0.6, reveals: true, remember: true, speed: 120 });
        }
      } else p.breathT = 0;
    }
    p.vx = (p.x - ox) / Math.max(dt, 1e-4);
    p.vy = (p.y - oy) / Math.max(dt, 1e-4);

    for (const t of S.treasures) {
      if (!t.taken && dist(p.x, p.y, t.x, t.y) < 18) {
        t.taken = true;
        p.treasure++;
        Sfx.pickup();
        const left = S.treasures.filter((x) => !x.taken).length;
        flash(left ? tr(`보물 획득! 남은 보물 ${left}개 · 체크포인트 저장`, `Treasure taken! ${left} left · checkpoint saved`) : tr('모든 보물을 훔쳤다! 출구로!', 'All treasure stolen! To the exit!'));
        S.slowT = 0.45;
        emitPulse(t.x, t.y, 150, 'treasure', { fade: 1.2, ringAlpha: 1, ringWidth: 3, wallAlpha: 0.6, speed: 260 });
        saveCheckpoint();
        if (!left && S.level.alarm) startAlarm();
      }
    }
    for (const s of S.pickups) {
      if (!s.taken && dist(p.x, p.y, s.x, s.y) < 18) {
        s.taken = true;
        p.stones += 2;
        flash(tr('돌 2개 획득', 'Picked up 2 stones'));
        Sfx.stone(1, 0);
      }
    }
    for (const e of S.exits) {
      if (dist(p.x, p.y, e.x, e.y) >= 18) continue;
      const left = S.treasures.filter((x) => !x.taken).length;
      if (e.sealed) { if (S.msgT <= 0) { flash(tr('이 출구는 봉쇄됐다 — 다른 출구로!', 'This exit is sealed — find the other one!')); Sfx.locked(); } }
      else if (left === 0) { startExit(e); return; }
      else if (S.msgT <= 0) { flash(tr(`출구가 잠겨 있습니다 — 보물 ${left}개 남음`, `The exit is locked — ${left} treasure left`)); Sfx.locked(); }
    }
  }

  // 커튼에 숨는 순간: 쫓던 경비원은 1초 전의 당신 위치를 기억하고 엉뚱한 방향을 추측한다
  function onHide() {
    const p = S.player;
    const old = S.trail.find((q) => S.time - q.t <= 1.0) || S.trail[S.trail.length - 1] || p;
    for (const gd of S.guards) {
      if (gd.state !== 'chase' && gd.state !== 'alert') continue;
      gd.lastKnown = { x: old.x, y: old.y };
      gd.lastVel = { x: old.x - p.x + (Math.random() - 0.5) * 40, y: old.y - p.y + (Math.random() - 0.5) * 40 };
      gd.predicted = false;
      gd.route = [];
    }
  }

  function moveCircle(e, dx, dy, r) {
    e.x += dx;
    resolve(e, r);
    e.y += dy;
    resolve(e, r);
  }

  function resolve(e, r) {
    const tx0 = Math.floor((e.x - r) / TILE), tx1 = Math.floor((e.x + r) / TILE);
    const ty0 = Math.floor((e.y - r) / TILE), ty1 = Math.floor((e.y + r) / TILE);
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (!isWall(tx, ty)) continue;
        const nx = clamp(e.x, tx * TILE, tx * TILE + TILE);
        const ny = clamp(e.y, ty * TILE, ty * TILE + TILE);
        const dx = e.x - nx, dy = e.y - ny;
        const d2 = dx * dx + dy * dy;
        if (d2 < r * r) {
          const d = Math.sqrt(d2) || 0.0001;
          const push = r - d;
          if (d2 === 0) { e.y -= push; continue; }
          e.x += (dx / d) * push;
          e.y += (dy / d) * push;
        }
      }
    }
  }

  function updateStones(dt) {
    for (const s of S.stones) {
      s.t += dt;
      if (!s.done && s.t >= s.dur) {
        s.done = true;
        emitPulse(s.ex, s.ey, TUNING.stoneR, 'stone', { sound: 'stone', fade: 1.8, reveals: true, remember: true, ringWidth: 2 });
        Sfx.stone(volFor(s.ex, s.ey) * 0.8 + 0.2, panFor(s.ex));
      }
    }
    S.stones = S.stones.filter((s) => !s.done || s.t < s.dur + 0.1);
  }

  function guardRouteTo(gd, x, y) { gd.route = findPath(gd.x, gd.y, x, y); }

  function enterChase(gd) {
    gd.state = 'chase';
    gd.icon = '!';
    gd.iconT = S.time;
    gd.lostT = 0;
    gd.seenT = S.time;
    gd.chaseT = S.time; // 가속 타이머는 '비춰진 시각(seenT)'과 따로 둔다
    gd.chaseD = dist(gd.x, gd.y, S.player.x, S.player.y);
    if (S.spotLog) S.spotLog.push({ x: S.player.x, y: S.player.y, t: S.levelTime }); // 소리 지도의 '!'
    S.stats.spotted++;
    if (S.isTouch && navigator.vibrate) try { navigator.vibrate(120); } catch (e) { /* 무시 */ }
    gd.predicted = false;
    if (S.time - gd.heardT > 8) gd.heardKind = null;
    Sfx.alert(panFor(gd.x));
    // 동료를 부르는 외침
    emitPulse(gd.x, gd.y, TUNING.guardShoutR, 'guard', { sound: 'shout', source: gd, fade: 1.0, ringAlpha: 0.9, ringWidth: 4, wallAlpha: 0.35, cue: 900 });
    flash(gd.blind ? (gd.heardKind === 'touch' ? tr('파수꾼과 몸이 부딪혔다!', 'You bumped into the Sentinel!') : tr('파수꾼이 움직임을 느꼈다! 멀어진 뒤 멈춰라!', 'The Sentinel sensed you move! Get away, then freeze!')) : tr('발각됐다! 시야를 끊고 도망쳐!', 'Spotted! Break line of sight and run!'));
    caption('shout', tr('경비원의 외침!', 'Guard shouts!'), gd.x, gd.y);
  }

  // 맹인 파수꾼: 주기적으로 박수를 쳐서, 파동이 닿는 순간 움직이는 것을 "본다"
  function updateBlindEcho(gd, d) {
    const p = S.player;
    gd.clapT -= S.lastDt;
    if (gd.clapT <= 0) {
      gd.clapT = gd.state === 'chase' ? 1.3 : hardNow() ? 2.4 : 3.2;
      emitPulse(gd.x, gd.y, TUNING.blindR, 'guard', { fade: 1.8, ringAlpha: 0.95, ringWidth: 3, wallAlpha: 0.8, remember: true, reveals: true, cue: 1200 });
      gd.echo = { t0: S.time, prevR: 0 };
      const v = volFor(gd.x, gd.y);
      Sfx.guardClap(Math.max(0.25, v), panFor(gd.x));
      caption('g' + S.guards.indexOf(gd), tr('파수꾼의 박수 — 멈춰라', "Sentinel's clap — freeze"), gd.x, gd.y);
    }
    if (!gd.echo) return;
    const r = (S.time - gd.echo.t0) * TUNING.pulseSpeed;
    if (d > gd.echo.prevR - 2 && d <= r + 2 && d <= TUNING.blindR && lineOfSight(gd.x, gd.y, p.x, p.y)) {
      if (p.moving) {
        gd.lastKnown = { x: p.x, y: p.y };
        gd.lastVel = { x: p.vx, y: p.vy };
        gd.heardKind = 'echo';
        gd.heardT = S.time;
        gd.suspStart = -99;
        if (gd.state !== 'chase') { gd.suspicion = 1; enterChase(gd); }
        gd.lostT = 0;
        gd.predicted = false;
        guardRouteTo(gd, p.x, p.y);
      } else showTip('stillsafe', tr('파수꾼의 파동이 당신을 스쳤지만, 멈춰 있었기에 들키지 않았다.', "The Sentinel's wave passed over you, but you were still — unseen."));
    }
    gd.echo.prevR = r;
    if (r > TUNING.blindR) gd.echo = null;
  }

  function updateGuards(dt) {
    S.lastDt = dt;
    const p = S.player;
    if (S.graceT > 0) { S.graceT -= dt; return; }
    for (const gd of S.guards) {
      const d = dist(gd.x, gd.y, p.x, p.y);
      const toP = Math.atan2(p.y - gd.y, p.x - gd.x);
      const inCone = d < TUNING.visionRange && Math.abs(angDiff(gd.dir, toP)) < TUNING.visionHalfAngle;
      const near = d < TUNING.nearSense && (p.moving && !p.sneaking);
      const hiddenOk = !p.hidden || (Math.floor(gd.x / TILE) === Math.floor(p.x / TILE) && Math.floor(gd.y / TILE) === Math.floor(p.y / TILE));
      const sees = !gd.blind && (inCone || near) && hiddenOk && lineOfSight(gd.x, gd.y, p.x, p.y);
      if (gd.blind) {
        updateBlindEcho(gd, d);
        // 몸이 닿으면 멈춰 있어도 안다
        const sameTile = Math.floor(gd.x / TILE) === Math.floor(p.x / TILE) && Math.floor(gd.y / TILE) === Math.floor(p.y / TILE);
        if (gd.state !== 'chase' && (sameTile || d < 18)) {
          gd.lastKnown = { x: p.x, y: p.y };
          gd.lastVel = { x: p.vx, y: p.vy };
          gd.heardKind = 'touch';
          gd.heardT = S.time;
          gd.suspicion = 1;
          enterChase(gd);
          gd.lostT = 0;
          guardRouteTo(gd, p.x, p.y);
          showTip('blindtouch', tr('파수꾼은 부딪힌 것을 느낀다. 멈춰 서되, 그의 길목에서는 비켜서라.', 'The Sentinel feels what he bumps into. Freeze — but never on his path.'));
        }
      }
      if (sees && gd.suspicion < 0.01) gd.suspStart = S.time;

      if (sees) {
        const closeness = 1 - d / TUNING.visionRange;
        const rate = 0.35 + closeness * 1.3 + (p.moving && !p.sneaking ? 0.4 : 0) + (gd.state === 'investigate' || gd.state === 'alert' ? 0.3 : 0);
        gd.suspicion = Math.min(1, gd.suspicion + rate * dt);
        gd.lastKnown = { x: p.x, y: p.y };
        gd.lastVel = { x: p.vx, y: p.vy };
        if (gd.state === 'chase') { gd.lostT = 0; gd.predicted = false; }
        else if (gd.suspicion >= 1) enterChase(gd);
        else if (gd.suspicion > 0.45 && gd.state !== 'alert') {
          gd.state = 'alert';
          gd.icon = '?';
          gd.iconT = S.time;
          if (!gd.heardKind) gd.heardKind = 'sight';
          Sfx.suspicious(panFor(gd.x));
        } else if (gd.suspicion > 0.12 && gd.icon !== '?') { gd.icon = '?'; gd.iconT = S.time; }
      } else if (gd.state !== 'chase') {
        gd.suspicion = Math.max(0, gd.suspicion - dt * 0.3);
      }

      let speed = TUNING.guardSpeed;
      if (gd.state === 'chase') {
        // 발견 직후 0.25초는 외치며 멈칫하고, 가까이서(70px 이내) 들켰다면 그 뒤 1.2초 동안 돌진한다
        const ct = S.time - (gd.chaseT ?? -99);
        speed = ct < TUNING.chaseReact ? TUNING.guardAlertSpeed : TUNING.guardChaseSpeed * (ct < TUNING.chaseReact + TUNING.chaseBurst && gd.chaseD <= TUNING.chaseBurstD ? TUNING.chaseBurstMul : 1);
        if (sees) gd.route = [{ x: p.x, y: p.y }];
        else {
          gd.lostT += dt;
          if (!gd.route.length && gd.lastKnown && !gd.predicted) {
            // 마지막으로 본 지점에서 달아나던 방향으로 조금 더 간 곳을 추측한다
            gd.predicted = true;
            const v = gd.lastVel, sp = Math.hypot(v.x, v.y) || 1;
            const ang = Math.atan2(v.y, v.x) + (Math.random() - 0.5) * 1.2;
            const guess = Math.min(castRay(gd.lastKnown.x, gd.lastKnown.y, ang, 70) - 10, 70) * (sp > 5 ? 1 : 0);
            guardRouteTo(gd, gd.lastKnown.x + Math.cos(ang) * guess, gd.lastKnown.y + Math.sin(ang) * guess);
          }
          if (gd.lostT > TUNING.loseSight) {
            gd.state = 'look';
            gd.lookT = 3;
            gd.suspicion = 0.5;
            gd.icon = '?';
            gd.iconT = S.time;
            flash(tr('경비원이 당신을 놓쳤다', 'The guard lost you'));
          }
        }
        if (d < TUNING.catchDist + PLAYER_R && (sees || gd.blind)) { caught(gd); return; }
      } else if (gd.state === 'alert') {
        // 경계: 의심스러운 쪽을 바라보며 천천히 다가간다
        speed = TUNING.guardAlertSpeed;
        if (sees) {
          gd.dir += angDiff(gd.dir, toP) * Math.min(1, dt * 4);
          if (!gd.route.length || S.time % 0.5 < dt) guardRouteTo(gd, p.x, p.y);
        } else if (gd.suspicion < 0.2) {
          gd.state = 'look';
          gd.lookT = 2;
        } else if (!gd.route.length && gd.lastKnown) guardRouteTo(gd, gd.lastKnown.x, gd.lastKnown.y);
      } else if (gd.state === 'patrol') {
        if (gd.path.length === 1) {
          const post = gd.path[0];
          const px = post.tx * TILE + TILE / 2, py = post.ty * TILE + TILE / 2;
          if (!gd.route.length && dist(gd.x, gd.y, px, py) > 4) guardRouteTo(gd, px, py);
          if (!gd.route.length) {
            speed = 0;
            const want = (gd.postDir ?? 0) + Math.sin(S.time * 0.7 + gd.x) * 0.35;
            gd.dir += angDiff(gd.dir, want) * Math.min(1, dt * 2);
          }
        } else if (!gd.route.length) {
          if (gd.wait > 0) {
            gd.wait -= dt;
            speed = 0;
          } else {
            gd.pi = (gd.pi + 1) % gd.path.length;
            const wp = gd.path[gd.pi];
            guardRouteTo(gd, wp.tx * TILE + TILE / 2, wp.ty * TILE + TILE / 2);
            gd.wait = 0.6 + Math.random() * 1.0;
          }
        }
      } else if (gd.state === 'investigate') {
        speed = TUNING.guardSpeed * 1.25;
        if (!gd.route.length) { gd.state = 'look'; gd.lookT = 2.5; }
      } else if (gd.state === 'look') {
        speed = 0;
        gd.lookT -= dt;
        gd.dir += dt * 1.8 * Math.sin(S.time * 1.3 + gd.x);
        if (gd.lookT <= 0) {
          gd.state = 'patrol';
          gd.icon = '';
          gd.suspicion = 0;
          gd.heardKind = null;
          const wp = gd.path[gd.pi];
          guardRouteTo(gd, wp.tx * TILE + TILE / 2, wp.ty * TILE + TILE / 2);
        }
      }

      if (speed > 0 && gd.route.length) {
        const tgt = gd.route[0];
        const dd = dist(gd.x, gd.y, tgt.x, tgt.y);
        const want = Math.atan2(tgt.y - gd.y, tgt.x - gd.x);
        if (!(gd.state === 'alert' && sees)) gd.dir += angDiff(gd.dir, want) * Math.min(1, dt * 8);
        if (dd < 3) gd.route.shift();
        else {
          const step = Math.min(dd, speed * dt);
          moveCircle(gd, Math.cos(want) * step, Math.sin(want) * step, GUARD_R - 2);
        }
        gd.stepT -= dt * (speed / TUNING.guardSpeed);
        if (gd.stepT <= 0) {
          gd.stepT = TUNING.guardStepEvery;
          const gravel = isGravelAt(gd.x, gd.y);
          let r = gd.state === 'chase' ? TUNING.guardStepR * 1.3 : TUNING.guardStepR;
          if (gravel) r *= 1.6;
          emitPulse(gd.x, gd.y, r, 'guard', { fade: 0.8, ringAlpha: 0.75, ringWidth: 2, wallAlpha: 0.45, cue: 640, dir: gd.blind ? null : gd.dir });
          const v = volFor(gd.x, gd.y);
          if (v > 0) { Sfx.guardStep(v, panFor(gd.x)); caption('g' + S.guards.indexOf(gd), gd.state === 'chase' ? tr('경비원이 달려온다', 'Guard running') : tr('경비원 발소리', 'Guard footsteps'), gd.x, gd.y); }
        }
      } else {
        // 서 있는 경비원도 가끔 몸을 움직이며 작은 소리를 낸다
        gd.idleT -= dt;
        if (gd.idleT <= 0) {
          gd.idleT = 2.2 + Math.random() * 1.8;
          emitPulse(gd.x, gd.y, 46, 'guard', { fade: 0.7, ringAlpha: 0.65, ringWidth: 2, wallAlpha: 0.35, speed: 150, cue: 500, dir: gd.blind ? null : gd.dir });
          const v = volFor(gd.x, gd.y);
          if (v > 0) { Sfx.guardStep(v * 0.5, panFor(gd.x)); caption('g' + S.guards.indexOf(gd), tr('경비원이 서 있다', 'Guard standing'), gd.x, gd.y); }
        }
      }
      if (gd.icon && gd.state === 'patrol' && S.time - gd.iconT > 1.5) gd.icon = '';
    }
  }

  function updateAmbient(dt) {
    for (const t of S.treasures) {
      if (t.taken) continue;
      t.humT -= dt;
      if (t.humT <= 0) {
        t.humT = TUNING.humEvery;
        emitPulse(t.x, t.y, TUNING.humR, 'treasure', { fade: 0.5, ringAlpha: 0.7, ringWidth: 2, wallAlpha: 0, speed: 90, cue: 900 });
        const v = volFor(t.x, t.y);
        if (v > 0.03) { Sfx.treasureHum(v, panFor(t.x)); caption('t' + S.treasures.indexOf(t), tr('보물 울림', 'Treasure hum'), t.x, t.y); }
      }
    }
    for (const e of S.exits) {
      if (e.sealed) continue;
      e.humT -= dt;
      if (e.humT <= 0) {
        const open = S.treasures.every((t) => t.taken);
        e.humT = open ? TUNING.humEvery * 0.6 : TUNING.humEvery * 1.2;
        emitPulse(e.x, e.y, open ? TUNING.humR * 2.5 : TUNING.humR, 'exit', { fade: 0.5, ringAlpha: open ? 0.7 : 0.4, wallAlpha: open ? 0.3 : 0, speed: open ? 140 : 70, cue: open ? 5000 : 900 });
        const v = volFor(e.x, e.y);
        if (v > 0.03 || open) Sfx.exitHum(Math.max(v, open ? 0.3 : 0), panFor(e.x));
        if (open || v > 0.2) caption('exit' + S.exits.indexOf(e), tr('출구 울림', 'Exit hum'), e.x, e.y);
      }
    }
  }

  function updateBell(dt) {
    S.maskT = Math.max(0, S.maskT - dt);
    const b = S.bell;
    if (!b) return;
    b.t -= dt;
    if (b.t <= 0) {
      b.t = b.every;
      S.maskT = TUNING.bellMask;
      S.maskFlashed = false;
      emitPulse(b.x, b.y, TUNING.bellR, 'bell', { fade: 2.6, ringAlpha: 0.9, ringWidth: 4, wallAlpha: 0.8, reveals: true, revealGuards: false, remember: true, speed: 420, cue: 5000 });
      Sfx.bell(clamp(volFor(b.x, b.y) + 0.3, 0, 1), panFor(b.x));
      caption('bell', tr('종소리 — 3초간 당신의 소리가 묻힌다', 'Bell — your sounds are masked for 3 s'), b.x, b.y);
    }
  }

  function startAlarm(restoring) {
    S.alarm = true;
    S.alarmT = 2.0; // 철문 소리와 열린 출구의 울림을 듣고 방향을 정할 시간
    Sfx.alarmLoop(true);
    if (!restoring && S.exits.length > 1) {
      const i = Math.floor(Math.random() * S.exits.length);
      S.exits[i].sealed = true;
      const sealed = S.exits[i];
      Sfx.clang(panFor(sealed.x));
      caption('seal', tr('철문이 닫히는 소리', 'An iron gate slams shut'), sealed.x, sealed.y);
      S.exits.forEach((e) => { if (!e.sealed) e.humT = 0.3; });
      flash(tr('경보! 출구 하나가 봉쇄됐다 — 열린 출구의 울림을 들어라', 'Alarm! One exit is sealed — listen for the open one'));
      saveCheckpoint();
    } else if (!restoring) flash(tr('경보! 경비원들이 몰려온다 — 출구로!', 'Alarm! Guards are converging — run for the exit!'));
  }

  function updateAlarm(dt) {
    if (!S.alarm) return;
    if (!S.player.hidden) S.alarmSeen = { x: S.player.x, y: S.player.y };
    S.alarmT -= dt;
    if (S.alarmT <= 0) {
      S.alarmT = TUNING.alarmEvery;
      Sfx.siren();
      caption('alarm', tr('경보 사이렌 — 경비원들이 모여든다', 'Alarm siren — guards converging'), S.player.x, S.player.y);
      // 경보는 대략의 위치만 알려 준다. 커튼 뒤에 숨었다면 숨기 직전의 자리로
      const base = S.player.hidden && S.alarmSeen ? S.alarmSeen : S.player;
      for (const gd of S.guards) {
        if (gd.state === 'chase') continue;
        gd.state = 'investigate';
        gd.heardKind = 'alarm';
        gd.heardT = S.time;
        let tx = base.x, ty = base.y;
        for (let k = 0; k < 8; k++) {
          const a = Math.random() * Math.PI * 2, r = 48 + Math.random() * 40;
          const x = base.x + Math.cos(a) * r, y = base.y + Math.sin(a) * r;
          if (!isWall(Math.floor(x / TILE), Math.floor(y / TILE)) && lineOfSight(base.x, base.y, x, y)) { tx = x; ty = y; break; }
        }
        gd.route = findPath(gd.x, gd.y, tx, ty);
        gd.icon = '?';
        gd.iconT = S.time;
      }
    }
  }

  function showTip(id, text) {
    if (S.tipsSeen.has(id)) return;
    S.tipsSeen.add(id);
    S.tip = { text, t: S.time };
  }

  function updateTips() {
    const p = S.player, tu = S.tutorial, li = S.levelIndex;
    const tile = tileAt(p.x, p.y);
    if (S.level.alarm && !S.alarm) {
      const left = S.treasures.filter((t) => !t.taken);
      if (left.length === 1 && dist(p.x, p.y, left[0].x, left[0].y) < 110) showTip('lastvault', tr('마지막 보물입니다 — 들면 경보가 울리고 출구 하나가 봉쇄됩니다. 경비원이 멀어졌을 때 드세요.', 'Last treasure — taking it sounds the alarm and seals one exit. Take it when the guards are far away.'));
    }
    if (li === 1 && S.levelTime > 5) showTip('facing', tr('붉은 발소리 고리에서 더 밝은 쪽이 경비원이 바라보는 방향입니다.', 'The brighter side of a red footstep ring is where that guard is facing.'));
    if (li === 0 || (S.daily && S.daily.trial && S.progress.unlocked <= 1)) { // 체험(처음 온 사람)에게도 첫 레벨의 안내를
      if (!tu.clapped && S.stats.claps > 0) { tu.clapped = true; S.tipsSeen.add('clap'); showTip('afterclap', S.isTouch ? tr('벽이 보였나요? 왼쪽을 끌어 움직이세요. 한 번 본 벽은 희미하게 기억됩니다.', 'See the walls? Drag on the left to move. Walls you have seen stay faintly remembered.') : tr('벽이 보였나요? WASD로 움직이세요. 한 번 본 벽은 희미하게 기억됩니다.', 'See the walls? Move with WASD. Walls you have seen stay faintly remembered.')); }
      if (!tu.clapped && S.levelTime > 2.5) showTip('clap', S.isTouch ? tr('오른쪽 아래 박수 버튼을 눌러 보세요.', 'Press the clap button at the bottom right.') : tr('Space — 어둠 속에서 박수를 쳐 보세요.', 'Space — clap in the dark.'));
      if (S.levelTime > 14 && S.treasures.some((t) => !t.taken && !t.known)) showTip('find', tr('금빛 링과 소리(헤드폰 권장), 화면 가장자리의 금색 삼각형이 보물 방향입니다.', 'Golden rings, the hum (headphones!) and gold triangles at the screen edge point to treasure.'));
      if (S.treasures.every((t) => t.taken)) showTip('exit', tr('출구가 열렸습니다. 초록 울림을 따라가세요.', 'The exit is open. Follow the green hum.'));
    }
    // L2: 고정 경비원을 한 번 비춰 시야를 반드시 보여 준다
    if (S.level.introReveal && S.levelTime > 0.8 && S.levelTime < 4.5) {
      for (const gd of S.guards) if (gd.path.length === 1) gd.seenT = S.time;
    }
    if (S.level.chaseTip && S.levelTime > 1.2) showTip('chaseTip', tr('보랏빛 물결은 커튼입니다. 추격당하면 모퉁이를 돌아 커튼 속으로 숨으세요.', 'Purple ripples are curtains. When chased, round a corner and hide inside one.'));
    if (S.guards.some((gd) => gd.blind) && S.levelTime > 1) showTip('blindIntro', tr('붉고 큰 파동이 오면 멈추세요. 파수꾼은 움직이는 것만 봅니다. 그의 박수는 당신의 등불이기도 합니다.', 'When a big red wave comes, freeze. The Sentinel only sees what moves. His claps light your way too.'));
    if (S.guards.some((gd) => S.time - gd.seenT < 0.1)) showTip('cone', tr('붉은 부채꼴은 경비원의 시야입니다. 등 뒤는 안전하고, 가까우면 발소리를 듣습니다.', "The red cone is a guard's sight. Behind him is safe, but up close he hears footsteps."));
    if (tile === 2) showTip('gravel', tr('자갈: 살금살금 걸어도 시끄럽습니다.', 'Gravel: loud even when sneaking.'));
    if (tile === 3) showTip('curtain', tr('커튼 속: 경비원이 같은 칸에 들어오지 않는 한 보이지 않습니다.', 'Inside a curtain: invisible unless a guard steps into your tile.'));
    if (tile === 4) showTip('marble', tr((S.isTouch ? '화면을 탭해 벽을 겨누고' : '마우스로 벽을 겨누고') + ' 박수 — 소리가 그 벽에서 난 것처럼 들립니다. 실선 원 안의 경비원이 속고, 벽 너머는 안쪽 점선 원까지만 닿습니다.', (S.isTouch ? 'Tap to aim at a wall' : 'Aim at a wall with the mouse') + ' and clap — it sounds as if it came from that wall. Guards inside the circle are fooled — through walls, only inside the inner dotted circle.'));
    if (S.bell && S.maskT > 0) showTip('mask', tr('종이 울리는 동안 당신의 발소리와 박수는 들리지 않습니다. 돌은 예외!', 'While the bell rings, your steps and claps go unheard. Stones are the exception!'));
    if (p.stones > 0 && S.levelIndex === 2) showTip('stone', S.isTouch ? tr('돌 버튼을 누른 뒤 원하는 곳을 탭하면 던집니다.', 'Press the stone button, then tap where to throw.') : tr('마우스 클릭으로 돌을 던집니다. 착지점 원을 확인하세요.', 'Click to throw a stone. Watch the landing circle.'));
  }

  function updateTension(dt) {
    let t = 0;
    for (const gd of S.guards) {
      if (gd.state === 'chase') t = 1;
      else t = Math.max(t, gd.suspicion);
    }
    if (t > 0.2) {
      S.heartT -= dt;
      if (S.heartT <= 0) {
        S.heartT = 0.95 - t * 0.5;
        Sfx.heart(0.4 + t * 0.6);
      }
    } else S.heartT = 0;
  }

  function caught(gd) {
    setScreen('caught');
    Sfx.caught();
    if (S.isTouch && navigator.vibrate) try { navigator.vibrate([60, 40, 200]); } catch (e) { /* 무시 */ }
    S.shake = 8;
    let reason, tip;
    const k = S.time - gd.heardT < 10 ? gd.heardKind : null;
    if (S.time - gd.suspStart < 1.0 && (!k || k === 'sight')) {
      reason = tr('모퉁이에서 경비원과 정면으로 마주쳤습니다.', 'You ran into a guard face to face at a corner.');
      tip = tr('모퉁이를 돌기 전에 붉은 발소리가 가까운지 확인하세요. 멈춰서 Shift를 누르면 숨소리로 주변을 느낄 수 있습니다.', 'Before turning a corner, check for close red footsteps. Stop and hold Shift to sense your surroundings by breath.');
    } else if (k === 'echo') {
      reason = tr('파수꾼의 박수 파동이 움직이는 당신을 비췄습니다.', "The Sentinel's clap caught you moving.");
      tip = tr('파수꾼이 박수를 치면(크고 붉은 파동) 멈추세요. 멈춘 것은 보이지 않습니다 — 단, 그의 길목만은 비켜서서.', 'When the Sentinel claps (big red wave), freeze. Still things are invisible — just not on his path.');
    } else if (k === 'touch') {
      reason = tr('파수꾼의 순찰로 위에 서 있다가 몸이 부딪혔습니다.', 'You stood on the Sentinel\'s path and he bumped into you.');
      tip = tr('파수꾼은 멈춘 것은 못 보지만 부딪힌 것은 느낍니다. 그는 바깥 벽을 따라 돕니다 — 멈출 때는 회랑 안쪽 줄로 비켜서세요.', 'He cannot see still things but feels what he bumps. He walks along the outer wall — freeze on the inner lane.');
    } else if (k === 'alarm') {
      reason = tr('경보를 듣고 몰려온 경비원에게 발견됐습니다.', 'A guard drawn by the alarm found you.');
      tip = tr('경보 중에는 경비원이 5초마다 당신 위치로 모입니다. 멈추지 말고 출구로, 막히면 커튼 뒤로.', 'During the alarm guards converge on you every 5 s. Keep moving to the exit; if blocked, hide in a curtain.');
    } else if (k === 'shout') {
      reason = tr('동료의 외침을 듣고 달려온 경비원에게 발견됐습니다.', "A guard came running at his partner's shout and found you.");
      tip = tr('한 명에게 들키면 동료가 몰려옵니다. 시야를 끊고 커튼 뒤에 숨으세요.', 'One guard spotting you calls the others. Break sight and hide in a curtain.');
    } else if (k && k !== 'sight' && SOUND_NAME[k]) {
      reason = tr(`경비원이 당신의 ${SOUND_NAME[k]}를 듣고 다가와 발견했습니다.`, `A guard heard your ${SOUND_NAME[k]}, came over and found you.`);
      tip = {
        step: tr('경비원 근처에서는 Shift로 살금살금 걸으세요. 발소리가 훨씬 작아집니다.', 'Near guards, hold Shift to sneak. Your steps get much quieter.'),
        gravel: tr('자갈 바닥은 살금살금 걸어도 시끄럽습니다. 경비원이 멀어졌을 때 건너세요.', 'Gravel is loud even when sneaking. Cross when guards are far away.'),
        clap: tr('박수는 멀리까지 들립니다. 경비원 발소리(붉은 파동)가 멀 때 치세요.', 'Claps carry far. Clap when guard footsteps (red waves) are distant.'),
        stone: tr('돌은 자신과 멀리, 경비원이 와도 괜찮은 곳에 던지세요.', 'Throw stones far from yourself, where a visiting guard does no harm.'),
        shout: tr('한 명에게 들키면 동료가 몰려옵니다. 시야를 끊고 커튼 뒤에 숨으세요.', 'One guard spotting you calls the others. Break sight and hide in a curtain.'),
        alarm: tr('경보 중에는 경비원이 당신 위치로 계속 모입니다. 보물을 들기 전에 탈출 경로를 확인하세요.', 'During the alarm guards keep converging on you. Plan your escape before taking the treasure.'),
      }[k];
    } else {
      reason = tr('경비원의 시야에 들어갔습니다.', "You walked into a guard's sight.");
      tip = tr('박수로 경비원이 어느 쪽을 보는지 확인하세요. 추격당하면 모퉁이를 돌아 시야를 끊거나 커튼 뒤에 숨으세요.', 'Clap to see which way guards face. When chased, round a corner to break sight or hide in a curtain.');
    }
    S.caughtInfo = { gd, reason, tip, x: gd.x, y: gd.y };
    S.ghostReplay = S.ghost.slice();
    emitPulse(S.player.x, S.player.y, 400, 'guard', { fade: 3, ringWidth: 3 });
  }

  function copyResult() {
    const st = S.stats;
    if (S.daily) {
      const d = S.daily, md = `${+d.key.slice(4, 6)}/${+d.key.slice(6)}`, no = dailyNumber(d.key);
      const stars = '★'.repeat(st.stars) + '☆'.repeat(3 - st.stars);
      const streak = d.live ? dailyStreak() : 0;
      const cl = S.dailyClaps ? ` · ${tr('박수', 'claps')} ${S.dailyClaps.used}/${S.dailyClaps.max}` : '';
      // 링크에 내 경로를 담아, 받은 사람이 같은 의뢰에서 내 유령과 함께 달리게 한다
      const url = /^https?:/.test(location.protocol) ? `\n${location.origin}${location.pathname}?daily=${d.key}#${friendHash(st)}` : '';
      const m = SETTINGS.lang === 'en'
        ? `Echo Thief · Daily Heist #${no} (${md})${d.trial ? ' · trial' : d.live ? '' : ' practice'} ${stars}${streak > 1 ? ` 🔥${streak}` : ''}\n${lvName(S.level)} [${dailyLabel(d)}]\nnoise ${Math.round(st.noise)}/${S.noisePar} · ${st.time.toFixed(1)}s · spotted ${st.spotted}${cl}${url}`
        : `메아리 도둑 · 오늘의 의뢰 #${no} (${md})${d.trial ? ' · 체험' : d.live ? '' : ' 연습'} ${stars}${streak > 1 ? ` 🔥${streak}` : ''}\n${S.level.name} [${dailyLabel(d)}]\n소음 ${Math.round(st.noise)}/${S.noisePar} · ${st.time.toFixed(1)}초 · 발각 ${st.spotted}${cl}${url}`;
      try { navigator.clipboard.writeText(m).then(() => flash(tr('결과를 복사했습니다', 'Result copied')), () => flash(tr('복사할 수 없습니다', 'Could not copy'))); } catch (e) { flash(tr('복사할 수 없습니다', 'Could not copy')); }
      return;
    }
    const msg = SETTINGS.lang === 'en'
      ? (S.challenge ? `[Three Claps ${S.challenge.used}/${TUNING.challengeClaps}] ` : '') + `Echo Thief ${'★'.repeat(st.stars)}${'☆'.repeat(3 - st.stars)} ${S.levelIndex + 1}. ${lvName(S.level)} · ${st.time.toFixed(1)}s · noise ${Math.round(st.noise)} · spotted ${st.spotted}${SETTINGS.hard ? ' · hard' : ''}`
      : (S.challenge ? `[세 번의 박수 ${S.challenge.used}/${TUNING.challengeClaps}] ` : '') + `메아리 도둑 ${'★'.repeat(st.stars)}${'☆'.repeat(3 - st.stars)} ${S.levelIndex + 1}. ${S.level.name} · ${st.time.toFixed(1)}초 · 소음 ${Math.round(st.noise)} · 발각 ${st.spotted}${SETTINGS.hard ? ' · 하드' : ''}`
      + (/^https?:/.test(location.protocol) && !S.challenge ? `\n${location.origin}${location.pathname}?level=${S.levelIndex + 1}` : '');
    try {
      navigator.clipboard.writeText(msg).then(() => flash(tr('결과를 복사했습니다', 'Result copied')), () => flash(tr('복사할 수 없습니다', 'Could not copy')));
    } catch (e) { flash(tr('복사할 수 없습니다', 'Could not copy')); }
  }

  function startExit(e) {
    setScreen('exiting');
    S.exitAt = { x: e.x, y: e.y };
    Sfx.alarmLoop(false);
    emitPulse(e.x, e.y, 220, 'exit', { fade: 1.2, ringAlpha: 1, ringWidth: 4, wallAlpha: 0.8, speed: 300 });
  }

  function winLevel() {
    setScreen('win');
    Sfx.win();
    const st = S.stats;
    let stars = 1;
    if (st.spotted === 0) stars++;
    if (st.noise <= S.noisePar) stars++;
    st.stars = stars;
    st.time = S.levelTime;
    st.ghostDiff = S.daily && S.daily.friend ? st.time - S.daily.friend.t : null;
    if (S.daily && !S.daily.live) { st.newBest = false; return; }
    if (S.daily) {
      const rec = (S.progress.daily = S.progress.daily || {});
      const prev = rec[S.daily.key];
      st.newBest = !prev || st.noise < prev.noise;
      rec[S.daily.key] = {
        stars: Math.max(prev ? prev.stars : 0, stars),
        noise: Math.min(prev ? prev.noise : Infinity, Math.round(st.noise)),
        time: Math.min(prev ? prev.time : Infinity, +st.time.toFixed(1)),
        lv: S.level.id, // 의뢰 알고리즘이 바뀌어도 어떤 레벨의 기록인지 안다
      };
      saveProgress();
      return;
    }
    const key = lvKey(S.levelIndex);
    const prev = S.progress.best[key];
    st.newBest = !prev || st.noise < prev.noise;
    st.ghostDiff = S.bestGhost ? st.time - S.bestGhost.t : null;
    if (!S.challenge && (st.newBest || !S.bestGhost)) saveGhost(key, st.time, S.runPath);
    // 기록은 항목별로 병합한다: 최저 소음, 최단 시간, 한 번이라도 발각 없이 깼는지
    const bestTime = Math.min(prev ? prev.bestTime ?? prev.time : Infinity, +st.time.toFixed(1));
    S.progress.best[key] = {
      noise: Math.min(prev ? prev.noise : Infinity, Math.round(st.noise)),
      time: bestTime,
      bestTime,
      clean: !!(prev && prev.clean) || st.spotted === 0,
    };
    if (S.challenge && S.levelIndex === window.LEVELS.length - 1) {
      const used = S.challenge.used;
      S.progress.challengeBest = Math.min(S.progress.challengeBest ?? Infinity, used);
      st.challengeDone = used;
    }
    S.progress.stars[key] = Math.max(S.progress.stars[key] || 0, stars);
    S.progress.unlocked = Math.max(S.progress.unlocked, Math.min(window.LEVELS.length, S.levelIndex + 2));
    saveProgress();
  }

  function updateCamera(snap) {
    let fx = S.player.x, fy = S.player.y;
    if (S.screen === 'caught' && S.caughtInfo) { fx = (fx + S.caughtInfo.x) / 2; fy = (fy + S.caughtInfo.y) / 2 + 40; }
    const mw = S.W * TILE, mh = S.H * TILE;
    const tx = mw <= VW ? (mw - VW) / 2 : clamp(fx - VW / 2, 0, mw - VW);
    const ty = mh <= VH ? (mh - VH) / 2 : clamp(fy - VH / 2, 0, mh - VH);
    if (snap) { S.cam.x = tx; S.cam.y = ty; }
    else { S.cam.x += (tx - S.cam.x) * 0.12; S.cam.y += (ty - S.cam.y) * 0.12; }
  }

  function update(dt) {
    S.time += dt;
    S.screenT += dt;
    if (S.msgT > 0) S.msgT -= dt;
    S.shake = Math.max(0, S.shake - dt * 20);
    if (S.screen === 'play') {
      if (S.slowT > 0) { S.slowT -= dt; dt *= 0.35; }
      if (hardNow() || (S.daily && S.daily.mods.includes('fade'))) for (let i = 0; i < S.known.length; i++) if (S.known[i] > 0) S.known[i] = Math.max(0, S.known[i] - dt * 0.07);
      S.levelTime += dt;
      S.clapCd = Math.max(0, S.clapCd - dt);
      updatePlayer(dt);
      if (S.screen !== 'play') return;
      updateStones(dt);
      updateGuards(dt);
      if (S.screen !== 'play') return;
      updateAmbient(dt);
      updateTips();
      updateBell(dt);
      updateAlarm(dt);
      updateTension(dt);
      updatePulses(dt);
      updateCamera(false);
      S.cues = S.cues.filter((c) => S.time - c.t < 1);
      S.decoys = S.decoys.filter((c) => S.time - c.t < 1.6);
      S.ghostT -= dt;
      if (S.ghostT <= 0) {
        S.ghostT = 0.1;
        S.ghost.push({ p: { x: S.player.x, y: S.player.y }, g: S.guards.map((gd) => ({ x: gd.x, y: gd.y })) });
        if (S.ghost.length > 60) S.ghost.shift();
      }
      // 이번 판의 경로: 레벨 시간 기준 0.1초 칸에 기록 (체크포인트 재시도 시 그 시점부터 이어서)
      const ri = Math.max(0, Math.floor(S.levelTime * 10));
      if (S.runPath.length > ri) S.runPath.length = ri;
      while (S.runPath.length <= ri && S.runPath.length < 6000) S.runPath.push([Math.round(S.player.x), Math.round(S.player.y)]);
    } else if (S.screen === 'caught') {
      const slow = S.screenT < 0.6 ? 0.25 : 1;
      updatePulses(dt * slow);
      updateCamera(false);
    } else if (S.screen === 'exiting') {
      updatePulses(dt);
      if (S.screenT > 0.9) winLevel();
    } else if (S.screen === 'win') {
      updatePulses(dt);
    } else if (S.screen === 'title' || S.screen === 'end' || S.screen === 'settings') {
      updateTitle(dt);
    }
  }

  // ---------- 타이틀 배경 ----------
  const title = { pulses: [], t: 0 };
  function updateTitle(dt) {
    title.t -= dt;
    if (title.t <= 0) {
      title.t = 0.9 + Math.random() * 0.8;
      const c = [COLORS.player, COLORS.guard, COLORS.treasure, COLORS.exit][Math.floor(Math.random() * 4)];
      title.pulses.push({ x: Math.random() * VIEW_W, y: Math.random() * VIEW_H, r: 0, max: 120 + Math.random() * 200, c });
    }
    for (const p of title.pulses) p.r += dt * 160;
    title.pulses = title.pulses.filter((p) => p.r < p.max);
  }

  // ---------- 렌더링 ----------
  function render() {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#000';
    g.fillRect(0, 0, VIEW_W, VIEW_H);
    if (S.isTouch && window.innerHeight > window.innerWidth * 1.1) {
      text(tr('기기를 가로로 돌려 주세요', 'Please rotate your device'), VIEW_W / 2, VIEW_H / 2 - 20, 40, [255, 255, 255], 'center', 1, 'bold');
      text(tr('메아리 도둑은 가로 화면에서 플레이합니다', 'Echo Thief is played in landscape'), VIEW_W / 2, VIEW_H / 2 + 40, 22, COLORS.player, 'center', 0.8);
      return;
    }
    if (S.screen === 'title') { renderTitle(); return; }
    if (S.screen === 'settings') { renderTitleRings(); renderPaused(); return; }
    if (S.screen === 'end') { renderTitleRings(); renderEnd(); return; }
    let z = ZOOM;
    const sh = SETTINGS.shake ? S.shake : 0;
    const sx = (Math.random() - 0.5) * sh, sy = (Math.random() - 0.5) * sh;
    g.setTransform(z, 0, 0, z, -S.cam.x * z + sx, -S.cam.y * z + HUD_H + sy);
    renderMemory();
    renderPulses();
    renderEntities();
    g.setTransform(1, 0, 0, 1, 0, 0);
    renderHUD();
    if (S.screen === 'intro') renderIntro();
    else if (S.screen === 'caught') { renderCaught(); if (S.screenT > 0.6) renderResultButtons(); }
    else if (S.screen === 'win' && S.soundMap) renderSoundMap();
    else if (S.screen === 'win') { renderWin(); renderResultButtons(); }
    else if (S.screen === 'paused') renderPaused();
  }

  function renderMemory() {
    // 메아리로 맞은 벽 "면"만 기억해서 그린다
    g.lineWidth = 1.5;
    const W = S.W;
    for (let ty = 0; ty < S.H; ty++) {
      for (let tx = 0; tx < W; tx++) {
        const base = (ty * W + tx) * 4;
        const x = tx * TILE, y = ty * TILE;
        for (let f = 0; f < 4; f++) {
          const k = S.known[base + f];
          if (k <= 0) continue;
          g.strokeStyle = rgba(COLORS.player, TUNING.memoryAlpha * k * contrast());
          g.beginPath();
          if (f === 0) { g.moveTo(x, y); g.lineTo(x + TILE, y); }
          else if (f === 2) { g.moveTo(x, y + TILE); g.lineTo(x + TILE, y + TILE); }
          else if (f === 3) { g.moveTo(x, y); g.lineTo(x, y + TILE); }
          else { g.moveTo(x + TILE, y); g.lineTo(x + TILE, y + TILE); }
          g.stroke();
        }
      }
    }
    // 기억된 특수 바닥: 자갈은 점, 커튼은 물결
    for (let k = 0; k < S.knownGravel.length; k++) {
      if (!S.knownGravel[k]) continue;
      const x = (k % W) * TILE, y = ((k / W) | 0) * TILE;
      if (S.grid[k] === 4) {
        g.strokeStyle = rgba(COLORS.marble, 0.07);
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(x + 4, y + 12);
        g.quadraticCurveTo(x + 10, y + 7, x + 16, y + 12);
        g.quadraticCurveTo(x + 22, y + 17, x + 28, y + 12);
        g.stroke();
        continue;
      }
      if (S.grid[k] === 3) {
        g.strokeStyle = rgba(COLORS.curtain, 0.45);
        g.lineWidth = 1.5;
        for (let i = 0; i < 4; i++) {
          g.beginPath();
          const lx = x + 5 + i * 7;
          g.moveTo(lx, y + 2);
          g.bezierCurveTo(lx + 4, y + 10, lx - 4, y + 20, lx, y + TILE - 2);
          g.stroke();
        }
        continue;
      }
      g.fillStyle = rgba(COLORS.gravel, 0.28);
      for (let i = 0; i < 6; i++) {
        const ox = ((i * 37 + k * 13) % 26) + 3, oy = ((i * 53 + k * 7) % 26) + 3;
        g.fillRect(x + ox, y + oy, 2, 2);
      }
    }
  }

  function sameWallLine(h, h2) {
    if (h.face < 0 || h2.face < 0) return false;
    if ((h.face & 1) !== (h2.face & 1)) return false;
    if (h.face % 2 === 0) return Math.abs(h.y - h2.y) < 0.5 && Math.abs(h.x - h2.x) < TILE * 1.5;
    return Math.abs(h.x - h2.x) < 0.5 && Math.abs(h.y - h2.y) < TILE * 1.5;
  }

  function renderPulses() {
    const now = S.time;
    g.lineCap = 'round';
    for (const p of S.pulses) {
      const r = p.t * p.speed;
      const n = p.hits.length;
      if (r < p.radius) {
        const ra = p.ringAlpha * (1 - r / p.radius) * contrast();
        const drawRing = (rr, w, a) => {
          if (rr <= 0) return;
          g.strokeStyle = rgba(p.color, a);
          g.lineWidth = w;
          g.beginPath();
          let drawing = false;
          for (let i = 0; i <= n; i++) {
            const h = p.hits[i % n];
            const ang = ((i % n) / n) * Math.PI * 2;
            if (rr < h.d) {
              const x = p.x + Math.cos(ang) * rr, y = p.y + Math.sin(ang) * rr;
              if (!drawing) { g.moveTo(x, y); drawing = true; } else g.lineTo(x, y);
            } else drawing = false;
          }
          g.stroke();
        };
        if (p.ringWidth > 2) {
          drawRing(r, p.ringWidth * 3, ra * 0.15); // 글로우
          drawRing(r - 14, 1, ra * 0.4); // 이중 링
        }
        drawRing(r, p.ringWidth, ra);
        if (p.dir != null) {
          // 링과 같은 방식으로, 벽에 닿은 부분은 잘라 그린다
          g.strokeStyle = rgba(p.color, Math.min(1, ra * 1.6));
          g.lineWidth = p.ringWidth + 2;
          g.beginPath();
          const span = Math.ceil((0.45 / (Math.PI * 2)) * n);
          const c0 = Math.round(((((p.dir % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2)) * n);
          let on = false;
          for (let j = -span; j <= span; j++) {
            const i = (((c0 + j) % n) + n) % n;
            const ang = (i / n) * Math.PI * 2;
            if (r < p.hits[i].d) { const x = p.x + Math.cos(ang) * r, y = p.y + Math.sin(ang) * r; if (on) g.lineTo(x, y); else { g.moveTo(x, y); on = true; } } else on = false;
          }
          g.stroke();
        }
      }
      // 발소리 자리에 시선 방향 쐐기 잔상 (0.7초)
      if (p.dir != null && p.t < 0.7) {
        const wa = (1 - p.t / 0.7) * 0.7 * contrast();
        g.fillStyle = rgba(p.color, wa);
        g.beginPath();
        g.moveTo(p.x + Math.cos(p.dir) * 16, p.y + Math.sin(p.dir) * 16);
        g.lineTo(p.x + Math.cos(p.dir + 2.5) * 7, p.y + Math.sin(p.dir + 2.5) * 7);
        g.lineTo(p.x + Math.cos(p.dir - 2.5) * 7, p.y + Math.sin(p.dir - 2.5) * 7);
        g.closePath();
        g.fill();
      }
      if (p.wallAlpha <= 0) continue;
      g.lineWidth = 2;
      const step = (Math.PI * 2) / n;
      for (let i = 0; i < n; i++) {
        const h = p.hits[i];
        if (h.rev < 0) continue;
        const age = now - h.rev;
        if (age > p.fade) continue;
        const a = p.wallAlpha * Math.pow(1 - age / p.fade, 1.5) * (0.45 + 0.55 * (1 - h.d / p.radius)) * contrast();
        if (a <= 0.01) continue;
        const h2 = p.hits[(i + 1) % n];
        g.strokeStyle = rgba(p.color, a);
        if (h2.rev >= 0 && (sameWallLine(h, h2) || dist(h.x, h.y, h2.x, h2.y) < h.d * step * 2.2 + 4)) {
          g.beginPath();
          g.moveTo(h.x, h.y);
          g.lineTo(h2.x, h2.y);
          g.stroke();
        } else {
          g.fillStyle = g.strokeStyle;
          g.fillRect(h.x - 1, h.y - 1, 2, 2);
        }
      }
    }
  }

  function glow(x, y, r, c, a) {
    if (a <= 0.005) return;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, rgba(c, a));
    grd.addColorStop(1, rgba(c, 0));
    g.fillStyle = grd;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }

  function seenAlpha(e, dur = 1.6) {
    return clamp(1 - (S.time - e.seenT) / dur, 0, 1);
  }

  function renderEntities() {
    const now = S.time;
    // 보물: 소리가 닿으면 밝게, 한 번 본 뒤엔 희미하게 기억
    for (const t of S.treasures) {
      if (t.taken) continue;
      const a = Math.max(seenAlpha(t, 2.4), t.known ? 0.22 : 0);
      if (a <= 0) continue;
      glow(t.x, t.y, 22, COLORS.treasure, 0.5 * a);
      g.save();
      g.translate(t.x, t.y);
      g.rotate(now * 1.2);
      g.strokeStyle = rgba(COLORS.treasure, a);
      g.lineWidth = 2;
      g.strokeRect(-6, -6, 12, 12);
      g.restore();
    }
    for (const s of S.pickups) {
      if (s.taken) continue;
      const a = Math.max(seenAlpha(s, 2.4), s.known ? 0.25 : 0);
      if (a <= 0) continue;
      g.fillStyle = rgba(COLORS.stone, a);
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.arc(s.x - 5 + i * 5, s.y + (i % 2) * 3 - 1, 3, 0, Math.PI * 2);
        g.fill();
      }
    }
    for (const e of S.exits) {
      const open = S.treasures.every((t) => t.taken) && !e.sealed;
      const a = Math.max(seenAlpha(e, 2.4), e.known ? 0.25 : 0, open ? 0.6 : 0);
      if (e.sealed) {
        if (a <= 0) continue;
        g.strokeStyle = rgba(COLORS.guard, a);
        g.lineWidth = 2.5;
        g.beginPath();
        g.moveTo(e.x - 8, e.y - 8); g.lineTo(e.x + 8, e.y + 8);
        g.moveTo(e.x + 8, e.y - 8); g.lineTo(e.x - 8, e.y + 8);
        g.stroke();
        continue;
      }
      if (a > 0) {
        glow(e.x, e.y, open ? 34 : 20, COLORS.exit, (open ? 0.6 : 0.3) * a);
        g.strokeStyle = rgba(COLORS.exit, a);
        g.lineWidth = 2;
        g.beginPath();
        g.arc(e.x, e.y, 10, 0, Math.PI * 2);
        g.stroke();
        if (!open) {
          g.beginPath();
          g.moveTo(e.x - 6, e.y);
          g.lineTo(e.x + 6, e.y);
          g.stroke();
        }
      }
    }
    for (const s of S.stones) {
      if (s.done) continue;
      const k = s.t / s.dur;
      const x = s.sx + (s.ex - s.sx) * k, y = s.sy + (s.ey - s.sy) * k - Math.sin(k * Math.PI) * 18;
      g.fillStyle = rgba(COLORS.stone, 0.9);
      g.beginPath();
      g.arc(x, y, 3, 0, Math.PI * 2);
      g.fill();
    }
    if (S.bell) {
      const b = S.bell;
      const ring = clamp(1 - (b.every - b.t) / 1.5, 0, 1);
      g.strokeStyle = rgba(COLORS.bell, 0.35 + 0.65 * ring);
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(b.x - 9, b.y + 8);
      g.quadraticCurveTo(b.x - 8, b.y - 10, b.x, b.y - 11);
      g.quadraticCurveTo(b.x + 8, b.y - 10, b.x + 9, b.y + 8);
      g.closePath();
      g.stroke();
      glow(b.x, b.y, 30, COLORS.bell, 0.15 + 0.4 * ring);
    }
    // 경비원: 플레이어의 소리가 닿았을 때만 몸체와 시야가 보인다
    for (const gd of S.guards) {
      const a = gd.state === 'chase' ? 1 : seenAlpha(gd, 1.8);
      if (a > 0 && gd.blind) {
        // 눈 없는 파수꾼: 시야 대신 이중 고리
        glow(gd.x, gd.y, 24, COLORS.guard, 0.45 * a);
        g.strokeStyle = rgba(COLORS.guard, a);
        g.lineWidth = 2;
        g.beginPath();
        g.arc(gd.x, gd.y, GUARD_R, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.arc(gd.x, gd.y, GUARD_R + 5, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.moveTo(gd.x - 5, gd.y);
        g.lineTo(gd.x + 5, gd.y);
        g.stroke();
      } else if (a > 0) {
        g.fillStyle = rgba(COLORS.guard, 0.10 * a + gd.suspicion * 0.15 * a);
        g.beginPath();
        g.moveTo(gd.x, gd.y);
        const steps = 18;
        for (let i = 0; i <= steps; i++) {
          const ang = gd.dir - TUNING.visionHalfAngle + (i / steps) * TUNING.visionHalfAngle * 2;
          const d = castRay(gd.x, gd.y, ang, TUNING.visionRange);
          g.lineTo(gd.x + Math.cos(ang) * d, gd.y + Math.sin(ang) * d);
        }
        g.closePath();
        g.fill();
        glow(gd.x, gd.y, 20, COLORS.guard, 0.4 * a);
        g.strokeStyle = rgba(COLORS.guard, a);
        g.lineWidth = 2;
        g.beginPath();
        g.arc(gd.x, gd.y, GUARD_R, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.moveTo(gd.x, gd.y);
        g.lineTo(gd.x + Math.cos(gd.dir) * 14, gd.y + Math.sin(gd.dir) * 14);
        g.stroke();
      }
      // 의심/경보 아이콘: 경비원이 보일 때, 혹은 방금 소리를 냈을 때(중얼거림)만
      const iconFresh = S.time - gd.iconT < 1.4;
      if ((gd.icon || gd.suspicion > 0.05) && (a > 0 || iconFresh || gd.state === 'chase')) {
        const ic = gd.icon || '?';
        const col = ic === '!' ? COLORS.guard : [255, 220, 120];
        const ia = Math.max(a, iconFresh ? 1 - (S.time - gd.iconT) / 1.4 : 0, gd.state === 'chase' ? 1 : 0);
        g.font = 'bold 18px system-ui, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'alphabetic';
        g.fillStyle = rgba(col, 0.95 * ia);
        g.fillText(ic, gd.x, gd.y - 16);
        if (gd.state !== 'chase' && gd.suspicion > 0.05 && a > 0) {
          g.fillStyle = rgba([60, 20, 20], 0.8 * a);
          g.fillRect(gd.x - 12, gd.y - 34, 24, 4);
          g.fillStyle = rgba(COLORS.guard, 0.95 * a);
          g.fillRect(gd.x - 12, gd.y - 34, 24 * gd.suspicion, 4);
        }
      }
    }
    // 메아리 기만: 경비원이 소리의 출처로 착각한 지점
    for (const dc of S.decoys) {
      const a = 1 - (S.time - dc.t) / 1.6;
      g.strokeStyle = rgba(COLORS.guard, a * 0.8);
      g.lineWidth = 2;
      g.beginPath();
      g.arc(dc.x, dc.y, 10 + (1 - a) * 16, 0, Math.PI * 2);
      g.stroke();
      g.font = 'bold 16px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = rgba(COLORS.guard, a);
      g.fillText('?', dc.x, dc.y);
    }
    // 잡힌 뒤: 마지막 6초의 경비원 동선 유령 리플레이
    if (S.screen === 'caught' && S.screenT > 0.6 && S.ghostReplay && S.ghostReplay.length > 1) {
      const fr = S.ghostReplay;
      const n = fr[0].g.length;
      for (let i = 0; i < n; i++) {
        g.strokeStyle = rgba(COLORS.guard, 0.35);
        g.lineWidth = 2;
        g.setLineDash([4, 4]);
        g.beginPath();
        fr.forEach((f, j) => (j ? g.lineTo(f.g[i].x, f.g[i].y) : g.moveTo(f.g[i].x, f.g[i].y)));
        g.stroke();
      }
      g.strokeStyle = rgba(COLORS.player, 0.35);
      g.beginPath();
      fr.forEach((f, j) => (j ? g.lineTo(f.p.x, f.p.y) : g.moveTo(f.p.x, f.p.y)));
      g.stroke();
      g.setLineDash([]);
      const k = Math.floor(((S.screenT - 0.6) * 10) % fr.length);
      const f = fr[k];
      f.g.forEach((q) => { g.fillStyle = rgba(COLORS.guard, 0.8); g.beginPath(); g.arc(q.x, q.y, 6, 0, Math.PI * 2); g.fill(); });
      g.fillStyle = rgba(COLORS.player, 0.8);
      g.beginPath();
      g.arc(f.p.x, f.p.y, 4, 0, Math.PI * 2);
      g.fill();
    }
    // 최고 기록 유령: 지난번 가장 조용했던 나 (벽은 밝히지 않는다)
    if (S.bestGhost && (SETTINGS.bestGhost || S.bestGhost.friend) && (S.screen === 'play' || S.screen === 'paused')) {
      const pts = S.bestGhost.pts, f = (S.levelTime * 10) / (S.bestGhost.step || 1), i = Math.floor(f);
      const over = i - (pts.length - 1); // 경로가 끝난 뒤 0.6초 동안 출구에서 사라진다
      if (pts.length && over < 6) {
        const ii = Math.min(i, pts.length - 1);
        const a = pts[ii], b = pts[Math.min(ii + 1, pts.length - 1)];
        const jump = Math.hypot(b[0] - a[0], b[1] - a[1]) > 40 * (S.bestGhost.step || 1); // 체크포인트 이음매: 보간하지 않는다
        const k = over > 0 || jump ? 0 : f - i;
        const gx = a[0] + (b[0] - a[0]) * k, gy = a[1] + (b[1] - a[1]) * k;
        const alpha = over > 0 ? 1 - over / 6 : 1;
        const gc = S.bestGhost.friend ? '255,170,90' : '200,240,255';
        g.strokeStyle = `rgba(${gc},${0.18 * alpha})`;
        g.lineWidth = 2;
        g.beginPath();
        for (let j = Math.max(1, ii - 7); j <= ii; j++) {
          const q = pts[j - 1], r = pts[j];
          if (Math.hypot(r[0] - q[0], r[1] - q[1]) > 40 * (S.bestGhost.step || 1)) continue;
          g.moveTo(q[0], q[1]); g.lineTo(r[0], r[1]);
        }
        g.stroke();
        g.fillStyle = `rgba(${gc},${(S.bestGhost.friend ? 0.5 : 0.35) * alpha})`;
        g.beginPath();
        g.arc(gx, gy, (PLAYER_R - 2) * (over > 0 ? 1 + over / 3 : 1), 0, Math.PI * 2);
        g.fill();
      }
    }
    // 플레이어
    const p = S.player;
    if (S.screen === 'exiting') {
      const k = clamp(S.screenT / 0.9, 0, 1);
      glow(S.exitAt.x, S.exitAt.y, 30 + 60 * k, COLORS.exit, 0.6 * (1 - k));
      g.fillStyle = rgba(COLORS.player, 1 - k);
      g.beginPath();
      g.arc(p.x + (S.exitAt.x - p.x) * k, p.y + (S.exitAt.y - p.y) * k, 5 * (1 - k) + 0.5, 0, Math.PI * 2);
      g.fill();
      return;
    }
    const heard = S.time - p.heardT < 0.8;
    glow(p.x, p.y, 26, heard ? COLORS.guard : p.hidden ? COLORS.curtain : COLORS.player, 0.35);
    g.fillStyle = rgba(p.hidden ? COLORS.curtain : COLORS.player, 1);
    g.beginPath();
    g.arc(p.x, p.y, p.sneaking ? 4 : 5, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = rgba(COLORS.player, 0.6);
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(p.x, p.y, PLAYER_R, p.facing - 0.6, p.facing + 0.6);
    g.stroke();
    if (S.screen === 'play' && S.level.reverb && tileAt(p.x, p.y) === 4) {
      const w = toWorld(S.mouse);
      const aim = Math.atan2(w.y - p.y, w.x - p.x);
      g.strokeStyle = rgba(COLORS.marble, 0.5);
      g.lineWidth = 2;
      g.beginPath();
      g.arc(p.x, p.y, 16, aim - 0.35, aim + 0.35);
      g.stroke();
      const tgt = reverbTarget(p.x, p.y);
      if (tgt) {
        g.setLineDash([2, 6]);
        g.strokeStyle = rgba(COLORS.marble, 0.25);
        g.beginPath();
        g.moveTo(p.x, p.y);
        g.lineTo(tgt.x, tgt.y);
        g.stroke();
        g.setLineDash([]);
        drawHearRange(tgt.x, tgt.y, TUNING.clapR, COLORS.guard);
        g.strokeStyle = rgba(COLORS.marble, 0.7);
        g.beginPath();
        g.arc(tgt.x, tgt.y, 7, 0, Math.PI * 2);
        g.stroke();
      }
    }
    // 돌 조준: 착지점 표시
    if (S.screen === 'play' && p.stones > 0 && S.mouse.y > HUD_H) {
      const w = toWorld(S.mouse);
      const land = stoneLanding(w.x, w.y);
      const ok = land.d >= TUNING.stoneMin;
      g.setLineDash([3, 6]);
      g.strokeStyle = rgba(ok ? COLORS.stone : COLORS.guard, 0.35);
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(land.x, land.y);
      g.stroke();
      g.setLineDash([]);
      g.strokeStyle = rgba(ok ? COLORS.stone : COLORS.guard, 0.6);
      g.beginPath();
      g.arc(land.x, land.y, 6, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = rgba(COLORS.stone, 0.06);
      g.beginPath();
      g.arc(p.x, p.y, TUNING.stoneRange, 0, Math.PI * 2);
      g.stroke();      if (ok) drawHearRange(land.x, land.y, TUNING.stoneR, COLORS.stone);
    }
  }

  // 너무 긴 문장(영어 등)은 화면(또는 maxW) 폭에 맞게 글자를 줄인다. 그린 폭을 돌려준다.
  function text(str, x, y, size, col, align = 'center', alpha = 1, weight = '', maxW = VIEW_W - 30) {
    g.font = `${weight} ${size}px "Noto Sans KR", system-ui, sans-serif`;
    let w = g.measureText(str).width;
    if (w > maxW) {
      size = Math.max(9, Math.floor(size * maxW / w));
      g.font = `${weight} ${size}px "Noto Sans KR", system-ui, sans-serif`;
      w = g.measureText(str).width;
    }
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillStyle = rgba(col, alpha);
    g.fillText(str, x, y, maxW);
    return Math.min(w, maxW);
  }

  function renderHUD() {
    const p = S.player;
    const L = S.level;
    g.fillStyle = '#05080a';
    g.fillRect(0, 0, VIEW_W, HUD_H);
    g.strokeStyle = 'rgba(80,240,255,0.15)';
    g.beginPath();
    g.moveTo(0, HUD_H - 0.5);
    g.lineTo(VIEW_W, HUD_H - 0.5);
    g.stroke();
    // 항목을 글자 폭에 맞춰 왼쪽부터 차례로 놓는다 (언어마다 길이가 달라서)
    let hx = Math.max(230, 14 + text(`${S.levelIndex + 1}. ${lvName(L)}`, 14, 17, 15, [200, 220, 230], 'left', 0.9, 'bold', 220) + 24);
    hx += text(`${tr('보물', 'Loot')} ${p.treasure}/${S.treasures.length}`, hx, 17, 15, COLORS.treasure, 'left') + 22;
    hx += text(`${tr('돌', 'Stones')} ${p.stones}`, hx, 17, 15, COLORS.stone, 'left') + 22;
    // 박수 쿨다운
    const cdk = 1 - S.clapCd / TUNING.clapCooldown;
    const lim = S.challenge || S.dailyClaps;
    hx += 6 + text(lim ? `${tr('박수', 'Clap')} ${lim.left}` : tr('박수', 'Clap'), hx, 17, 15, lim && lim.left <= 0 ? COLORS.guard : COLORS.player, 'left', cdk >= 1 ? 1 : 0.4);
    g.fillStyle = rgba(COLORS.player, 0.2);
    const cbx = hx, cbw = 40;
    hx += cbw + 22;
    g.fillRect(cbx, 13, cbw, 8);
    g.fillStyle = rgba(COLORS.player, 0.9);
    g.fillRect(cbx, 13, cbw * cdk, 8);
    // 마지막 소음 크기: 경비원이 들었으면 붉게
    const age = S.time - S.lastNoise.t;
    const nk = clamp(1 - age / 1.5, 0, 1);
    const ncol = S.lastNoise.heard ? COLORS.guard : COLORS.player;
    hx += 6 + text(tr('소리', 'Sound'), hx, 17, 15, ncol, 'left', 0.5 + 0.5 * nk);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.fillRect(hx, 13, 80, 8);
    g.fillStyle = rgba(ncol, 0.3 + 0.7 * nk);
    g.fillRect(hx, 13, 80 * clamp(S.lastNoise.r / TUNING.clapR, 0, 1) * (0.3 + 0.7 * nk), 8);
    hx += 87;
    if (S.lastNoise.heard && nk > 0) text(tr('들렸다!', 'Heard!'), hx, 17, 13, COLORS.guard, 'left', nk);
    hx += 62;
    // 누적 소음 / 목표
    const over = S.stats.noise > S.noisePar;
    if (S.levelIndex > 0) text(`${tr('소음', 'Noise')} ${Math.round(S.stats.noise)} / ${S.noisePar}`, Math.max(690, hx), 17, 13, over ? [255, 140, 120] : [170, 190, 200], 'left', 0.8);
    text(`${S.levelTime.toFixed(1)}s`, VIEW_W - 14, 17, 15, [200, 220, 230], 'right', 0.8);
    if (Sfx.muted) text('🔇', VIEW_W - 70, 17, 13, [200, 200, 200], 'right', 0.6);
    if (p.hidden) text(tr('커튼 뒤에 숨음', 'Hidden in curtain'), VIEW_W / 2, VIEW_H - 24, 14, COLORS.curtain, 'center', 0.8);
    else if (p.sneaking) text(p.moving ? tr('살금살금', 'Sneaking') : tr('숨 고르기', 'Listening'), VIEW_W / 2, VIEW_H - 24, 14, COLORS.player, 'center', 0.6);
    if (S.bell && S.screen === 'play') {
      const k = 1 - S.bell.t / S.bell.every;
      const masked = S.maskT > 0;
      const bw = text(masked ? tr('종소리 — 지금은 들리지 않는다!', 'Bell — you cannot be heard now!') : tr('종', 'Bell'), 14, HUD_H + 18, 13, COLORS.bell, 'left', masked ? 1 : 0.7, masked ? 'bold' : '');
      if (!masked) {
        g.fillStyle = rgba(COLORS.bell, 0.15);
        g.fillRect(22 + bw, HUD_H + 14, 100, 6);
        g.fillStyle = rgba(COLORS.bell, 0.8);
        g.fillRect(22 + bw, HUD_H + 14, 100 * k, 6);
      }
    }
    if (S.alarm) {
      const a = 0.25 + 0.2 * Math.sin(S.time * 8);
      g.strokeStyle = rgba(COLORS.guard, a);
      g.lineWidth = 10;
      g.strokeRect(5, HUD_H + 5, VIEW_W - 10, VIEW_H - HUD_H - 10);
    }
    renderCues();
    if (S.screen === 'play') renderCaptions();
    if (S.screen === 'play' && S.tip && S.time - S.tip.t < 6) {
      const a = Math.min(1, (6 - (S.time - S.tip.t)) / 0.8, (S.time - S.tip.t) / 0.3);
      g.font = '15px "Noto Sans KR", system-ui, sans-serif';
      const w = g.measureText(S.tip.text).width + 36;
      const ty = VIEW_H - 92;
      g.fillStyle = `rgba(10,30,36,${0.85 * a})`;
      g.fillRect(VIEW_W / 2 - w / 2, ty - 18, w, 36);
      g.strokeStyle = rgba(COLORS.player, 0.6 * a);
      g.strokeRect(VIEW_W / 2 - w / 2 + 0.5, ty - 17.5, w - 1, 35);
      text(S.tip.text, VIEW_W / 2, ty, 15, [230, 250, 255], 'center', a);
    }
    if (S.isTouch && S.screen === 'play') renderTouchControls();
    if (S.msgT > 0) text(S.msg, VIEW_W / 2, HUD_H + 34, 19, [255, 255, 255], 'center', Math.min(1, S.msgT));
    if (S.screen === 'play' && S.levelTime < 9 && L.hint && !(S.tip && S.time - S.tip.t < 6)) {
      text(hintFor(L), VIEW_W / 2, VIEW_H - 50, 16, [220, 230, 240], 'center', Math.min(1, (9 - S.levelTime) / 1.5) * 0.85, '', S.isTouch ? VIEW_W - 320 : VIEW_W - 30);
    }
    if (S.daily && (S.screen === 'play' || S.screen === 'paused')) text(`${tr('오늘의 의뢰', 'Daily')} #${dailyNumber(S.daily.key)}${S.daily.trial ? tr(' (체험)', ' (trial)') : S.daily.live ? '' : tr(' (연습)', ' (practice)')} · ${dailyLabel(S.daily)}`, 14, VIEW_H - 14, 12, COLORS.treasure, 'left', 0.6, '', S.isTouch ? 420 : 520);
    if (S.screen === 'play' && !S.isTouch) text(tr('Esc 메뉴·설정 · R 재시작 · M 소리', 'Esc menu · R restart · M mute'), VIEW_W - 14, VIEW_H - 14, 12, [150, 160, 170], 'right', 0.45);
  }

  function renderCaptions() {
    if (!SETTINGS.captions) return;
    const list = Object.values(S.captions).filter((c) => S.time - c.t < 1.8).sort((a, b) => b.t - a.t).slice(0, 4);
    // 플레이어가 왼쪽 위 자막 영역에 있으면 자막을 오른쪽 위로 옮긴다
    const psx = (S.player.x - S.cam.x) * ZOOM, psy = (S.player.y - S.cam.y) * ZOOM + HUD_H;
    // 경계에서 깜빡이지 않도록 40px 여유를 둔다
    const m = S.captionRight ? 40 : 0;
    const right = (S.captionRight = psx < 300 + m && psy < HUD_H + 150 + m);
    const y0 = HUD_H + (S.bell && !right ? 44 : 20) + (right && S.isTouch ? 80 : 0);
    list.forEach((c, i) => {
      const a = Math.min(1, (1.8 - (S.time - c.t)) / 0.6);
      const y = y0 + i * 20;
      g.font = '13px "Noto Sans KR", system-ui, sans-serif';
      const w = g.measureText(c.text).width + 14;
      g.fillStyle = `rgba(0,0,0,${0.6 * a})`;
      const x = right ? VIEW_W - 10 - w : 10;
      g.fillRect(x, y - 9, w, 18);
      text(c.text, x + 7, y, 13, c.danger ? [255, 150, 140] : [220, 230, 235], 'left', a);
    });
  }

  function renderTouchControls() {
    const T = touchLayout();
    if (S.touchMove && S.touchOrigin) {
      g.strokeStyle = rgba(COLORS.player, 0.35);
      g.lineWidth = 2;
      g.beginPath();
      g.arc(S.touchOrigin.x, S.touchOrigin.y, 60, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = rgba(COLORS.player, 0.18);
      g.beginPath();
      g.arc(S.touchOrigin.x, S.touchOrigin.y, 40, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = rgba(COLORS.player, 0.5);
      g.beginPath();
      g.arc(S.touchOrigin.x + S.touchMove.dx, S.touchOrigin.y + S.touchMove.dy, 18, 0, Math.PI * 2);
      g.fill();
    } else {
      text(tr('왼쪽을 끌어 이동 · 살짝 = 살금살금', 'Drag left side to move · gently = sneak'), 20, VIEW_H - 110, 12, [180, 190, 200], 'left', 0.5);
    }
    const btn = (b, label, on) => {
      g.fillStyle = on ? rgba(COLORS.player, 0.35) : 'rgba(255,255,255,0.06)';
      g.strokeStyle = rgba(COLORS.player, on ? 0.9 : 0.45);
      g.lineWidth = 2;
      g.beginPath();
      g.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      text(label, b.x, b.y, 15, [230, 250, 255], 'center', 0.9, 'bold');
    };
    btn(T.clap, tr('박수', 'Clap'), S.clapCd <= 0);
    if (S.player.stones > 0) btn(T.stone, S.stoneArmed ? tr('탭→', 'Tap→') : `${tr('돌', 'Stone')} ${S.player.stones}`, S.stoneArmed);
    btn(T.pause, 'Ⅱ', false);
  }

  function touchLayout() {
    return {
      clap: { x: VIEW_W - 85, y: VIEW_H - 95, r: 52 },
      stone: { x: VIEW_W - 85, y: VIEW_H - 215, r: 40 },
      pause: { x: VIEW_W - 44, y: HUD_H + 40, r: 32 },
    };
  }

  function renderCues() {
    if (S.daily && S.daily.mods.includes('ears')) return;
    const cx = VIEW_W / 2, cy = (VIEW_H + HUD_H) / 2;
    for (const c of S.cues) {
      const a = 1 - (S.time - c.t) / 1;
      if (a <= 0) continue;
      const sx = (c.x - S.cam.x) * ZOOM, sy = (c.y - S.cam.y) * ZOOM + HUD_H;
      const ang = Math.atan2(sy - cy, sx - cx);
      const hw = VIEW_W / 2 - 16, hh = (VIEW_H - HUD_H) / 2 - 16;
      const k = Math.min(hw / Math.abs(Math.cos(ang) || 1e-6), hh / Math.abs(Math.sin(ang) || 1e-6));
      const ex = cx + Math.cos(ang) * k, ey = cy + Math.sin(ang) * k;
      const size = 5 + 7 * c.k;
      g.save();
      g.translate(ex, ey);
      g.rotate(ang);
      g.fillStyle = rgba(c.color, a * (0.4 + 0.6 * c.k));
      g.beginPath();
      g.moveTo(size, 0);
      g.lineTo(-size * 0.7, -size * 0.7);
      g.lineTo(-size * 0.7, size * 0.7);
      g.closePath();
      g.fill();
      g.restore();
    }
  }

  function panel(h = 240, cy = VIEW_H / 2) {
    g.fillStyle = 'rgba(0,0,0,0.78)';
    g.fillRect(0, cy - h / 2, VIEW_W, h);
    g.strokeStyle = 'rgba(80,240,255,0.3)';
    g.beginPath();
    g.moveTo(0, cy - h / 2);
    g.lineTo(VIEW_W, cy - h / 2);
    g.moveTo(0, cy + h / 2);
    g.lineTo(VIEW_W, cy + h / 2);
    g.stroke();
  }

  function renderIntro() {
    panel(230);
    const L = S.level;
    text(S.daily ? `${tr('오늘의 의뢰', 'DAILY HEIST')} #${dailyNumber(S.daily.key)}${S.daily.trial ? tr(' · 체험', ' · TRIAL') : S.daily.live ? '' : tr(' · 연습', ' · PRACTICE')} · ${dailyLabel(S.daily)}${S.daily.friend ? tr(' · 친구의 유령(주황)과 함께', ' · with a friend\'s ghost (orange)') : ''}` : `LEVEL ${S.levelIndex + 1}`, VIEW_W / 2, VIEW_H / 2 - 75, 16, S.daily ? COLORS.treasure : COLORS.player, 'center', 0.9);
    text(lvName(L), VIEW_W / 2, VIEW_H / 2 - 35, 36, [255, 255, 255], 'center', 1, 'bold');
    text(hintFor(L), VIEW_W / 2, VIEW_H / 2 + 12, 17, [210, 220, 230], 'center', 0.9);
    if (S.daily && S.daily.trial) text(S.isTouch ? tr('왼쪽 드래그 이동 · 박수 버튼으로 주변을 보기 · 경비원(빨강)에게 들키지 말고 보물(금)을 훔쳐 출구(초록)로', 'Drag left to move · clap button to see · steal the gold, reach the green exit unseen by red guards') : tr('WASD 이동 · Shift 살금살금 · Space 박수로 주변을 보기 · 보물(금)을 훔쳐 출구(초록)로', 'WASD move · Shift sneak · Space clap to see · steal the gold and reach the green exit'), VIEW_W / 2, VIEW_H / 2 + 60, 13, [190, 220, 230], 'center', 0.85);
    if (S.levelIndex > 0) text(tr(`소음 목표 ${S.noisePar} 이하 · 한 번도 발각되지 않기`, `Noise ≤ ${S.noisePar} · never get spotted`), VIEW_W / 2, VIEW_H / 2 + 42, 14, COLORS.treasure, 'center', 0.7);
    const blink = 0.5 + 0.5 * Math.sin(S.time * 4);
    text(S.isTouch ? tr('탭해서 시작', 'Tap to start') : tr('Enter 또는 클릭으로 시작', 'Enter or click to start'), VIEW_W / 2, VIEW_H / 2 + 80, 15, COLORS.player, 'center', 0.5 + blink * 0.5);
  }

  function renderCaught() {
    if (S.screenT < 0.6) {
      // 슬로모션 동안 붉은 비네트
      const a = S.screenT / 0.6;
      const grd = g.createRadialGradient(VIEW_W / 2, VIEW_H / 2, 200, VIEW_W / 2, VIEW_H / 2, 600);
      grd.addColorStop(0, 'rgba(120,0,0,0)');
      grd.addColorStop(1, `rgba(120,0,0,${0.5 * a})`);
      g.fillStyle = grd;
      g.fillRect(0, 0, VIEW_W, VIEW_H);
      return;
    }
    const ci = S.caughtInfo || {};
    const cy = caughtPanelY();
    panel(S.isTouch ? 190 : 170, cy);
    text(tr('붙잡혔다!', 'Caught!'), VIEW_W / 2, cy - 52, 32, COLORS.guard, 'center', 1, 'bold');
    text(ci.reason || '', VIEW_W / 2, cy - 14, 17, [235, 235, 235]);
    text('💡 ' + (ci.tip || ''), VIEW_W / 2, cy + 16, 15, COLORS.treasure, 'center', 0.9);
    const ready = S.screenT >= 0.8;
    const retryLabel = S.checkpoint ? tr('Enter: 체크포인트에서 재시작', 'Enter: retry from checkpoint') : tr('Enter: 다시 시도', 'Enter: retry');
    text(tr('점선: 마지막 6초 동안의 경비원(빨강)과 당신(청록) 동선', 'Dotted lines: the last 6 s of guard (red) and your (cyan) movement'), VIEW_W / 2, cy < VIEW_H / 2 ? cy + 100 : cy - 100, 12, [200, 200, 200], 'center', 0.6);
    if (!S.isTouch) text(`${retryLabel}    ${tr('R: 처음부터    Esc: 타이틀', 'R: restart level    Esc: title')}`, VIEW_W / 2, cy + 52, 14, [200, 200, 200], 'center', ready ? 0.8 : 0.3);
  }

  function caughtPanelY() {
    const psy = (S.player.y - S.cam.y) * ZOOM + HUD_H;
    return psy > (VIEW_H + HUD_H) / 2 ? HUD_H + 95 : VIEW_H - 105;
  }

  // 터치용 결과 화면 버튼
  function resultButtons() {
    if (!S.isTouch) return [];
    const last = S.levelIndex + 1 >= window.LEVELS.length;
    if (S.daily && S.screen === 'win') {
      const list2 = [[tr('다시', 'Replay'), () => startLevel(S.levelIndex, true)], [tr('소리 지도', 'Sound map'), () => { S.soundMap = true; }], [tr('결과 복사', 'Copy'), copyResult], S.daily.trial ? [trialNextLabel(false), startFromTrial] : [tr('타이틀', 'Title'), () => setScreen('title')]];
      const w = 150, gap = 12, x0 = VIEW_W / 2 - (list2.length * w + (list2.length - 1) * gap) / 2;
      return list2.map(([label, act], i) => ({ label, act, x: x0 + i * (w + gap), y: VIEW_H / 2 + 104, w, h: 46 }));
    }
 if (S.screen === 'win') {
      // 두 줄: 위 [다시 · 다음▸] 크게, 아래 [소리 지도 · 결과 복사 · 타이틀]
      const top = [[tr('다시', 'Replay'), () => startLevel(S.levelIndex, true)], [last ? tr('엔딩 ▸', 'Ending ▸') : tr('다음 ▸', 'Next ▸'), advanceScreen]];
      const bot = [[tr('소리 지도', 'Sound map'), () => { S.soundMap = true; }], [tr('결과 복사', 'Copy'), copyResult], [tr('타이틀', 'Title'), () => setScreen('title')]];
      const row = (arr, w, h, gap, y) => { const x0 = VIEW_W / 2 - (arr.length * w + (arr.length - 1) * gap) / 2; return arr.map(([label, act], i) => ({ label, act, x: x0 + i * (w + gap), y, w, h })); };
      return row(top, 220, 54, 24, VIEW_H / 2 + 104).concat(row(bot, 170, 44, 20, VIEW_H / 2 + 166));
    }
    const list = false ? []
      : [[tr('재시도', 'Retry'), retry], [tr('처음부터', 'Restart'), () => startLevel(S.levelIndex, true)], [tr('타이틀', 'Title'), () => setScreen('title')]];
    const w = 150, h = 46, gap = 14;
    const y = S.screen === 'win' ? VIEW_H / 2 + 104 : caughtPanelY() + 30;
    const x0 = VIEW_W / 2 - (list.length * w + (list.length - 1) * gap) / 2;
    return list.map(([label, act], i) => ({ label, act, x: x0 + i * (w + gap), y, w, h }));
  }

  function renderResultButtons() {
    for (const b of resultButtons()) {
      g.fillStyle = 'rgba(10,30,36,0.9)';
      g.fillRect(b.x, b.y, b.w, b.h);
      g.strokeStyle = rgba(COLORS.player, S.screenT > 0.8 ? 0.8 : 0.3);
      g.lineWidth = 1.5;
      g.strokeRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1);
      text(b.label, b.x + b.w / 2, b.y + b.h / 2, 16, [230, 250, 255], 'center', S.screenT > 0.8 ? 1 : 0.4, 'bold');
    }
  }

  function renderWin() {
    if (S.isTouch && !S.daily) panel(420, VIEW_H / 2 + 20); else panel(S.isTouch ? 350 : 280);
    const st = S.stats;
    text(tr('탈출 성공!', 'Escaped!'), VIEW_W / 2, VIEW_H / 2 - 95, 40, COLORS.exit, 'center', 1, 'bold');
    if (S.daily && !(S.daily.friend && S.daily.friend.noise != null)) text(`${tr('오늘의 의뢰', 'Daily Heist')} #${dailyNumber(S.daily.key)}${S.daily.trial ? tr(' · 체험 (기록되지 않음)', ' · trial (not recorded)') : S.daily.live ? '' : tr(' · 연습 (기록되지 않음)', ' · practice (not recorded)')} · ${dailyLabel(S.daily)}`, VIEW_W / 2, VIEW_H / 2 - 130, 14, COLORS.treasure, 'center', 0.9);
    if (S.challenge) text(tr(`세 번의 박수 — 남은 박수 ${S.challenge.left} / ${TUNING.challengeClaps}`, `Three Claps — ${S.challenge.left} / ${TUNING.challengeClaps} claps left`), VIEW_W / 2, VIEW_H / 2 - 130, 14, COLORS.treasure, 'center', 0.9);
    let stars = '';
    for (let i = 0; i < 3; i++) stars += i < st.stars ? '★' : '☆';
    text(stars, VIEW_W / 2, VIEW_H / 2 - 45, 36, COLORS.treasure);
    const hi = [st.newBest ? tr('최저 소음 기록!', 'Quietest yet!') : '', ghostNote(st).replace(/^ · /, '')].filter(Boolean).join('  ·  ');
    if (hi) text(hi, VIEW_W / 2, VIEW_H / 2 - 17, 13, COLORS.treasure, 'center', 0.95, 'bold', 560);
    const rows = [
      [tr('★ 탈출', '★ Escape'), true],
      [tr(`★ 발각 없음 (발각 ${st.spotted}회)`, `★ Never spotted (spotted ${st.spotted}×)`), st.spotted === 0],
      [tr(`★ 소음 ${Math.round(st.noise)} / 목표 ${S.noisePar}`, `★ Noise ${Math.round(st.noise)} / target ${S.noisePar}`), st.noise <= S.noisePar],
    ];
    rows.forEach(([s, ok], i) => text(s, VIEW_W / 2 - 110 + i * 0, VIEW_H / 2 + 2 + i * 24, 15, ok ? COLORS.exit : [150, 150, 150], 'left', ok ? 1 : 0.7));
    const fr = S.daily && S.daily.friend;
    if (fr && fr.noise != null) text(tr(`친구 ${'★'.repeat(fr.stars || 0)} 소음 ${fr.noise}  ·  나 ${'★'.repeat(st.stars)} 소음 ${Math.round(st.noise)}`, `Friend ${'★'.repeat(fr.stars || 0)} noise ${fr.noise}  ·  You ${'★'.repeat(st.stars)} noise ${Math.round(st.noise)}`), VIEW_W / 2, VIEW_H / 2 - 130, 14, [255, 190, 130], 'center', 0.95);
    if (st.masked) text(tr(`종소리에 묻힌 소음 ${Math.round(st.masked)} (집계 제외)`, `Noise masked by the bell ${Math.round(st.masked)} (not counted)`), VIEW_W / 2, VIEW_H / 2 + 68, 12, COLORS.bell, 'center', 0.7);
    text(tr(`시간 ${st.time.toFixed(1)}초 · 박수 ${st.claps}회 · 돌 ${st.stonesThrown}개 · 재시작 ${st.retries || 0}회`, `Time ${st.time.toFixed(1)}s · claps ${st.claps} · stones ${st.stonesThrown} · retries ${st.retries || 0}`), VIEW_W / 2, VIEW_H / 2 + (st.masked ? 90 : 85), 14, [200, 200, 200], 'center', 0.8);
    const last = S.levelIndex + 1 >= window.LEVELS.length;
    if (S.msgT > 0) text(S.msg, VIEW_W / 2, VIEW_H / 2 + (S.isTouch ? (S.daily ? 164 : 220) : 142), 13, [255, 255, 255], 'center', Math.min(1, S.msgT));
    if (!S.isTouch && S.daily) text(S.daily.trial ? trialNextLabel(true) + tr('    R: 다시    V: 소리 지도    C: 결과 복사', '    R: replay    V: sound map    C: copy result') : tr('Enter: 타이틀    R: 다시    V: 소리 지도    C: 결과 복사', 'Enter: title    R: replay    V: sound map    C: copy result'), VIEW_W / 2, VIEW_H / 2 + 118, 15, COLORS.player, 'center', inputReady() ? 0.85 : 0.3);
    else if (!S.isTouch) text(last ? tr('Enter: 엔딩    R: 다시    V: 소리 지도    C: 결과 복사', 'Enter: ending    R: replay    V: sound map    C: copy result') : tr('Enter: 다음 레벨    R: 다시    V: 소리 지도    C: 결과 복사    Esc: 타이틀', 'Enter: next level    R: replay    V: sound map    C: copy    Esc: title'), VIEW_W / 2, VIEW_H / 2 + 118, 15, COLORS.player, 'center', inputReady() ? 0.85 : 0.3);
  }

  function menuItems() {
    const inGame = S.screen === 'paused';
    const items = [];
    if (inGame) items.push({ label: tr('계속하기', 'Resume'), act: () => setScreen('play') });
    if (inGame) items.push({ label: tr('다시 시작', 'Restart level'), act: () => startLevel(S.levelIndex, true) });
    items.push({ label: `${tr('볼륨', 'Volume')}  ${Math.round(SETTINGS.volume * 100)}%`, adj: (d) => { SETTINGS.volume = clamp(Math.round((SETTINGS.volume + d * 0.1) * 10) / 10, 0, 1); Sfx.setVolume(SETTINGS.volume); } });
    items.push({ label: `${tr('배경음', 'Ambience')}  ${Math.round(SETTINGS.amb * 100)}%`, adj: (d) => { SETTINGS.amb = clamp(Math.round((SETTINGS.amb + d * 0.1) * 10) / 10, 0, 1); Sfx.setAmbVolume(SETTINGS.amb); } });
    items.push({ label: tr('소리 테스트 (왼쪽 → 오른쪽)', 'Sound test (left → right)'), act: () => Sfx.stereoTest() });
    items.push({ label: `${tr('소리 자막', 'Sound captions')}  ${onOff(SETTINGS.captions)}`, adj: () => { SETTINGS.captions = !SETTINGS.captions; } });
    items.push({ label: `${tr('최고 기록 유령', 'Best-run ghost')}  ${onOff(SETTINGS.bestGhost)}`, adj: () => { SETTINGS.bestGhost = !SETTINGS.bestGhost; } });
    items.push({ label: `${tr('고대비', 'High contrast')}  ${onOff(SETTINGS.contrast)}`, adj: () => { SETTINGS.contrast = !SETTINGS.contrast; } });
    items.push({ label: `${tr('화면 흔들림', 'Screen shake')}  ${onOff(SETTINGS.shake)}`, adj: () => { SETTINGS.shake = !SETTINGS.shake; } });
    items.push({ label: `${tr('게임 속도', 'Game speed')}  ${SETTINGS.speed === 1 ? tr('보통', 'Normal') : tr('느리게 (0.75배)', 'Slow (0.75×)')}`, adj: () => { SETTINGS.speed = SETTINGS.speed === 1 ? 0.75 : 1; } });
    if (allCleared() && !inGame) items.push({ label: `${tr('하드 모드', 'Hard mode')}  ${onOff(SETTINGS.hard)}`, adj: () => { SETTINGS.hard = !SETTINGS.hard; applyDifficulty(); } });
    items.push({ label: `언어 / Language  ${SETTINGS.lang === 'en' ? 'English' : '한국어'}`, adj: () => { SETTINGS.lang = SETTINGS.lang === 'en' ? 'ko' : 'en'; document.documentElement.lang = SETTINGS.lang; } });
    items.push({ label: inGame ? tr('타이틀로', 'Quit to title') : tr('돌아가기', 'Back'), act: () => setScreen('title') });
    return items;
  }

  function allCleared() { const n = window.LEVELS.length; return S.progress.unlocked >= n && (S.progress.stars[lvKey(n - 1, false)] > 0 || S.progress.stars[lvKey(n - 1, true)] > 0); }

  function menuRect(i, n) {
    const h = n > 10 ? 30 : 34, top = VIEW_H / 2 - (n * h) / 2 + 20;
    return { x: VIEW_W / 2 - 170, y: top + i * h - h / 2, w: 340, h };
  }

  function menuInput(code) {
    const items = menuItems();
    const it = items[S.menuIndex];
    if (code === 'ArrowUp' || code === 'KeyW') S.menuIndex = (S.menuIndex + items.length - 1) % items.length;
    else if (code === 'ArrowDown' || code === 'KeyS') S.menuIndex = (S.menuIndex + 1) % items.length;
    else if ((code === 'ArrowLeft' || code === 'KeyA') && it.adj) { it.adj(-1); saveSettings(); }
    else if ((code === 'ArrowRight' || code === 'KeyD') && it.adj) { it.adj(1); saveSettings(); }
    else if (code === 'Enter' || code === 'Space') { if (it.act) it.act(); else if (it.adj) { it.adj(1); saveSettings(); } }
    else if (code === 'Escape' || code === 'KeyP') setScreen(S.screen === 'paused' ? 'play' : 'title');
    else if (code === 'KeyR' && S.screen === 'paused') startLevel(S.levelIndex, true);
    else if (code === 'KeyQ' && S.screen === 'paused') setScreen('title');
  }

  function menuClick(m) {
    const items = menuItems();
    items.forEach((it, i) => {
      const r = menuRect(i, items.length);
      if (m.x >= r.x && m.x <= r.x + r.w && m.y >= r.y && m.y <= r.y + r.h) {
        S.menuIndex = i;
        if (it.act) it.act();
        else if (it.adj) { it.adj(m.x < r.x + r.w / 2 ? -1 : 1); saveSettings(); }
      }
    });
  }

  function renderPaused() {
    const items = menuItems();
    panel(Math.min(VIEW_H - HUD_H, items.length * 34 + 120));
    text(S.screen === 'paused' ? tr('일시정지', 'Paused') : tr('설정', 'Settings'), VIEW_W / 2, VIEW_H / 2 - (items.length * 34) / 2 - 30, 30, [255, 255, 255], 'center', 1, 'bold');
    items.forEach((it, i) => {
      const r = menuRect(i, items.length);
      const sel = i === S.menuIndex;
      if (sel) {
        g.fillStyle = rgba(COLORS.player, 0.12);
        g.fillRect(r.x, r.y, r.w, r.h);
      }
      text((sel ? '▸ ' : '') + it.label + (it.adj && sel ? '   ◂ ▸' : ''), VIEW_W / 2, r.y + r.h / 2, 16, sel ? [255, 255, 255] : [180, 190, 200], 'center', 1, sel ? 'bold' : '');
    });
    text(S.isTouch ? tr('항목을 탭 · 값은 왼쪽/오른쪽 절반을 탭해 변경', 'Tap an item · tap its left/right half to change values') : tr('↑↓ 선택 · ←→ 변경 · Enter 확인 · Esc 닫기', '↑↓ select · ←→ change · Enter confirm · Esc close'), VIEW_W / 2, VIEW_H / 2 + (items.length * 34) / 2 + 45, 13, [150, 160, 170], 'center', 0.7);
  }

  const ENDING_EN = [
    'The vault door closed, and the last echo faded at the end of the hall.',
    'The guards never saw your face.',
    'All they saw were a few cyan lines brushing across the walls.',
    'Where there is no light, you find the way by making a sound — and listening for what comes back.',
    'The dark was never your enemy. The dark was your map.',
  ];
  // 소리 지도: 이번 판의 동선과 낸 소리를 한 장에. 소음 목표를 어디서 넘겼는지 보인다
  function renderSoundMap() {
    g.fillStyle = 'rgb(2,6,9)';
    g.fillRect(0, HUD_H, VIEW_W, VIEW_H - HUD_H);
    const top = HUD_H + 40, bottom = VIEW_H - 62;
    const sc = Math.min((VIEW_W - 40) / (S.W * TILE), (bottom - top) / (S.H * TILE));
    const ox = (VIEW_W - S.W * TILE * sc) / 2, oy = top + (bottom - top - S.H * TILE * sc) / 2;
    const X = (x) => ox + x * sc, Y = (y) => oy + y * sc;
    const T = TILE * sc;
    for (let ty = 0; ty < S.H; ty++) for (let tx = 0; tx < S.W; tx++) {
      const v = S.grid[ty * S.W + tx];
      if (v === 1) { g.fillStyle = 'rgba(80,240,255,0.10)'; g.fillRect(X(tx * TILE), Y(ty * TILE), T + 0.5, T + 0.5); }
      else if (v === 2) { g.fillStyle = rgba(COLORS.gravel, 0.18); g.fillRect(X(tx * TILE), Y(ty * TILE), T, T); }
      else if (v === 3) { g.fillStyle = rgba(COLORS.curtain, 0.22); g.fillRect(X(tx * TILE), Y(ty * TILE), T, T); }
    }
    g.save();
    g.beginPath(); g.rect(0, top - 6, VIEW_W, bottom - top + 12); g.clip();
    const log = S.soundLog || [];
    const spots = S.spotLog || [];
    // 소리 원: 묻힌 소리(종) → 들리지 않은 소리 → 들킨 소리 순으로 위에 쌓는다
    const pass = (filter, col, a) => {
      for (const e of log) {
        if (!filter(e)) continue;
        // 발걸음(작은 소리)은 점과 아주 옅은 원으로, 박수·돌 같은 큰 소리만 또렷한 원으로
        const small = e.r < 100;
        g.strokeStyle = rgba(col, small ? a * 0.4 : a);
        g.lineWidth = small ? 1 : 1.5;
        g.beginPath(); g.arc(X(e.x), Y(e.y), Math.max(1.5, e.r * sc), 0, Math.PI * 2); g.stroke();
        if (small) { g.fillStyle = rgba(col, Math.min(1, a * 3)); g.fillRect(X(e.x) - 1.5, Y(e.y) - 1.5, 3, 3); }
      }
    };
    pass((e) => e.m, COLORS.bell, 0.25);
    pass((e) => !e.m && !e.h, COLORS.player, 0.18);
    pass((e) => !e.m && e.h, COLORS.guard, 0.6);
    // 동선
    const P = S.runPath || [];
    if (P.length > 1) {
      g.strokeStyle = rgba(COLORS.player, 0.85);
      g.lineWidth = 2;
      g.beginPath();
      P.forEach(([x, y], i) => { if (i && Math.hypot(x - P[i - 1][0], y - P[i - 1][1]) > 120) g.moveTo(X(x), Y(y)); else if (i) g.lineTo(X(x), Y(y)); else g.moveTo(X(x), Y(y)); });
      g.stroke();
    }
    for (const t of S.treasures) { g.fillStyle = rgba(COLORS.treasure, 0.9); g.fillRect(X(t.x) - 3, Y(t.y) - 3, 6, 6); }
    for (const e of S.exits) { g.strokeStyle = rgba(e.sealed ? COLORS.guard : COLORS.exit, 0.9); g.lineWidth = 1.5; g.strokeRect(X(e.x) - 5, Y(e.y) - 5, 10, 10); }
    for (const e of log) if (e.h && !e.m) text('?', X(e.x), Y(e.y) - 2, 12, COLORS.guard, 'center', 0.95, 'bold');
    for (const e of spots) { const a = e.rew ? 0.45 : 1; g.fillStyle = rgba(COLORS.guard, 0.25 * a); g.beginPath(); g.arc(X(e.x), Y(e.y), 9, 0, Math.PI * 2); g.fill(); text('!', X(e.x), Y(e.y), 15, COLORS.guard, 'center', a, 'bold'); }
    g.restore();
    const heard = log.filter((e) => e.h && !e.m).length;
    const loud = log.filter((e) => e.r >= 150 && !e.m).length;
    text(tr(`소리 지도 — ${lvName(S.level)}`, `Sound map — ${lvName(S.level)}`), VIEW_W / 2, HUD_H + 18, 18, [230, 250, 255], 'center', 1, 'bold');
    // 종류별 소음 내역: 무엇을 줄이면 ★을 받는지
    const sum = S.stats.by || {};
    const NAMES = { step: ['걸음', 'steps'], gravel: ['자갈', 'gravel'], clap: ['박수', 'claps'] };
    const parts = Object.keys(sum).filter((k) => sum[k] >= 1).sort((a, b) => sum[b] - sum[a]).map((k) => `${tr(...(NAMES[k] || ['기타', 'other']))} ${Math.round(sum[k])}`);
    const over = Math.round(S.stats.noise - S.noisePar);
    const tail = over > 0 ? tr(` → 목표 초과 +${over} (박수 ${Math.ceil(over / TUNING.clapR)}번 분량)`, ` → over by ${over} (≈ ${Math.ceil(over / TUNING.clapR)} clap${Math.ceil(over / TUNING.clapR) > 1 ? 's' : ''})`) : tr(' → 목표 안', ' → within target');
    text(tr(`소음 ${Math.round(S.stats.noise)} / 목표 ${S.noisePar}`, `Noise ${Math.round(S.stats.noise)} / target ${S.noisePar}`) + (parts.length ? ' = ' + parts.join(' · ') : '') + tail, VIEW_W / 2, VIEW_H - 46, 14, over <= 0 ? COLORS.exit : COLORS.guard, 'center', 0.95, '', VIEW_W - 20);
    text(tr(`큰 소리 ${loud}번 · 경비원이 들은 소리 ${heard}번 · 들킨 곳 ${spots.length}번${spots.some((e) => e.rew) ? ` (흐린 !: 재시도로 되감긴 구간)` : ''}`, `Loud sounds ${loud} · heard by guards ${heard} · spotted ${spots.length}${spots.some((e) => e.rew) ? ' (faint !: rewound by a retry)' : ''}`), VIEW_W / 2, VIEW_H - 28, 13, [210, 220, 230], 'center', 0.85);
    text(tr(`청록: 들리지 않은 소리 · 붉은 ?: 경비원이 들은 소리 · !: 들킨 곳 · 미색: 종소리에 묻힘    ${S.isTouch ? '탭하여 닫기' : '아무 키나 눌러 닫기'}`, `Cyan: unheard · red ?: heard by a guard · !: spotted · cream: masked by the bell    ${S.isTouch ? 'tap to close' : 'press any key to close'}`), VIEW_W / 2, VIEW_H - 11, 12, [190, 200, 210], 'center', 0.85, '', VIEW_W - 20);
  }

  function ghostNote(st) {
    if (st.ghostDiff == null) return '';
    const d = Math.abs(st.ghostDiff).toFixed(1);
    if (d === '0.0') return S.daily ? tr(' · 친구와 같은 시간', ' · same time as your friend') : SETTINGS.bestGhost ? tr(' · 가장 조용했던 판과 같은 시간', ' · same time as your quietest run') : '';
    if (S.daily) return st.ghostDiff < 0 ? tr(` · 친구보다 ${d}초 빠름`, ` · ${d}s faster than your friend`) : tr(` · 친구보다 ${d}초 느림`, ` · ${d}s slower than your friend`);

    if (!SETTINGS.bestGhost) return '';
    return st.ghostDiff < 0 ? tr(` · 가장 조용했던 판보다 ${d}초 빠름`, ` · ${d}s faster than your quietest run`) : tr(` · 가장 조용했던 판보다 ${d}초 느림`, ` · ${d}s slower than your quietest run`);
  }
  function onOff(v) { return v ? tr('켬', 'On') : tr('끔', 'Off'); }
  const ENDING = [
    '금고 문이 닫히고, 마지막 메아리가 복도 끝에서 사라졌다.',
    '경비원들은 끝내 당신의 얼굴을 보지 못했다.',
    '그들이 본 것은 벽 위를 스쳐 간 청록빛 선 몇 줄뿐.',
    '빛이 없는 곳에서 길을 아는 법 — 소리를 내고, 돌아오는 것을 듣는 것.',
    '어둠은 당신의 적이 아니었다. 어둠은 당신의 지도였다.',
  ];

  // 엔딩: 마지막 메아리가 지금까지 턴 금고들의 지도를 차례로 그린다
  function renderMapMontage(t) {
    const L = window.LEVELS;
    const cw = 104, ch = 66, gap = 10;
    const x0 = VIEW_W / 2 - (L.length * cw + (L.length - 1) * gap) / 2;
    L.forEach((lv, i) => {
      const lt = t - 0.6 - i * 0.35;
      if (lt <= 0) return;
      const H = lv.map.length, W = Math.max(...lv.map.map((r) => r.length));
      const sc = Math.min(cw / W, ch / H);
      const ox = x0 + i * (cw + gap) + (cw - W * sc) / 2, oy = 90 + (ch - H * sc) / 2;
      const isW = (x, y) => y < 0 || y >= H || x < 0 || x >= W || (lv.map[y][x] || '#') === '#';
      const cx = W / 2, cy = H / 2, R2 = lt * 30; // 퍼져 나가는 메아리 반경(타일 단위)
      g.strokeStyle = rgba(COLORS.player, 0.75);
      g.lineWidth = 1;
      g.beginPath();
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (!isW(x, y) || Math.hypot(x - cx, y - cy) > R2) continue;
        if (!isW(x, y - 1)) { g.moveTo(ox + x * sc, oy + y * sc); g.lineTo(ox + (x + 1) * sc, oy + y * sc); }
        if (!isW(x, y + 1)) { g.moveTo(ox + x * sc, oy + (y + 1) * sc); g.lineTo(ox + (x + 1) * sc, oy + (y + 1) * sc); }
        if (!isW(x - 1, y)) { g.moveTo(ox + x * sc, oy + y * sc); g.lineTo(ox + x * sc, oy + (y + 1) * sc); }
        if (!isW(x + 1, y)) { g.moveTo(ox + (x + 1) * sc, oy + y * sc); g.lineTo(ox + (x + 1) * sc, oy + (y + 1) * sc); }
      }
      g.stroke();
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if ((lv.map[y][x] || '') !== '$' || Math.hypot(x - cx, y - cy) > R2) continue;
        g.fillStyle = rgba(COLORS.treasure, 0.9);
        g.fillRect(ox + x * sc, oy + y * sc, Math.max(2, sc), Math.max(2, sc));
      }
      text(lvName(lv), ox + (W * sc) / 2, 90 + ch + 14, 11, [170, 180, 190], 'center', clamp(lt, 0, 0.8));
    });
  }

  function renderEnd() {
    const t = S.screenT;
    const n = window.LEVELS.length;
    let total = 0, time = 0, clean = 0;
    for (let i = 0; i < n; i++) {
      total += S.progress.stars[lvKey(i)] || 0;
      const b = S.progress.best[lvKey(i)];
      if (b) { time += b.bestTime ?? b.time; if (b.clean) clean++; }
    }
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(0, 0, VIEW_W, VIEW_H);
    text(tr('모든 금고를 털었다', 'Every vault, emptied'), VIEW_W / 2, 50, 36, COLORS.treasure, 'center', clamp(t / 1, 0, 1), 'bold');
    renderMapMontage(t);
    const t2 = t - 3;
    (SETTINGS.lang === 'en' ? ENDING_EN : ENDING).forEach((line, i) => text(line, VIEW_W / 2, 230 + i * 30, 16, [225, 230, 235], 'center', clamp((t2 - i * 1.2) / 1, 0, 1)));
    const st = clamp((t2 - ENDING.length * 1.2) / 1, 0, 1);
    if (S.lastChallenge != null) text(tr(`도전 「세 번의 박수」 완주 — 박수 ${S.lastChallenge}회 · ${challengeTier(S.lastChallenge)}등급${S.lastChallenge > 9 ? ` (다음 등급: ${S.lastChallenge > 14 ? '14회 이하 은' : '9회 이하 금'})` : ' — 최고 등급!'}`, `Challenge "Three Claps" complete — ${S.lastChallenge} claps · ${challengeTier(S.lastChallenge)}${S.lastChallenge > 9 ? ` (next: ${S.lastChallenge > 14 ? 'Silver at ≤14' : 'Gold at ≤9'})` : ' — top tier!'}`), VIEW_W / 2, 458, 15, COLORS.treasure, 'center', st, 'bold');
    text(tr(`별 ${total} / ${n * 3}   ·   발각 없이 턴 금고 ${clean} / ${n}   ·   최단 기록 합계 ${time.toFixed(1)}초`, `Stars ${total} / ${n * 3}   ·   unseen heists ${clean} / ${n}   ·   best times total ${time.toFixed(1)}s`), VIEW_W / 2, 400, 16, COLORS.treasure, 'center', st);
    text(total >= n * 3 ? tr('완벽한 도둑. 하드 모드에 도전해 보세요 (설정).', 'A perfect thief. Try hard mode (settings).') : tr('하드 모드가 열렸습니다 (설정). 별이 부족한 레벨은 더 조용히 다시 도전해 보세요.', 'Hard mode unlocked (settings). Replay levels more quietly for missing stars.'), VIEW_W / 2, 430, 14, [190, 200, 210], 'center', st);
    text(tr('메아리 도둑 · 기획과 개발 Claude · 평론 Claude 평론가 에이전트 · 사운드 WebAudio 실시간 합성', 'Echo Thief · design & code by Claude · critique by a Claude critic agent · sound synthesized live with WebAudio'), VIEW_W / 2, 490, 12, [150, 160, 170], 'center', st * 0.8);
    text(S.isTouch ? tr('탭: 타이틀로', 'Tap: title') : tr('Enter: 타이틀로', 'Enter: title'), VIEW_W / 2, 540, 15, COLORS.player, 'center', st * 0.9);
  }

  function levelButtonRect(i, n) {
    const w = 104, h = 58, gap = 8;
    const total = n * w + (n - 1) * gap;
    return { x: VIEW_W / 2 - total / 2 + i * (w + gap), y: 395, w, h };
  }

  function renderTitleRings() {
    for (const p of title.pulses) {
      g.strokeStyle = rgba(p.c, 0.5 * (1 - p.r / p.max));
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      g.stroke();
    }
  }

  function renderTitle() {
    renderTitleRings();
    text(tr('메아리 도둑', 'ECHO THIEF'), VIEW_W / 2, 165, 72, [255, 255, 255], 'center', 1, 'bold');
    text(tr('E C H O   T H I E F', '메 아 리   도 둑'), VIEW_W / 2, 225, 18, COLORS.player, 'center', 0.8);
    text(tr('보려면 소리를 내야 한다. 소리를 내면 들킨다.', 'To see, make a sound. Make a sound, and be heard.'), VIEW_W / 2, 285, 18, [200, 210, 220], 'center', 0.85);
    text(S.isTouch ? tr('왼쪽 드래그 이동(살짝=살금살금) · 박수 버튼 · 돌 버튼 후 탭 · 헤드폰 권장', 'Drag left to move (gently = sneak) · clap button · stone button then tap · headphones recommended') : tr('이동 WASD · 살금살금 Shift · 박수 Space · 돌 던지기 클릭 · 헤드폰 권장', 'Move WASD · sneak Shift · clap Space · throw stone click · headphones recommended'), VIEW_W / 2, 325, 14, [170, 180, 190], 'center', 0.75);
    const n = window.LEVELS.length;
    for (let i = 0; i < n; i++) {
      const b = levelButtonRect(i, n);
      const open = i < S.progress.unlocked;
      const hover = S.mouse.x >= b.x && S.mouse.x <= b.x + b.w && S.mouse.y >= b.y && S.mouse.y <= b.y + b.h;
      g.strokeStyle = open ? rgba(COLORS.player, hover ? 1 : 0.6) : 'rgba(120,120,120,0.35)';
      g.lineWidth = hover && open ? 2.5 : 1.5;
      g.strokeRect(b.x, b.y, b.w, b.h);
      if (i === 0 && S.progress.unlocked === 1 && !S.progress.stars[lvKey(0)]) {
        // 처음 온 사람에게 1레벨을 맥박처럼 강조
        const k = 0.5 + 0.5 * Math.sin(performance.now() / 260);
        g.strokeStyle = rgba(COLORS.player, 0.25 + 0.5 * k);
        g.lineWidth = 2;
        g.strokeRect(b.x - 3 - 3 * k, b.y - 3 - 3 * k, b.w + 6 + 6 * k, b.h + 6 + 6 * k);
      }
      text(open ? `${i + 1}` : tr('잠김', 'Locked'), b.x + b.w / 2, b.y + 18, open ? 18 : 13, open ? [255, 255, 255] : [120, 120, 120], 'center', 1, 'bold');
      if (open) text(lvName(window.LEVELS[i]), b.x + b.w / 2, b.y + 36, 11, [180, 190, 200], 'center', 0.8, '', b.w - 6);
      const st = S.progress.stars[lvKey(i)] || 0;
      if (open) text('★'.repeat(st) + '☆'.repeat(3 - st), b.x + b.w / 2, b.y + 50, 11, SETTINGS.hard ? COLORS.guard : COLORS.treasure, 'center', 0.85);
      const best = S.progress.best[lvKey(i)];
      if (open && best) text(`${(best.bestTime ?? best.time).toFixed(1)}s`, b.x + b.w / 2, b.y + b.h + 12, 10, [150, 160, 170], 'center', 0.7);
    }
    const blink = 0.5 + 0.5 * Math.sin(performance.now() / 300);
    text(S.isTouch ? tr('탭으로 레벨 선택 · 가로 화면 권장', 'Tap a level · landscape recommended') : tr('Enter로 시작 · 숫자키/클릭으로 레벨 선택 · O 설정', 'Enter to start · number keys/click to pick a level · O settings'), VIEW_W / 2, 500, 15, COLORS.player, 'center', 0.4 + blink * 0.5);
    {
      const cb = challengeButtonRect();
      const ok = allCleared();
      g.strokeStyle = ok ? rgba(COLORS.treasure, 0.7) : 'rgba(120,120,120,0.35)';
      g.lineWidth = 1.5;
      g.strokeRect(cb.x, cb.y, cb.w, cb.h);
      const best = S.progress.challengeBest;
      text(ok ? `${tr('도전: 세 번의 박수', 'Challenge: Three Claps')}${best != null ? ` · ${challengeTier(best)} (${best}${tr('회', '')})` : tr(' · 동21 은14 금9', ' · Bronze 21 · Silver 14 · Gold 9')}${S.isTouch ? '' : ' (C)'}` : tr('도전: 세 번의 박수 · 엔딩 후 열림', 'Challenge: Three Claps · unlocks after ending'), cb.x + cb.w / 2, cb.y + cb.h / 2, 13, ok ? COLORS.treasure : [130, 130, 130], 'center', 0.9, '', cb.w - 12);
    }
    {
      const db = dailyButtonRect();
      const ok = allCleared();
      const d = dailyFor(localDateKey());
      const rec0 = (S.progress.daily || {})[d.key];
      const rec = rec0 && (!rec0.lv || rec0.lv === window.LEVELS[d.level].id) ? rec0 : null;
      const streak = dailyStreak();
      g.strokeStyle = ok ? rgba(COLORS.exit, 0.7) : rgba(COLORS.player, 0.4);
      g.lineWidth = 1.5;
      g.strokeRect(db.x, db.y, db.w, db.h);
      const md = `${+d.key.slice(4, 6)}/${+d.key.slice(6)}`;
      const label = ok
        ? `${tr('오늘의 의뢰', 'Daily Heist')} #${dailyNumber(d.key)} · ${lvName(window.LEVELS[d.level])}${rec ? ' ' + '★'.repeat(rec.stars) : ''}${S.isTouch ? '' : ' (D)'}`
        : tr(`오늘의 의뢰 체험 · 기록 없음${S.isTouch ? '' : ' (D)'}`, `Daily Heist trial · not recorded${S.isTouch ? '' : ' (D)'}`);
      text(label, db.x + db.w / 2, db.y + db.h / 2, 13, ok ? COLORS.exit : COLORS.player, 'center', 0.9, '', db.w - 12);
      if (ok) text(dailyLabel(d) + (streak > 0 ? tr(` · 연속 ${streak}일`, ` · ${streak}-day streak`) : ''), db.x + db.w / 2, db.y + db.h + 12, 11, COLORS.exit, 'center', 0.75, '', db.w);
    }
    if (SETTINGS.hard) text(tr('하드 모드', 'HARD MODE'), VIEW_W / 2, 580, 13, COLORS.guard, 'center', 0.8, 'bold');
    if (S.msgT > 0) text(S.msg, VIEW_W / 2, 470, 14, [255, 255, 255], 'center', Math.min(1, S.msgT));
    if (!S.isTouch) {
      const b = settingsButtonRect();
      g.strokeStyle = 'rgba(180,190,200,0.4)';
      g.strokeRect(b.x, b.y, b.w, b.h);
      text(tr('설정', 'Settings'), b.x + b.w / 2, b.y + b.h / 2, 13, [190, 200, 210], 'center', 0.8);
    }
  }

  // ---------- 메인 루프 ----------
  let last = performance.now();
  const isPortrait = () => S.isTouch && window.innerHeight > window.innerWidth * 1.1;
  function frame(now) {
    const dt = clamp((now - last) / 1000, 0, 0.05) * SETTINGS.speed; // 첫 프레임의 시각이 시작 시각보다 이를 수 있다
    last = now;
    // 세로 화면에서는 게임을 멈춘다
    if (isPortrait()) { if (S.screen === 'play') setScreen('paused'); S.touchMove = null; S.joyId = null; }
    else update(dt);
    render();
    requestAnimationFrame(frame);
  }

  const qs = new URLSearchParams(location.search);
  const hs = new URLSearchParams(location.hash.slice(1));
  const gq = hs.get('g') || qs.get('g'); // 해시(#g=)가 기본, 예전 쿼리(&g=)도 읽는다
  if (qs.has('daily') && gq) {
    const pts = unpackPath(gq);
    const step = clamp(parseInt(hs.get('r'), 10) || 1, 1, 10);
    if (pts && pts.length > 1) {
      const tPath = ((pts.length - 1) * step) / 10, tUrl = parseFloat(hs.get('t'));
      S.friendGhost = { key: qs.get('daily'), pts, step, t: Math.abs(tUrl - tPath) <= 2 ? tUrl : tPath }; // 조작된 t는 경로 길이로 대체
      if (hs.has('n')) { S.friendGhost.noise = parseInt(hs.get('n'), 10) || 0; S.friendGhost.stars = clamp(parseInt(hs.get('s'), 10) || 0, 0, 3); }
    }
  }
  if (qs.has('daily')) startDaily(/^\d{8}$/.test(qs.get('daily')) ? qs.get('daily') : localDateKey(), !allCleared()); // 엔딩 전이면 링크도 체험으로
  else if (qs.has('level')) {
    const want = clamp(parseInt(qs.get('level'), 10) - 1 || 0, 0, window.LEVELS.length - 1);
    const n = Math.min(want, trialResume() - 1); // 공유 링크로 잠긴 레벨을 건너뛰지 않는다
    startLevel(n, qs.has('play'));
    if (n < want) flash(tr(`${want + 1}레벨은 아직 잠겨 있어요 — ${n + 1}레벨부터`, `Level ${want + 1} is still locked — starting at level ${n + 1}`), 6);
  }

  window.GAME = { S, TUNING, packPath, unpackPath, startDaily, dailyFor, dailyNumber, startLevel, retry, clap, throwStone, keys, update, render, findPath, castRay, setScreen };

  requestAnimationFrame(frame);
})();
