// 레벨 검증: 모든 보물/출구/돌/경비원 지점이 시작점에서 도달 가능한지 확인
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'levels.js'), 'utf8'), ctx);
let ok = true;
ctx.window.LEVELS.forEach((L, li) => {
  const H = L.map.length, W = Math.max(...L.map.map((r) => r.length));
  const at = (x, y) => (y < 0 || y >= H || x < 0 || x >= W ? '#' : L.map[y][x] || '#');
  let start = null; const targets = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = at(x, y);
    if (c === 'P') start = [x, y];
    else if ('$E*B'.includes(c) || (c >= 'a' && c <= 'z')) targets.push([x, y, c]);
  }
  const seen = new Set([start.join()]); const q = [start];
  while (q.length) { const [x, y] = q.shift(); for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) { const k = [x+dx, y+dy]; if (at(...k) !== '#' && !seen.has(k.join())) { seen.add(k.join()); q.push(k); } } }
  const bad = targets.filter(([x, y]) => !seen.has([x, y].join()));
  const letters = new Set(L.guards.map((g) => (typeof g === 'string' ? g : g.path)).join(''));
  const missing = [...letters].filter((c) => !targets.some((t) => t[2] === c));
  const widths = new Set(L.map.map((r) => r.length));
  const msg = [];
  if (bad.length) msg.push('도달 불가: ' + bad.map((b) => b[2] + '@' + b[0] + ',' + b[1]).join(' '));
  if (missing.length) msg.push('없는 지점: ' + missing.join(''));
  if (widths.size > 1) msg.push('행 길이 불일치: ' + [...widths].join('/'));
  if (!L.map.join('').includes('E')) msg.push('출구 없음');
  if (msg.length) ok = false;
  console.log(`${li + 1}. ${L.name} (${W}x${H}) ${msg.length ? '❌ ' + msg.join('; ') : '✅'}`);
});
process.exit(ok ? 0 : 1);
