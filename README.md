# 메아리 도둑 (Echo Thief)

> 보려면 소리를 내야 한다. 소리를 내면 들킨다.

완전한 어둠 속에서 **내가 낸 소리가 닿는 곳만 보이는** 잠입 퍼즐 게임입니다.

## 실행
- 온라인: https://mooner-1120.github.io/new-world-game/ (GitHub Pages)
빌드 없이 `index.html`을 브라우저로 열면 됩니다.

## 조작
- 이동: WASD / 방향키
- 살금살금: Shift
- 박수: Space
- 돌 던지기: 마우스 클릭
- 다시 시작: R · 일시정지: Esc · 음소거: M

## 모드
- **8개 레벨**: 레벨마다 새 요소 하나(등 뒤, 돌, 자갈·커튼, 종, 대리석 반사, 맹인 파수꾼, 경보)
- **오늘의 의뢰** (D): 매일 레벨 1개 + 변형 규칙 2개. 모두 같은 의뢰, 연속 기록, 결과 공유. 엔딩 전에는 기록 없는 "체험"으로 열린다
- **친구 유령**: https에서 의뢰 결과를 복사하면 링크에 내 경로가 담겨, 받은 사람이 같은 의뢰를 주황 유령과 함께 달린다. 엔딩을 안 본 사람도 그 의뢰를 "체험"으로 해 볼 수 있다
- **최고 기록 유령**: 레벨별로 가장 조용했던 판의 경로가 옅게 함께 달린다
- **소리 지도** (결과 화면 V): 이번 판의 동선과 낸 소리, 경비원이 들은 소리를 한 장에
- **도전 「세 번의 박수」** (C): 8레벨 전체를 박수 21/14/9회 이하로(동·은·금), **하드 모드**

자세한 기획은 [docs/DESIGN.md](docs/DESIGN.md)를 보세요.

## English
**Echo Thief** — a stealth puzzle game in total darkness, where you only see what your own sound touches.
To see, you must make a sound. Make a sound, and you will be heard.

- Run: open `index.html` in a browser (no build step). Over https it also works offline.
- Controls: move WASD/arrows · sneak Shift · clap Space · throw stone click · restart R · menu Esc · mute M
- Touch: drag on the left to move (gently = sneak), clap/stone buttons on the right. Landscape only.
- 8 levels, a daily heist (one level + two twists, same for everyone each day, D) — share the result link and your friend races your orange ghost (even before they finish the game, as a trial), a "Three Claps" challenge (Bronze ≤21 / Silver ≤14 / Gold ≤9 claps) and hard mode after the ending.
- The UI follows your browser language; switch it in Settings → "언어 / Language".
