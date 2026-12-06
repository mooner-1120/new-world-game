// 메아리 도둑 (Echo Thief) — 메인 게임
(() => {
  'use strict';

  const TILE = 32;
  const VIEW_W = 960;
  const VIEW_H = 600;
  const PLAYER_R = 8;
  const GUARD_R = 9;

  const COLORS = {
    player: [80, 240, 255],
    guard: [255, 70, 70],
    treasure: [255, 205, 80],
    exit: [90, 255, 140],
    stone: [200, 200, 255],
  };

  const TUNING = {
    walkSpeed: 90,
    sneakSpeed: 42,
    walkStepEvery: 0.42,
    sneakStepEvery: 0.6,
    walkStepR: 80,
    sneakStepR: 26,
    clapR: 300,
    clapCooldown: 1.0,
    stoneR: 210,
    stoneRange: 260,
    pulseSpeed: 340,
    guardSpeed: 55,
    guardChaseSpeed: 105,
    guardStepEvery: 0.55,
    guardStepR: 70,
    visionRange: 120,
    visionHalfAngle: 0.62,
    catchDist: 16,
    occludedHearing: 0.5,
    treasureHumEvery: 2.6,
    treasureHumR: 60,
    exitHumEvery: 2.2,
    exitHumR: 55,
  };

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

  // ---------- 상태 ----------
  const S = {
    screen: 'title', // title | intro | play | caught | win | paused | end
    levelIndex: 0,
    level: null,
    grid: null,
    W: 0,
    H: 0,
    player: null,
    guards: [],
    treasures: [],
    pickups: [],
    exit: null,
    pulses: [],
    stones: [],
    known: null, // 기억된 벽 타일 (Float32: 마지막으로 본 강도)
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
  };

  function loadProgress() {
    try {
      const p = JSON.parse(localStorage.getItem('echoThief.progress') || '{}');
      return { unlocked: p.unlocked || 1, stars: p.stars || {} };
    } catch (e) {
      return { unlocked: 1, stars: {} };
    }
  }
  function saveProgress() {
    try { localStorage.setItem('echoThief.progress', JSON.stringify(S.progress)); } catch (e) { /* 무시 */ }
  }

  // ---------- 레벨 로딩 ----------
  function loadLevel(i) {
    const L = window.LEVELS[i];
    S.levelIndex = i;
    S.level = L;
    const H = L.map.length;
    const W = Math.max(...L.map.map((r) => r.length));
    S.W = W;
    S.H = H;
    S.grid = new Uint8Array(W * H);
    S.known = new Float32Array(W * H);
    S.guards = [];
    S.treasures = [];
    S.pickups = [];
    S.pulses = [];
    S.stones = [];
    S.exit = null;
    const waypoints = {};
    for (let y = 0; y < H; y++) {
      const row = L.map[y];
      for (let x = 0; x < W; x++) {
        const ch = x < row.length ? row[x] : '#';
        const cx = x * TILE + TILE / 2;
        const cy = y * TILE + TILE / 2;
        S.grid[y * W + x] = ch === '#' ? 1 : 0;
        if (ch === 'P') S.player = makePlayer(cx, cy, L.stones || 0);
        else if (ch === '$') S.treasures.push({ x: cx, y: cy, taken: false, humT: Math.random() * 2, seenT: -99 });
        else if (ch === 'E') S.exit = { x: cx, y: cy, humT: 0.5, seenT: -99 };
        else if (ch === '*') S.pickups.push({ x: cx, y: cy, taken: false, seenT: -99 });
        else if (ch >= 'a' && ch <= 'z') waypoints[ch] = { tx: x, ty: y };
      }
    }
    for (const path of L.guards) {
      const pts = [...path].map((c) => waypoints[c]).filter(Boolean);
      if (!pts.length) continue;
      S.guards.push(makeGuard(pts));
    }
    S.levelTime = 0;
    S.clapCd = 0;
    S.stats = { claps: 0, stonesThrown: 0, noise: 0, spotted: 0 };
    S.msg = '';
    S.msgT = 0;
    S.shake = 0;
    updateCamera(true);
  }

  function makePlayer(x, y, stones) {
    return { x, y, stones, stepT: 0, moving: false, sneaking: false, facing: 0, treasure: 0 };
  }

  function makeGuard(pts) {
    const p0 = pts[0];
    return {
      x: p0.tx * TILE + TILE / 2,
      y: p0.ty * TILE + TILE / 2,
      path: pts,
      pi: 0,
      state: 'patrol', // patrol | investigate | look | chase
      route: [],
      dir: 0,
      targetDir: 0,
      stepT: Math.random() * 0.5,
      wait: 0.5,
      suspicion: 0, // 0..1 시야 게이지
      seenT: -99,
      lostT: 0,
      lastKnown: null,
      icon: '',
      iconT: 0,
      lookT: 0,
    };
  }

  // ---------- 격자 ----------
  function isWall(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= S.W || ty >= S.H) return true;
    return S.grid[ty * S.W + tx] === 1;
  }
  function wallAt(px, py) {
    return isWall(Math.floor(px / TILE), Math.floor(py / TILE));
  }

  // DDA 광선 투사: (ox,oy)에서 ang 방향으로 maxD 안에서 벽까지 거리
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
    while (t < maxD) {
      if (tMX < tMY) { t = tMX; tMX += tDX; mx += stepX; }
      else { t = tMY; tMY += tDY; my += stepY; }
      if (isWall(mx, my)) {
        if (hitOut) { hitOut.tx = mx; hitOut.ty = my; }
        return Math.min(t, maxD);
      }
    }
    if (hitOut) { hitOut.tx = -1; hitOut.ty = -1; }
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
      // 가장 가까운 바닥 칸 찾기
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
    const q = [s];
    prev[s] = s;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    while (q.length) {
      const c = q.shift();
      if (c === goal) break;
      const cx = c % W, cy = (c / W) | 0;
      for (const [ox, oy] of dirs) {
        const nx = cx + ox, ny = cy + oy;
        if (isWall(nx, ny)) continue;
        if (ox && oy && (isWall(cx + ox, cy) || isWall(cx, cy + oy))) continue; // 모서리 끼임 방지
        const n = ny * W + nx;
        if (prev[n] !== -1) continue;
        prev[n] = c;
        q.push(n);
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
  function emitPulse(x, y, radius, kind, opts = {}) {
    const n = Math.round(clamp(radius * 0.9, 40, 320));
    const hits = new Array(n);
    const hit = { tx: 0, ty: 0 };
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
        rev: -1,
      };
    }
    const p = {
      x, y, radius, kind, hits, t: 0,
      speed: opts.speed || TUNING.pulseSpeed,
      fade: opts.fade || 1.6,
      color: COLORS[kind] || COLORS.player,
      ringAlpha: opts.ringAlpha ?? 0.8,
      wallAlpha: opts.wallAlpha ?? 1,
      revealsEntities: opts.revealsEntities ?? true,
    };
    S.pulses.push(p);
    if (opts.audible) hearSound(x, y, radius, opts.source);
    if (kind === 'player' || kind === 'stone') S.stats.noise += radius;
    return p;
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
          if (h.tx >= 0) {
            const k = h.ty * S.W + h.tx;
            S.known[k] = Math.max(S.known[k], p.wallAlpha);
          }
        }
      }
      if (p.revealsEntities && prevR < p.radius) {
        const reveal = (e) => {
          const d = dist(p.x, p.y, e.x, e.y);
          if (d > prevR - 2 && d <= r + 2 && d <= p.radius && lineOfSight(p.x, p.y, e.x, e.y)) e.seenT = now;
        };
        S.guards.forEach(reveal);
        S.treasures.forEach((t) => !t.taken && reveal(t));
        S.pickups.forEach((t) => !t.taken && reveal(t));
        if (S.exit) reveal(S.exit);
      }
    }
    S.pulses = S.pulses.filter((p) => p.t * p.speed < p.radius + 10 || p.t < p.radius / p.speed + p.fade);
  }

  // 경비원이 소리를 듣는다
  function hearSound(x, y, radius, source) {
    for (const gd of S.guards) {
      if (gd === source) continue;
      const d = dist(x, y, gd.x, gd.y);
      if (d > radius) continue;
      const los = lineOfSight(x, y, gd.x, gd.y);
      const eff = los ? radius : radius * TUNING.occludedHearing;
      if (d > eff) continue;
      if (gd.state === 'chase') continue;
      gd.state = 'investigate';
      gd.route = findPath(gd.x, gd.y, x, y);
      gd.lastKnown = { x, y };
      if (gd.icon !== '?') {
        gd.icon = '?';
        gd.iconT = S.time;
        Sfx.suspicious(panFor(gd.x));
      }
    }
  }

  function panFor(x) {
    return clamp((x - (S.cam.x + VIEW_W / 2)) / (VIEW_W / 2), -1, 1);
  }
  function volFor(x, y) {
    return clamp(1 - dist(x, y, S.player.x, S.player.y) / 500, 0, 1);
  }

  // ---------- 입력 ----------
  const keys = new Set();
  window.addEventListener('keydown', (e) => {
    Sfx.unlock();
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
    if (e.repeat) { keys.add(e.code); return; }
    keys.add(e.code);
    onKey(e.code);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  function toCanvas(e) {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * VIEW_W, y: ((e.clientY - r.top) / r.height) * VIEW_H };
  }
  canvas.addEventListener('mousemove', (e) => { S.mouse = toCanvas(e); });
  canvas.addEventListener('mousedown', (e) => {
    Sfx.unlock();
    S.mouse = toCanvas(e);
    if (S.screen === 'play') throwStone(S.mouse.x + S.cam.x, S.mouse.y + S.cam.y);
    else if (S.screen === 'title') handleTitleClick(S.mouse);
    else advanceScreen();
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  function onKey(code) {
    switch (S.screen) {
      case 'title':
        if (code === 'Enter' || code === 'Space') startLevel(Math.min(S.progress.unlocked, window.LEVELS.length) - 1);
        else if (/^Digit[1-9]$/.test(code)) {
          const n = +code.slice(5) - 1;
          if (n < S.progress.unlocked && n < window.LEVELS.length) startLevel(n);
        }
        break;
      case 'intro':
        if (code === 'Enter' || code === 'Space') S.screen = 'play';
        break;
      case 'play':
        if (code === 'Space') clap();
        else if (code === 'KeyR') startLevel(S.levelIndex, true);
        else if (code === 'Escape' || code === 'KeyP') S.screen = 'paused';
        else if (code === 'KeyM') Sfx.toggleMute();
        break;
      case 'paused':
        if (code === 'Escape' || code === 'KeyP' || code === 'Enter') S.screen = 'play';
        else if (code === 'KeyQ') S.screen = 'title';
        else if (code === 'KeyR') startLevel(S.levelIndex, true);
        break;
      case 'caught':
        if (code === 'KeyR' || code === 'Enter' || code === 'Space') startLevel(S.levelIndex, true);
        else if (code === 'Escape') S.screen = 'title';
        break;
      case 'win':
        if (code === 'Enter' || code === 'Space') advanceScreen();
        else if (code === 'KeyR') startLevel(S.levelIndex, true);
        else if (code === 'Escape') S.screen = 'title';
        break;
      case 'end':
        if (code === 'Enter' || code === 'Escape') S.screen = 'title';
        break;
    }
  }

  function advanceScreen() {
    if (S.screen === 'intro') S.screen = 'play';
    else if (S.screen === 'caught') startLevel(S.levelIndex, true);
    else if (S.screen === 'win') {
      if (S.levelIndex + 1 < window.LEVELS.length) startLevel(S.levelIndex + 1);
      else S.screen = 'end';
    } else if (S.screen === 'end') S.screen = 'title';
    else if (S.screen === 'paused') S.screen = 'play';
  }

  function handleTitleClick(m) {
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
    S.screen = skipIntro ? 'play' : 'intro';
    keys.clear();
  }

  // ---------- 플레이어 행동 ----------
  function clap() {
    if (S.clapCd > 0) return;
    S.clapCd = TUNING.clapCooldown;
    S.stats.claps++;
    const p = S.player;
    emitPulse(p.x, p.y, TUNING.clapR, 'player', { audible: true, fade: 2.2 });
    Sfx.clap();
    S.shake = 3;
  }

  function throwStone(wx, wy) {
    const p = S.player;
    if (p.stones <= 0) { flash('돌이 없습니다'); return; }
    let d = dist(p.x, p.y, wx, wy);
    const a = Math.atan2(wy - p.y, wx - p.x);
    d = Math.min(d, TUNING.stoneRange);
    const wallD = castRay(p.x, p.y, a, d);
    const land = Math.max(0, wallD - 6);
    p.stones--;
    S.stats.stonesThrown++;
    S.stones.push({
      sx: p.x, sy: p.y,
      ex: p.x + Math.cos(a) * land,
      ey: p.y + Math.sin(a) * land,
      t: 0,
      dur: 0.25 + land / 700,
    });
  }

  function flash(m) { S.msg = m; S.msgT = 2; }

  // ---------- 업데이트 ----------
  function updatePlayer(dt) {
    const p = S.player;
    let mx = 0, my = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
    p.sneaking = keys.has('ShiftLeft') || keys.has('ShiftRight');
    p.moving = mx !== 0 || my !== 0;
    if (p.moving) {
      const len = Math.hypot(mx, my);
      mx /= len; my /= len;
      p.facing = Math.atan2(my, mx);
      const sp = p.sneaking ? TUNING.sneakSpeed : TUNING.walkSpeed;
      moveCircle(p, mx * sp * dt, my * sp * dt, PLAYER_R);
      p.stepT -= dt;
      if (p.stepT <= 0) {
        p.stepT = p.sneaking ? TUNING.sneakStepEvery : TUNING.walkStepEvery;
        const r = p.sneaking ? TUNING.sneakStepR : TUNING.walkStepR;
        emitPulse(p.x, p.y, r, 'player', { audible: true, fade: 1.0, ringAlpha: 0.35, wallAlpha: 0.7 });
        Sfx.step(p.sneaking);
      }
    } else {
      p.stepT = Math.min(p.stepT, 0.12);
    }

    // 줍기
    for (const t of S.treasures) {
      if (!t.taken && dist(p.x, p.y, t.x, t.y) < 18) {
        t.taken = true;
        p.treasure++;
        Sfx.pickup();
        const left = S.treasures.filter((x) => !x.taken).length;
        flash(left ? `보물 획득! 남은 보물 ${left}개` : '모든 보물을 훔쳤다! 출구로!');
        emitPulse(t.x, t.y, 120, 'treasure', { fade: 1.2, revealsEntities: true });
      }
    }
    for (const s of S.pickups) {
      if (!s.taken && dist(p.x, p.y, s.x, s.y) < 18) {
        s.taken = true;
        p.stones += 2;
        flash('돌 2개 획득');
        Sfx.stone(1, 0);
      }
    }
    // 출구
    if (S.exit && dist(p.x, p.y, S.exit.x, S.exit.y) < 18) {
      const left = S.treasures.filter((x) => !x.taken).length;
      if (left === 0) winLevel();
      else if (S.msgT <= 0) { flash(`보물이 ${left}개 남았습니다`); Sfx.locked(); }
    }
  }

  function moveCircle(e, dx, dy, r) {
    // 축 분리 이동 + 원-타일 충돌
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
        emitPulse(s.ex, s.ey, TUNING.stoneR, 'stone', { audible: true, fade: 1.8 });
        Sfx.stone(volFor(s.ex, s.ey) * 0.8 + 0.2, panFor(s.ex));
      }
    }
    S.stones = S.stones.filter((s) => !s.done || s.t < s.dur + 0.1);
  }

  function updateGuards(dt) {
    const p = S.player;
    for (const gd of S.guards) {
      // 시야 판정
      const d = dist(gd.x, gd.y, p.x, p.y);
      const toP = Math.atan2(p.y - gd.y, p.x - gd.x);
      const inCone = d < TUNING.visionRange && Math.abs(angDiff(gd.dir, toP)) < TUNING.visionHalfAngle;
      const sees = (inCone || d < 26) && lineOfSight(gd.x, gd.y, p.x, p.y);
      if (sees) {
        const closeness = 1 - d / TUNING.visionRange;
        const rate = 0.9 + closeness * 2.5 + (p.moving && !p.sneaking ? 0.8 : 0) + (gd.state === 'investigate' ? 0.6 : 0);
        gd.suspicion = Math.min(1, gd.suspicion + rate * dt);
        if (gd.state !== 'chase' && gd.icon !== '?' && gd.suspicion > 0.15) { gd.icon = '?'; gd.iconT = S.time; }
        if (gd.suspicion >= 1 && gd.state !== 'chase') {
          gd.state = 'chase';
          gd.icon = '!';
          gd.iconT = S.time;
          S.stats.spotted++;
          Sfx.alert(panFor(gd.x));
          gd.seenT = S.time;
        }
        if (gd.state === 'chase') { gd.lastKnown = { x: p.x, y: p.y }; gd.lostT = 0; }
      } else if (gd.state !== 'chase') {
        gd.suspicion = Math.max(0, gd.suspicion - dt * 0.35);
      }

      // 상태별 이동
      let speed = TUNING.guardSpeed;
      if (gd.state === 'chase') {
        speed = TUNING.guardChaseSpeed;
        if (sees) {
          gd.route = [{ x: p.x, y: p.y }];
        } else {
          gd.lostT += dt;
          if (!gd.route.length && gd.lastKnown) gd.route = findPath(gd.x, gd.y, gd.lastKnown.x, gd.lastKnown.y);
          if (gd.lostT > 3) {
            gd.state = 'look';
            gd.lookT = 2.5;
            gd.suspicion = 0.5;
            gd.icon = '?';
            gd.iconT = S.time;
          }
        }
        if (d < TUNING.catchDist + PLAYER_R) { caught(gd); return; }
      } else if (gd.state === 'patrol') {
        if (!gd.route.length) {
          if (gd.wait > 0) { gd.wait -= dt; speed = 0; }
          else {
            gd.pi = (gd.pi + 1) % gd.path.length;
            const wp = gd.path[gd.pi];
            gd.route = findPath(gd.x, gd.y, wp.tx * TILE + TILE / 2, wp.ty * TILE + TILE / 2);
            gd.wait = 1.0;
          }
        }
      } else if (gd.state === 'investigate') {
        speed = TUNING.guardSpeed * 1.25;
        if (!gd.route.length) {
          gd.state = 'look';
          gd.lookT = 2.5;
        }
      } else if (gd.state === 'look') {
        speed = 0;
        gd.lookT -= dt;
        gd.dir += dt * 1.6 * Math.sin(S.time * 1.3 + gd.x);
        if (gd.lookT <= 0) {
          gd.state = 'patrol';
          gd.icon = '';
          gd.suspicion = 0;
          const wp = gd.path[gd.pi];
          gd.route = findPath(gd.x, gd.y, wp.tx * TILE + TILE / 2, wp.ty * TILE + TILE / 2);
        }
      }

      if (speed > 0 && gd.route.length) {
        const tgt = gd.route[0];
        const dd = dist(gd.x, gd.y, tgt.x, tgt.y);
        const want = Math.atan2(tgt.y - gd.y, tgt.x - gd.x);
        gd.dir += angDiff(gd.dir, want) * Math.min(1, dt * 8);
        if (dd < 3) gd.route.shift();
        else {
          const step = Math.min(dd, speed * dt);
          moveCircle(gd, Math.cos(want) * step, Math.sin(want) * step, GUARD_R - 2);
        }
        gd.stepT -= dt * (speed / TUNING.guardSpeed);
        if (gd.stepT <= 0) {
          gd.stepT = TUNING.guardStepEvery;
          emitPulse(gd.x, gd.y, gd.state === 'chase' ? TUNING.guardStepR * 1.3 : TUNING.guardStepR, 'guard', {
            fade: 0.9, ringAlpha: 0.35, wallAlpha: 0.5, source: gd,
          });
          const v = volFor(gd.x, gd.y);
          if (v > 0) Sfx.guardStep(v, panFor(gd.x));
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
        t.humT = TUNING.treasureHumEvery;
        emitPulse(t.x, t.y, TUNING.treasureHumR, 'treasure', { fade: 1.2, ringAlpha: 0.5, wallAlpha: 0.4, speed: 120 });
        t.seenT = S.time;
        const v = volFor(t.x, t.y);
        if (v > 0.05) Sfx.treasureHum(v, panFor(t.x));
      }
    }
    if (S.exit) {
      const e = S.exit;
      e.humT -= dt;
      if (e.humT <= 0) {
        const open = S.treasures.every((t) => t.taken);
        e.humT = open ? TUNING.exitHumEvery * 0.6 : TUNING.exitHumEvery;
        emitPulse(e.x, e.y, open ? TUNING.exitHumR * 2 : TUNING.exitHumR, 'exit', { fade: 1.2, ringAlpha: 0.5, wallAlpha: 0.4, speed: 120 });
        e.seenT = S.time;
        const v = volFor(e.x, e.y);
        if (v > 0.05) Sfx.exitHum(v, panFor(e.x));
      }
    }
  }

  function caught(gd) {
    S.screen = 'caught';
    S.caughtBy = gd;
    Sfx.caught();
    S.shake = 8;
    emitPulse(S.player.x, S.player.y, 400, 'guard', { fade: 3 });
  }

  function winLevel() {
    S.screen = 'win';
    Sfx.win();
    const st = S.stats;
    let stars = 1;
    if (st.spotted === 0) stars++;
    if (st.claps <= 3 + S.treasures.length) stars++;
    st.stars = stars;
    st.time = S.levelTime;
    const key = String(S.levelIndex);
    S.progress.stars[key] = Math.max(S.progress.stars[key] || 0, stars);
    S.progress.unlocked = Math.max(S.progress.unlocked, Math.min(window.LEVELS.length, S.levelIndex + 2));
    saveProgress();
  }

  function updateCamera(snap) {
    const p = S.player;
    const mw = S.W * TILE, mh = S.H * TILE;
    let tx = mw <= VIEW_W ? (mw - VIEW_W) / 2 : clamp(p.x - VIEW_W / 2, 0, mw - VIEW_W);
    let ty = mh <= VIEW_H ? (mh - VIEW_H) / 2 : clamp(p.y - VIEW_H / 2, 0, mh - VIEW_H);
    if (snap) { S.cam.x = tx; S.cam.y = ty; }
    else { S.cam.x += (tx - S.cam.x) * 0.12; S.cam.y += (ty - S.cam.y) * 0.12; }
  }

  function update(dt) {
    S.time += dt;
    if (S.msgT > 0) S.msgT -= dt;
    S.shake = Math.max(0, S.shake - dt * 20);
    if (S.screen === 'play') {
      S.levelTime += dt;
      S.clapCd = Math.max(0, S.clapCd - dt);
      updatePlayer(dt);
      if (S.screen !== 'play') return;
      updateStones(dt);
      updateGuards(dt);
      updateAmbient(dt);
      updatePulses(dt);
      updateCamera(false);
      // 기억된 벽은 천천히 희미해지되 최소치 유지
      for (let i = 0; i < S.known.length; i++) if (S.known[i] > 0.12) S.known[i] -= dt * 0.02;
    } else if (S.screen === 'caught' || S.screen === 'win' || S.screen === 'intro') {
      updatePulses(dt);
      if (S.screen === 'intro') updateAmbient(dt);
    } else if (S.screen === 'title') {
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
    if (S.screen === 'title') { renderTitle(); return; }
    const sx = (Math.random() - 0.5) * S.shake, sy = (Math.random() - 0.5) * S.shake;
    g.setTransform(1, 0, 0, 1, -Math.round(S.cam.x) + sx, -Math.round(S.cam.y) + sy);
    renderMemory();
    renderPulses();
    renderEntities();
    g.setTransform(1, 0, 0, 1, 0, 0);
    renderHUD();
    if (S.screen === 'intro') renderIntro();
    else if (S.screen === 'caught') renderCaught();
    else if (S.screen === 'win') renderWin();
    else if (S.screen === 'paused') renderPaused();
    else if (S.screen === 'end') renderEnd();
  }

  function renderMemory() {
    // 한 번 본 벽 타일의 가장자리를 희미하게
    g.lineWidth = 1;
    for (let ty = 0; ty < S.H; ty++) {
      for (let tx = 0; tx < S.W; tx++) {
        const k = S.known[ty * S.W + tx];
        if (k <= 0 || !isWall(tx, ty)) continue;
        const a = Math.min(0.13, k * 0.13);
        g.strokeStyle = rgba(COLORS.player, a);
        const x = tx * TILE, y = ty * TILE;
        g.beginPath();
        if (!isWall(tx, ty - 1)) { g.moveTo(x, y + 0.5); g.lineTo(x + TILE, y + 0.5); }
        if (!isWall(tx, ty + 1)) { g.moveTo(x, y + TILE - 0.5); g.lineTo(x + TILE, y + TILE - 0.5); }
        if (!isWall(tx - 1, ty)) { g.moveTo(x + 0.5, y); g.lineTo(x + 0.5, y + TILE); }
        if (!isWall(tx + 1, ty)) { g.moveTo(x + TILE - 0.5, y); g.lineTo(x + TILE - 0.5, y + TILE); }
        g.stroke();
      }
    }
  }

  function renderPulses() {
    const now = S.time;
    g.lineCap = 'round';
    for (const p of S.pulses) {
      const r = p.t * p.speed;
      const n = p.hits.length;
      // 파동 고리 (벽에 가려진 부분은 그리지 않음)
      if (r < p.radius) {
        const ra = p.ringAlpha * (1 - r / p.radius);
        g.strokeStyle = rgba(p.color, ra);
        g.lineWidth = 1.5;
        g.beginPath();
        let drawing = false;
        for (let i = 0; i <= n; i++) {
          const h = p.hits[i % n];
          const a = ((i % n) / n) * Math.PI * 2;
          if (r < h.d) {
            const x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r;
            if (!drawing) { g.moveTo(x, y); drawing = true; } else g.lineTo(x, y);
          } else drawing = false;
        }
        g.stroke();
      }
      // 메아리로 드러난 벽
      g.lineWidth = 2;
      const step = (Math.PI * 2) / n;
      for (let i = 0; i < n; i++) {
        const h = p.hits[i];
        const h2 = p.hits[(i + 1) % n];
        if (h.rev < 0) continue;
        const age = now - h.rev;
        if (age > p.fade) continue;
        const a = p.wallAlpha * Math.pow(1 - age / p.fade, 1.5) * (0.4 + 0.6 * (1 - h.d / p.radius));
        if (a <= 0.01) continue;
        g.strokeStyle = rgba(p.color, a);
        if (h2.rev >= 0 && dist(h.x, h.y, h2.x, h2.y) < h.d * step * 2.2 + 4) {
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
    // 보물
    for (const t of S.treasures) {
      if (t.taken) continue;
      const a = Math.max(seenAlpha(t, 2.2), 0.08);
      glow(t.x, t.y, 22, COLORS.treasure, 0.5 * a);
      g.save();
      g.translate(t.x, t.y);
      g.rotate(now * 1.2);
      g.strokeStyle = rgba(COLORS.treasure, a);
      g.lineWidth = 2;
      g.strokeRect(-6, -6, 12, 12);
      g.restore();
    }
    // 돌 줍기
    for (const s of S.pickups) {
      if (s.taken) continue;
      const a = seenAlpha(s, 2);
      if (a <= 0) continue;
      g.fillStyle = rgba(COLORS.stone, a);
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.arc(s.x - 5 + i * 5, s.y + (i % 2) * 3 - 1, 3, 0, Math.PI * 2);
        g.fill();
      }
    }
    // 출구
    if (S.exit) {
      const e = S.exit;
      const open = S.treasures.every((t) => t.taken);
      const a = Math.max(seenAlpha(e, 2.2), 0.1);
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
    // 날아가는 돌
    for (const s of S.stones) {
      if (s.done) continue;
      const k = s.t / s.dur;
      const x = s.sx + (s.ex - s.sx) * k, y = s.sy + (s.ey - s.sy) * k - Math.sin(k * Math.PI) * 18;
      g.fillStyle = rgba(COLORS.stone, 0.9);
      g.beginPath();
      g.arc(x, y, 3, 0, Math.PI * 2);
      g.fill();
    }
    // 경비원
    for (const gd of S.guards) {
      const a = gd.state === 'chase' ? 1 : seenAlpha(gd, 1.4);
      if (a > 0) {
        // 시야 원뿔
        g.fillStyle = rgba(COLORS.guard, 0.10 * a + gd.suspicion * 0.12 * a);
        g.beginPath();
        g.moveTo(gd.x, gd.y);
        const steps = 16;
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
      // 의심 아이콘은 항상 표시 (피드백)
      if (gd.icon || gd.suspicion > 0.05) {
        const ic = gd.icon || '?';
        const col = ic === '!' ? COLORS.guard : [255, 220, 120];
        g.font = 'bold 18px system-ui, sans-serif';
        g.textAlign = 'center';
        g.fillStyle = rgba(col, 0.9);
        g.fillText(ic, gd.x, gd.y - 18);
        if (gd.state !== 'chase' && gd.suspicion > 0.05) {
          g.fillStyle = rgba([60, 20, 20], 0.8);
          g.fillRect(gd.x - 12, gd.y - 34, 24, 4);
          g.fillStyle = rgba(COLORS.guard, 0.9);
          g.fillRect(gd.x - 12, gd.y - 34, 24 * gd.suspicion, 4);
        }
      }
    }
    // 플레이어
    const p = S.player;
    glow(p.x, p.y, 26, COLORS.player, 0.35);
    g.fillStyle = rgba(COLORS.player, 1);
    g.beginPath();
    g.arc(p.x, p.y, p.sneaking ? 4 : 5, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = rgba(COLORS.player, 0.6);
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(p.x, p.y, PLAYER_R, p.facing - 0.6, p.facing + 0.6);
    g.stroke();
    // 조준선
    if (S.screen === 'play' && p.stones > 0) {
      const wx = S.mouse.x + S.cam.x, wy = S.mouse.y + S.cam.y;
      const ang = Math.atan2(wy - p.y, wx - p.x);
      const dd = Math.min(dist(p.x, p.y, wx, wy), TUNING.stoneRange);
      const land = castRay(p.x, p.y, ang, dd);
      g.setLineDash([3, 6]);
      g.strokeStyle = rgba(COLORS.stone, 0.18);
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(p.x + Math.cos(ang) * land, p.y + Math.sin(ang) * land);
      g.stroke();
      g.setLineDash([]);
    }
  }

  function text(str, x, y, size, col, align = 'center', alpha = 1, weight = '') {
    g.font = `${weight} ${size}px "Noto Sans KR", system-ui, sans-serif`;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillStyle = rgba(col, alpha);
    g.fillText(str, x, y);
  }

  function renderHUD() {
    const p = S.player;
    const L = S.level;
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.fillRect(0, 0, VIEW_W, 34);
    text(`${S.levelIndex + 1}. ${L.name}`, 14, 17, 15, [200, 220, 230], 'left', 0.9, 'bold');
    const total = S.treasures.length;
    text(`보물 ${p.treasure}/${total}`, 330, 17, 15, COLORS.treasure, 'left');
    text(`돌 ${p.stones}`, 450, 17, 15, COLORS.stone, 'left');
    // 박수 쿨다운
    const cdk = 1 - S.clapCd / TUNING.clapCooldown;
    text('박수', 530, 17, 15, COLORS.player, 'left', cdk >= 1 ? 1 : 0.4);
    g.fillStyle = rgba(COLORS.player, 0.25);
    g.fillRect(570, 13, 50, 8);
    g.fillStyle = rgba(COLORS.player, 0.9);
    g.fillRect(570, 13, 50 * cdk, 8);
    text(`${S.levelTime.toFixed(1)}s`, VIEW_W - 14, 17, 15, [200, 220, 230], 'right', 0.8);
    if (Sfx.muted) text('음소거', VIEW_W - 90, 17, 13, [200, 200, 200], 'right', 0.6);
    if (p.sneaking) text('살금살금', VIEW_W / 2, VIEW_H - 24, 14, COLORS.player, 'center', 0.6);
    if (S.msgT > 0) text(S.msg, VIEW_W / 2, 64, 20, [255, 255, 255], 'center', Math.min(1, S.msgT));
    if (S.screen === 'play' && S.levelTime < 8 && L.hint) {
      text(L.hint, VIEW_W / 2, VIEW_H - 50, 16, [220, 230, 240], 'center', Math.min(1, (8 - S.levelTime) / 1.5) * 0.85);
    }
  }

  function panel(h = 240) {
    g.fillStyle = 'rgba(0,0,0,0.72)';
    g.fillRect(0, VIEW_H / 2 - h / 2, VIEW_W, h);
    g.strokeStyle = 'rgba(80,240,255,0.3)';
    g.beginPath();
    g.moveTo(0, VIEW_H / 2 - h / 2);
    g.lineTo(VIEW_W, VIEW_H / 2 - h / 2);
    g.moveTo(0, VIEW_H / 2 + h / 2);
    g.lineTo(VIEW_W, VIEW_H / 2 + h / 2);
    g.stroke();
  }

  function renderIntro() {
    panel(220);
    const L = S.level;
    text(`LEVEL ${S.levelIndex + 1}`, VIEW_W / 2, VIEW_H / 2 - 70, 16, COLORS.player, 'center', 0.8);
    text(L.name, VIEW_W / 2, VIEW_H / 2 - 30, 36, [255, 255, 255], 'center', 1, 'bold');
    text(L.hint, VIEW_W / 2, VIEW_H / 2 + 20, 17, [210, 220, 230], 'center', 0.9);
    const blink = 0.5 + 0.5 * Math.sin(S.time * 4);
    text('Enter 또는 클릭으로 시작', VIEW_W / 2, VIEW_H / 2 + 70, 15, COLORS.player, 'center', 0.5 + blink * 0.5);
  }

  function renderCaught() {
    panel(200);
    text('붙잡혔다!', VIEW_W / 2, VIEW_H / 2 - 40, 40, COLORS.guard, 'center', 1, 'bold');
    text('경비원에게 들켰습니다. 소리를 줄이고 다시 도전하세요.', VIEW_W / 2, VIEW_H / 2 + 10, 17, [220, 220, 220]);
    text('R / Enter: 다시 시도    Esc: 타이틀', VIEW_W / 2, VIEW_H / 2 + 55, 15, [200, 200, 200], 'center', 0.7);
  }

  function renderWin() {
    panel(260);
    const st = S.stats;
    text('탈출 성공!', VIEW_W / 2, VIEW_H / 2 - 85, 40, COLORS.exit, 'center', 1, 'bold');
    let stars = '';
    for (let i = 0; i < 3; i++) stars += i < st.stars ? '★' : '☆';
    text(stars, VIEW_W / 2, VIEW_H / 2 - 35, 36, COLORS.treasure);
    text(`시간 ${st.time.toFixed(1)}초   ·   박수 ${st.claps}회   ·   돌 ${st.stonesThrown}개   ·   발각 ${st.spotted}회`, VIEW_W / 2, VIEW_H / 2 + 15, 16, [220, 220, 220]);
    text('★ 탈출   ★ 한 번도 발각되지 않기   ★ 박수 아끼기', VIEW_W / 2, VIEW_H / 2 + 45, 13, [180, 180, 180], 'center', 0.7);
    const last = S.levelIndex + 1 >= window.LEVELS.length;
    text(last ? 'Enter: 엔딩' : 'Enter: 다음 레벨    R: 다시    Esc: 타이틀', VIEW_W / 2, VIEW_H / 2 + 90, 15, COLORS.player, 'center', 0.8);
  }

  function renderPaused() {
    panel(180);
    text('일시정지', VIEW_W / 2, VIEW_H / 2 - 30, 34, [255, 255, 255], 'center', 1, 'bold');
    text('Esc: 계속    R: 다시 시작    Q: 타이틀    M: 음소거', VIEW_W / 2, VIEW_H / 2 + 25, 16, [200, 200, 200]);
  }

  function renderEnd() {
    panel(260);
    text('모든 금고를 털었다', VIEW_W / 2, VIEW_H / 2 - 60, 36, COLORS.treasure, 'center', 1, 'bold');
    text('어둠 속에서 당신의 메아리만이 길을 알고 있었다.', VIEW_W / 2, VIEW_H / 2, 18, [220, 220, 220]);
    text('Enter: 타이틀로', VIEW_W / 2, VIEW_H / 2 + 60, 15, COLORS.player, 'center', 0.8);
  }

  function levelButtonRect(i, n) {
    const w = 120, h = 54, gap = 16;
    const total = n * w + (n - 1) * gap;
    return { x: VIEW_W / 2 - total / 2 + i * (w + gap), y: 400, w, h };
  }

  function renderTitle() {
    for (const p of title.pulses) {
      g.strokeStyle = rgba(p.c, 0.5 * (1 - p.r / p.max));
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      g.stroke();
    }
    text('메아리 도둑', VIEW_W / 2, 170, 72, [255, 255, 255], 'center', 1, 'bold');
    text('E C H O   T H I E F', VIEW_W / 2, 230, 18, COLORS.player, 'center', 0.8);
    text('보려면 소리를 내야 한다. 소리를 내면 들킨다.', VIEW_W / 2, 290, 18, [200, 210, 220], 'center', 0.85);
    text('이동 WASD · 살금살금 Shift · 박수 Space · 돌 던지기 클릭', VIEW_W / 2, 330, 14, [170, 180, 190], 'center', 0.75);
    const n = window.LEVELS.length;
    for (let i = 0; i < n; i++) {
      const b = levelButtonRect(i, n);
      const open = i < S.progress.unlocked;
      g.strokeStyle = open ? rgba(COLORS.player, 0.7) : 'rgba(120,120,120,0.35)';
      g.lineWidth = 1.5;
      g.strokeRect(b.x, b.y, b.w, b.h);
      text(open ? `${i + 1}` : '🔒', b.x + b.w / 2, b.y + 20, 18, open ? [255, 255, 255] : [120, 120, 120], 'center', 1, 'bold');
      const st = S.progress.stars[String(i)] || 0;
      if (open) text('★'.repeat(st) + '☆'.repeat(3 - st), b.x + b.w / 2, b.y + 40, 12, COLORS.treasure, 'center', 0.85);
    }
    const blink = 0.5 + 0.5 * Math.sin(performance.now() / 300);
    text('Enter로 시작 · 숫자키/클릭으로 레벨 선택', VIEW_W / 2, 510, 15, COLORS.player, 'center', 0.4 + blink * 0.5);
  }

  // ---------- 메인 루프 ----------
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }

  // URL ?level=N 으로 바로 시작 (테스트용)
  const qs = new URLSearchParams(location.search);
  if (qs.has('level')) {
    const n = clamp(parseInt(qs.get('level'), 10) - 1 || 0, 0, window.LEVELS.length - 1);
    startLevel(n, qs.has('play'));
  }

  // 자동화/디버그용 노출
  window.GAME = { S, TUNING, startLevel, clap, throwStone, keys, update, render, findPath, castRay };

  requestAnimationFrame(frame);
})();
