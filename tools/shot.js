// 사용법: [LANG_UI=en-US] node tools/shot.js <출력.png> [level] [스크립트 JSON]
// 게임을 헤드리스 브라우저로 열어 스크린샷과 콘솔 오류를 확인한다.
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const out = process.argv[2] || 'shot.png';
  const level = process.argv[3];
  const actions = process.argv[4] ? JSON.parse(process.argv[4]) : [];
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 960, height: 600 }, locale: process.env.LANG_UI || 'ko-KR' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  // ?level=N은 해금한 레벨까지만 열리므로, 빈 프로필에는 모든 레벨을 열어 둔다
  if (level) await page.addInitScript(() => { if (!localStorage.getItem('echoThief.progress')) localStorage.setItem('echoThief.progress', JSON.stringify({ v: 2, unlocked: 8, stars: {}, best: {}, challengeBest: null, daily: {} })); });
  const url = 'file://' + path.resolve(__dirname, '..', 'index.html') + (level ? `?level=${level}&play` : '');
  await page.goto(url);
  await page.waitForTimeout(500);
  for (const a of actions) {
    if (a.key) await page.keyboard.down(a.key);
    if (a.wait) await page.waitForTimeout(a.wait);
    if (a.key) await page.keyboard.up(a.key);
    if (a.press) await page.keyboard.press(a.press);
    if (a.click) await page.mouse.click(a.click[0], a.click[1]);
    if (a.eval) console.log('eval:', JSON.stringify(await page.evaluate(a.eval)));
  }
  await page.screenshot({ path: out });
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no errors');
  await browser.close();
})();
