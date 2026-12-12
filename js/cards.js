// 발전 카드: 기사 14, 승리 점수 5, 도로 건설 2, 풍년 2, 독점 2
var DEV_KO = { knight: '기사', vp: '승리 점수', road: '도로 건설', plenty: '풍년', monopoly: '독점' };
var DEV_ICON = { knight: '⚔️', vp: '⭐', road: '🛤️', plenty: '🌈', monopoly: '💰' };
var DEV_DESC = {
  knight: '도둑을 옮기고 카드 1장을 훔칩니다',
  vp: '내 차례에 내리면 1점 (내리기 전에는 점수가 아니고 남에게 안 보임)',
  road: '도로 2개를 무료로 짓습니다',
  plenty: '은행에서 원하는 자원 2장을 받습니다',
  monopoly: '자원 1종을 골라 다른 사람이 가진 것을 전부 가져옵니다'
};

function makeDevDeck(rnd) {
  const d = [];
  const add = (t, n) => { for (let i = 0; i < n; i++) d.push(t); };
  add('knight', 14); add('vp', 5); add('road', 2); add('plenty', 2); add('monopoly', 2);
  return shuffle(d, rnd);
}

function actBuyDev(s, pi) {
  const p = s.players[pi];
  if (s.cur !== pi || s.phase !== 'main' || !s.devDeck.length || !hasRes(p, COST.dev)) return false;
  pay(s, p, COST.dev);
  const type = s.devDeck.pop();
  p.dev.push({ type, turn: s.turn });
  log(s, `${p.name}: 🃏 발전 카드 구입`);
  checkWin(s);
  return true;
}

// 승리 점수 카드 내리기: 내 차례(주사위 전·후)라면 언제든, 산 턴에도, 몇 장이든 가능
function canRevealVP(s, pi) {
  return s.cur === pi && (s.phase === 'roll' || s.phase === 'main') && !s.offer && s.players[pi].dev.some(d => d.type === 'vp');
}

function actRevealVP(s, pi) {
  if (!canRevealVP(s, pi)) return false;
  const p = s.players[pi];
  p.dev.splice(p.dev.findIndex(d => d.type === 'vp'), 1);
  p.vpShown = (p.vpShown || 0) + 1;
  log(s, `${p.name}: ⭐ 승리 점수 카드를 내림! (+1점)`);
  checkWin(s);
  return true;
}

function playableDev(s, pi, type) {
  if (s.cur !== pi || s.devPlayed || type === 'vp') return false;
  if (s.phase !== 'roll' && s.phase !== 'main') return false;
  return s.players[pi].dev.some(d => d.type === type && d.turn < s.turn);
}

// arg: 풍년 = [자원, 자원], 독점 = 자원
function actPlayDev(s, pi, type, arg) {
  if (!playableDev(s, pi, type)) return false;
  const p = s.players[pi];
  if (type === 'plenty') {
    if (!Array.isArray(arg) || arg.length !== 2) return false;
    const need = {}; for (const r of arg) need[r] = (need[r] || 0) + 1;
    for (const r in need) if (!RES.includes(r) || s.bank[r] < need[r]) return false;
  }
  if (type === 'monopoly' && !RES.includes(arg)) return false;

  p.dev.splice(p.dev.findIndex(d => d.type === type && d.turn < s.turn), 1);
  s.devPlayed = true;
  log(s, `${p.name}: ${DEV_ICON[type]} ${DEV_KO[type]} 카드 사용`);

  if (type === 'knight') {
    p.knights++;
    updateArmy(s, pi);
    s.returnPhase = s.phase;
    s.phase = 'robber';
  } else if (type === 'road') {
    s.returnPhase = s.phase;
    s.freeRoads = 2;
    if (p.roads > 0 && validRoads(s, pi).length) s.phase = 'roadBuilding';
  } else if (type === 'plenty') {
    for (const r of arg) { p.hand[r]++; s.bank[r]--; }
    log(s, `  ${p.name} ← ${arg.map(r => RES_ICON[r]).join('')}`);
  } else if (type === 'monopoly') {
    let n = 0;
    for (const o of s.players) if (o !== p) { n += o.hand[arg]; p.hand[arg] += o.hand[arg]; o.hand[arg] = 0; }
    log(s, `  ${p.name}: ${RES_ICON[arg]}${RES_KO[arg]} ${n}장을 모두 가져감`);
  }
  checkWin(s);
  return true;
}
