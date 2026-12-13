// 게임 흐름: 행동 보내기, 봇 차례 진행, 화면 갱신
// 혼자 하기·방장은 행동을 바로 실행하고, 친구는 방장에게 보낸다
var S = null, MY = 0, SPEED = 500;
var ui = { mode: null, modalKey: null, tradeTab: 'bank', tradeWho: null, tradeDirty: false, lastToast: 0 };
var botTimer = null, botActs = 0, botTurn = -1;
var ROLL_PAUSE = 2200; // 주사위 결과를 보여 주는 시간(ms)
var LOCAL_LEVELS = ['normal', 'normal', 'normal']; // 혼자 하기 봇 레벨

function startLocal() {
  NET.mode = 'local';
  MY = 0;
  beginGame([
    { name: '나', isBot: false },
    ...LOCAL_LEVELS.map((level, i) => ({ name: '봇 ' + (i + 1), isBot: true, level }))
  ]);
}

function beginGame(players) {
  S = newGame({ players });
  ui.mode = null; ui.lastToast = 0;
  closeModal();
  showScreen(null);
  resize();
  loop();
}

// 행동 보내기
function send(a) {
  if (['settle', 'road', 'city'].includes(a.t) && S.phase === 'main') ui.mode = null;
  if (NET.mode === 'client') { netSendAction(a); return; }
  applyAction(MY, a);
  loop();
}

// 방장(또는 혼자 하기)에서 행동 실행. pi = 행동한 사람 자리
function applyAction(pi, a) {
  switch (a.t) {
    case 'settle': return actSettlement(S, pi, a.v);
    case 'road': return actRoad(S, pi, a.e);
    case 'city': return actCity(S, pi, a.v);
    case 'roll': return actRoll(S, pi);
    case 'end': return actEndTurn(S, pi);
    case 'buyDev': return actBuyDev(S, pi);
    case 'dev': return actPlayDev(S, pi, a.type, a.arg);
    case 'revealVP': return actRevealVP(S, pi);
    case 'robber': return actRobber(S, pi, a.tile);
    case 'steal': return actSteal(S, pi, a.victim);
    case 'discard': return actDiscard(S, pi, a.cards || {});
    case 'bank': return actBankTrade(S, pi, a.give, a.get);
    case 'propose': return proposeTrade(pi, a.to, a.give || {}, a.get || {});
    case 'reply': return replyOffer(pi, !!a.yes);
    case 'cancelOffer':
      if (S.offer && S.offer.from === pi) { S.offer = null; log(S, `${pname(S, pi)}: 거래 제안 취소`); return true; }
      return false;
  }
  return false;
}

function cleanRes(o) {
  const r = {};
  for (const k of RES) { const n = Math.floor(+o[k] || 0); if (n > 0) r[k] = n; }
  return r;
}

function proposeTrade(pi, to, give, get) {
  give = cleanRes(give); get = cleanRes(get);
  if (S.cur !== pi || S.phase !== 'main' || S.offer || !S.players[to] || to === pi) return false;
  if (!Object.keys(give).length || !Object.keys(get).length || Object.keys(give).some(r => get[r])) return false;
  if (!hasRes(S.players[pi], give)) return false;
  const t = S.players[to];
  if (t.isBot) {
    if (hasRes(t, get) && botAcceptsTrade(S, to, give, get, pi)) {
      actPlayerTrade(S, pi, to, give, get);
      notify(S, pi, `${t.name}: 좋아요! 거래 성공`);
    } else {
      log(S, `${t.name}: 거래 거절`);
      notify(S, pi, `${t.name}: 거절합니다`);
    }
    return true;
  }
  S.offer = { from: pi, to, give, get };
  log(S, `${pname(S, pi)} → ${t.name}: 🤝 거래 제안`);
  return true;
}

function replyOffer(pi, yes) {
  const o = S.offer;
  if (!o || o.to !== pi) return false;
  S.offer = null;
  const name = pname(S, pi);
  if (yes && actPlayerTrade(S, o.from, o.to, o.give, o.get)) notify(S, o.from, `${name}: 수락! 거래 성공`);
  else { log(S, `${name}: 거래 거절`); notify(S, o.from, `${name}: 거절합니다`); }
  return true;
}

// 방장·혼자 하기: 상태를 보내고, 봇 차례면 진행
function loop() {
  clearTimeout(botTimer);
  if (!S) return;
  if (NET.mode === 'client') { render(); return; }
  netBroadcast();
  render();
  if (S.phase === 'gameover') return;

  if (S.phase === 'discard') {
    let did = false;
    for (const k of Object.keys(S.pendingDiscard)) if (S.players[k].isBot) { botDiscard(S, +k); did = true; }
    if (did) return loop();
    return; // 사람들이 버리기를 기다림
  }
  if (S.offer) {
    const o = S.offer;
    if (S.players[o.to].isBot) { // 받을 사람이 봇(끊긴 사람 포함)이면 바로 답
      replyOffer(o.to, botAcceptsTrade(S, o.to, o.give, o.get, o.from));
      return loop();
    }
    return; // 사람의 답을 기다림
  }

  if (!S.players[S.cur].isBot) ui.pausedRoll = S.rollN; // 사람이 굴린 건 봇이 기다릴 필요 없음
  if (S.players[S.cur].isBot) {
    let delay = S.phase === 'roll' ? SPEED * 1.4 : S.phase === 'setup' ? SPEED * 0.8 : SPEED;
    // 방금 주사위를 굴렸으면 결과를 볼 수 있게 잠깐 멈춤 (봇 속도와 상관없이)
    if (S.rollN && S.rollN !== ui.pausedRoll) { ui.pausedRoll = S.rollN; delay = Math.max(delay, ROLL_PAUSE); }
    botTimer = setTimeout(() => {
      if (botTurn !== S.turn) { botTurn = S.turn; botActs = 0; }
      const ok = ++botActs < 60 && botAct(S, S.cur);
      if (!ok && S.phase === 'main') actEndTurn(S, S.cur);
      loop();
    }, delay);
  }
}

function render() {
  syncMode();
  renderPanel();
  syncModals();
  if (S.rollN && S.rollN !== ui.seenRoll) { ui.seenRoll = S.rollN; ui.rollAt = performance.now(); }
  if (S.toast && S.toast.to === MY && S.toast.n !== ui.lastToast) { ui.lastToast = S.toast.n; showToast(S.toast.text); }
}

function syncMode() {
  if (S.cur !== MY || S.players[MY].isBot) { ui.mode = null; return; }
  if (S.phase === 'setup') ui.mode = S.setupSub;
  else if (S.phase === 'robber') ui.mode = 'robber';
  else if (S.phase === 'roadBuilding') ui.mode = 'road';
  else if (S.phase !== 'main' || S.offer) ui.mode = null;
  else if (ui.mode === 'robber') ui.mode = null;
}

function onPick(kind, id) {
  if (S.cur !== MY) return;
  if (kind === 't') return send({ t: 'robber', tile: id });
  if (kind === 'e') return send({ t: 'road', e: id });
  if (kind === 'v') return send({ t: ui.mode === 'city' ? 'city' : 'settle', v: id });
}

function onPlayDev(type) {
  if (type === 'vp') return send({ t: 'revealVP' });
  if (type === 'plenty') return modalPickRes('풍년: 받을 자원 2장', 2, arg => send({ t: 'dev', type, arg }));
  if (type === 'monopoly') return modalPickRes('독점: 가져올 자원 1종', 1, arg => send({ t: 'dev', type, arg }));
  send({ t: 'dev', type });
}

function toggleMode(m) {
  ui.mode = ui.mode === m ? null : m;
  renderPanel();
}

function playAgain() {
  closeModal();
  if (NET.mode === 'local') startLocal();
  else if (NET.mode === 'host') netBackToLobby();
}

window.addEventListener('load', () => {
  uiInit();
  titleInit();
  $('bRoll').onclick = () => send({ t: 'roll' });
  $('bRoad').onclick = () => toggleMode('road');
  $('bSettle').onclick = () => toggleMode('settlement');
  $('bCity').onclick = () => toggleMode('city');
  $('bDev').onclick = () => send({ t: 'buyDev' });
  $('bTrade').onclick = () => modalTrade('bank');
  $('bEnd').onclick = () => send({ t: 'end' });
});
