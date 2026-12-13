var PUBLIC_URL = 'https://strawberry20141011.github.io/Catan/';
// 옆 패널, 창(모달), 시작 화면·대기실
function esc(t) { return String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function renderPanel() {
  if (!S) return;
  const me = S.players[MY];
  $('players').innerHTML = S.players.map(p => {
    const v = vp(S, p.id);
    const badges = [S.longest === p.id ? '🛣️최장' : '', S.army === p.id ? '⚔️최대' : '', p.away ? '🔌끊김' : ''].filter(Boolean).join(' ');
    return `<div class="pl ${S.cur === p.id ? 'cur' : ''}" style="border-color:${p.color}">
      <div class="nm"><span>${esc(p.name)}${p.id === MY && NET.mode !== 'local' ? ' (나)' : ''}${p.isBot && !p.away ? `<small> · ${LEVEL_KO[p.level] || '보통'}</small>` : ''}</span><span class="vp">${v}점</span></div>
      <div>🂠${handCount(p)} 🃏${p.dev.length} ⚔️${p.knights} 🛣️${p.roadLen}${p.vpShown ? ' ⭐' + p.vpShown : ''}</div>
      <div class="badges">${badges || '&nbsp;'}</div></div>`;
  }).join('');

  // 마지막 주사위는 다음 사람이 굴릴 때까지 누가 굴렸는지와 함께 계속 보여 줌
  const lr = S.lastRoll, d = lr && lr.d, seven = d && d[0] + d[1] === 7;
  $('turnInfo').innerHTML = (d ? `<span class="die ${seven ? 'red' : ''}">${d[0]}</span><span class="die ${seven ? 'red' : ''}">${d[1]}</span>
    <span class="rollby"><b>${d[0] + d[1]}</b><small>${esc(pname(S, lr.who))}</small></span>` : '')
    + `<span>${esc(phaseText())}</span>`;

  $('hand').innerHTML = RES.map(r => `<div class="card ${me.hand[r] ? '' : 'zero'}"><div class="ic">${RES_ICON[r]}</div><div class="n">${me.hand[r]}</div><div style="font-size:11px">${RES_KO[r]}</div></div>`).join('');

  const counts = {};
  for (const c of me.dev) {
    const k = c.type + (c.type === 'vp' || c.turn < S.turn ? '' : '_new');
    counts[k] = (counts[k] || 0) + 1;
  }
  $('devs').innerHTML = Object.keys(counts).map(k => {
    const type = k.replace('_new', ''), fresh = k.endsWith('_new');
    // 승리 점수 카드는 쓰는 카드가 아니라 가지고 있으면 자동으로 1점
    if (type === 'vp') return `<button class="dev vp" data-dev="vp" ${canRevealVP(S, MY) ? '' : 'disabled'} title="${DEV_DESC.vp}">${DEV_ICON.vp} ${DEV_KO.vp}×${counts[k]} 내리기 (+1점)</button>`;
    const can = !fresh && playableDev(S, MY, type) && !S.offer;
    return `<button class="dev ${fresh ? 'new' : ''}" data-dev="${type}" ${can ? '' : 'disabled'} title="${DEV_DESC[type]}">${DEV_ICON[type]} ${DEV_KO[type]}×${counts[k]}${fresh ? ' (다음 턴)' : ''}</button>`;
  }).join('');
  document.querySelectorAll('#devs button').forEach(b => b.onclick = () => onPlayDev(b.dataset.dev));

  const mine = S.cur === MY && !me.isBot;
  const myMain = mine && S.phase === 'main' && !S.offer;
  $('bRoll').disabled = !(mine && S.phase === 'roll');
  $('bRoad').disabled = !(myMain && me.roads > 0 && hasRes(me, COST.road) && validRoads(S, MY).length);
  $('bSettle').disabled = !(myMain && me.settlements > 0 && hasRes(me, COST.settlement) && validSettlements(S, MY).length);
  $('bCity').disabled = !(myMain && me.cities > 0 && hasRes(me, COST.city) && validCities(S, MY).length);
  $('bDev').disabled = !(myMain && S.devDeck.length && hasRes(me, COST.dev));
  $('bTrade').disabled = !myMain;
  $('bEnd').disabled = !myMain;
  for (const [id, m] of [['bRoad', 'road'], ['bSettle', 'settlement'], ['bCity', 'city']]) $(id).classList.toggle('on', ui.mode === m && S.phase === 'main');

  const lg = $('log');
  lg.innerHTML = S.log.map(l => `<div>${esc(typeof l === 'string' ? l : (l.to && l.to.includes(MY) ? l.pm : l.m))}</div>`).join('');
  lg.scrollTop = lg.scrollHeight;
  $('hint').textContent = hintText();
}

function phaseText() {
  if (S.phase === 'gameover') return `${S.players[S.winner].name} 승리!`;
  if (S.offer) return `${pname(S, S.offer.from)} → ${S.offer.all ? '모두' : pname(S, S.offer.to)} 거래 중…`;
  if (S.phase === 'discard') return '카드 버리는 중…';
  return S.cur === MY ? '내 차례' : `${pname(S, S.cur)} 차례…`;
}

function hintText() {
  if (S.phase === 'discard' && !S.pendingDiscard[MY]) return '다른 사람이 카드를 버리는 중…';
  if (S.cur !== MY || S.offer) return '';
  switch (S.phase) {
    case 'setup': return S.setupSub === 'settlement' ? `개척지를 놓을 교차점을 고르세요 (${S.setupIdx < S.players.length ? '1' : '2'}번째)` : '개척지에 붙은 도로를 고르세요';
    case 'roll': return '주사위를 굴리세요';
    case 'robber': return '도둑을 옮길 타일을 고르세요';
    case 'roadBuilding': return `무료 도로를 놓으세요 (${S.freeRoads}개 남음)`;
    case 'main':
      if (ui.mode === 'road') return '도로 놓을 자리를 고르세요';
      if (ui.mode === 'settlement') return '개척지 놓을 자리를 고르세요';
      if (ui.mode === 'city') return '도시로 바꿀 개척지를 고르세요';
  }
  return '';
}

function showToast(text) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), 2600);
}

// ---------- 창 ----------
var FORCED_MODALS = ['discard', 'offer', 'waiting', 'steal', 'gameover'];

function openModal(html, key) { $('modalBox').innerHTML = html; $('modal').classList.remove('hidden'); ui.modalKey = key || 'misc'; }
function closeModal() { $('modal').classList.add('hidden'); $('modalBox').innerHTML = ''; ui.modalKey = null; }
function modalOpen() { return !$('modal').classList.contains('hidden'); }

// 상태에 따라 꼭 떠야 하는 창
function requiredModal() {
  if (S.phase === 'gameover') return 'gameover';
  if (S.players[MY].isBot) return null;
  if (S.phase === 'discard' && S.pendingDiscard[MY]) return 'discard';
  if (S.offer && offerTo(S.offer, MY)) return 'offer';
  if (S.offer && S.offer.from === MY && (S.offer.all || !S.players[S.offer.to].isBot)) return 'waiting';
  if (S.phase === 'steal' && S.cur === MY) return 'steal';
  return null;
}

function syncModals() {
  const need = requiredModal();
  if (need) {
    const key = need === 'waiting' && S.offer.all ? 'waiting' + S.offer.all.join() : need;
    if (ui.modalKey !== need || ui.waitKey !== key) { ui.waitKey = key; ({ gameover: modalGameOver, discard: modalDiscard, offer: modalOffer, waiting: modalWaiting, steal: modalSteal })[need](); }
    return;
  }
  const wasWaiting = ui.modalKey === 'waiting';
  if (FORCED_MODALS.includes(ui.modalKey)) closeModal();
  const myMain = S.cur === MY && S.phase === 'main' && !S.offer;
  if (wasWaiting && myMain) { modalTrade('player'); return; } // 답이 오면 거래 창으로 돌아와 결과를 보여 줌
  if (ui.modalKey === 'trade') {
    if (!myMain) closeModal();
    else if (ui.tradeDirty) { ui.tradeDirty = false; modalTrade(ui.tradeTab); }
  }
  if (ui.modalKey === 'pick' && !myMain && S.phase !== 'roll') closeModal();
}

function counterGrid(id, vals, max) {
  return `<div class="cnt" id="${id}">` + RES.map(r => `<div><div class="ic">${RES_ICON[r]}</div>
    <div class="v" data-v="${r}">${vals[r] || 0}</div>
    <button data-r="${r}" data-d="-1">−</button><button data-r="${r}" data-d="1">+</button>
    ${max ? `<div style="font-size:11px">가진 것 ${max[r]}</div>` : ''}</div>`).join('') + `</div>`;
}
function bindCounter(id, vals, maxFn, onChange) {
  document.querySelectorAll(`#${id} button`).forEach(b => b.onclick = () => {
    const r = b.dataset.r, n = (vals[r] || 0) + (+b.dataset.d);
    if (n < 0 || n > maxFn(r)) return;
    vals[r] = n;
    document.querySelector(`#${id} [data-v="${r}"]`).textContent = n;
    onChange && onChange();
  });
}

function modalDiscard() {
  const me = S.players[MY], need = S.pendingDiscard[MY], vals = {};
  openModal(`<h2>카드 ${need}장을 버리세요</h2><div>7이 나왔고 카드가 8장 이상입니다.</div>
    ${counterGrid('dc', vals, me.hand)}<div class="msg" id="dmsg"></div>
    <div class="btns"><button class="primary" id="dok" disabled>버리기</button></div>`, 'discard');
  const upd = () => {
    const t = RES.reduce((a, r) => a + (vals[r] || 0), 0);
    $('dmsg').textContent = `${t} / ${need}장`;
    $('dok').disabled = t !== need;
  };
  bindCounter('dc', vals, r => me.hand[r], upd); upd();
  $('dok').onclick = () => { $('dok').disabled = true; send({ t: 'discard', cards: vals }); };
}

function modalPickRes(title, count, onDone) {
  const picks = [];
  openModal(`<h2>${title}</h2><div class="pick" id="pk">${RES.map(r => `<button data-r="${r}">${RES_ICON[r]} ${RES_KO[r]}</button>`).join('')}</div>
    <div class="msg" id="pmsg"></div>
    <div class="btns"><button id="pcancel">취소</button><button class="primary" id="pok" disabled>확인</button></div>`, 'pick');
  const upd = () => { $('pmsg').textContent = picks.map(r => RES_ICON[r] + RES_KO[r]).join(' + '); $('pok').disabled = picks.length !== count; };
  document.querySelectorAll('#pk button').forEach(b => b.onclick = () => {
    if (picks.length >= count) picks.shift();
    picks.push(b.dataset.r); upd();
  });
  $('pcancel').onclick = closeModal;
  $('pok').onclick = () => { closeModal(); onDone(count === 1 ? picks[0] : picks); };
}

function modalSteal() {
  openModal(`<h2>누구에게서 훔칠까요?</h2><div class="pick">${S.victims.map(v => `<button data-v="${v}" style="border-left:6px solid ${S.players[v].color}">${esc(S.players[v].name)} (🂠${handCount(S.players[v])})</button>`).join('')}</div>`, 'steal');
  document.querySelectorAll('#modalBox [data-v]').forEach(b => b.onclick = () => send({ t: 'steal', victim: +b.dataset.v }));
}

function modalOffer() {
  const o = S.offer, from = S.players[o.from], me = S.players[MY];
  const can = hasRes(me, o.get);
  openModal(`<h2>🤝 ${esc(from.name)}의 거래 제안${o.all ? ' (모두에게)' : ''}</h2>
    <div class="lbl">내가 받는 것</div><div style="font-size:22px">${resText(o.give)}</div>
    <div class="lbl">내가 주는 것</div><div style="font-size:22px">${resText(o.get)}</div>
    <div class="msg">${can ? '' : '줄 자원이 없습니다'}</div>
    <div class="btns"><button id="ono">거절</button><button class="primary" id="oyes" ${can ? '' : 'disabled'}>수락</button></div>`, 'offer');
  $('ono').onclick = () => send({ t: 'reply', yes: false });
  $('oyes').onclick = () => send({ t: 'reply', yes: true });
}

function modalWaiting() {
  const o = S.offer;
  const who = o.all ? o.all.map(i => pname(S, i)).join(', ') : pname(S, o.to);
  openModal(`<h2>🤝 ${esc(who)}의 답을 기다리는 중…</h2>${o.all ? '<div>먼저 수락한 사람과 거래합니다</div>' : ''}
    <div class="lbl">내가 주는 것</div><div style="font-size:22px">${resText(o.give)}</div>
    <div class="lbl">내가 받는 것</div><div style="font-size:22px">${resText(o.get)}</div>
    <div class="btns"><button id="wcancel">제안 취소</button></div>`, 'waiting');
  $('wcancel').onclick = () => send({ t: 'cancelOffer' });
}

function modalTrade(tab) {
  tab = tab || 'bank';
  ui.tradeTab = tab;
  const me = S.players[MY];
  const tabs = `<div class="pick"><button data-tab="bank" class="${tab === 'bank' ? 'on' : ''}">🏦 은행·항구</button><button data-tab="player" class="${tab === 'player' ? 'on' : ''}">🤝 다른 사람과 거래</button></div>`;
  if (tab === 'bank') {
    let give = null, get = null;
    openModal(`<h2>거래</h2>${tabs}
      <div class="lbl">줄 자원 (비율)</div><div class="pick" id="tg">${RES.map(r => { const k = ratio(S, MY, r); return `<button data-r="${r}" ${me.hand[r] >= k ? '' : 'disabled'}>${RES_ICON[r]} ${k}:1 <small>(${me.hand[r]})</small></button>`; }).join('')}</div>
      <div class="lbl">받을 자원</div><div class="pick" id="tr">${RES.map(r => `<button data-r="${r}" ${S.bank[r] ? '' : 'disabled'}>${RES_ICON[r]} ${RES_KO[r]}</button>`).join('')}</div>
      <div class="msg" id="tmsg"></div>
      <div class="btns"><button id="tclose">닫기</button><button class="primary" id="tok" disabled>거래하기</button></div>`, 'trade');
    const upd = () => {
      document.querySelectorAll('#tg button').forEach(b => b.classList.toggle('on', b.dataset.r === give));
      document.querySelectorAll('#tr button').forEach(b => b.classList.toggle('on', b.dataset.r === get));
      $('tok').disabled = !(give && get && give !== get);
      $('tmsg').textContent = give && get ? `${RES_ICON[give]}×${ratio(S, MY, give)} → ${RES_ICON[get]}×1` : '';
    };
    document.querySelectorAll('#tg button').forEach(b => b.onclick = () => { give = b.dataset.r; upd(); });
    document.querySelectorAll('#tr button').forEach(b => b.onclick = () => { get = b.dataset.r; upd(); });
    $('tok').onclick = () => { ui.tradeDirty = true; $('tok').disabled = true; send({ t: 'bank', give, get }); };
  } else {
    const others = S.players.filter(p => p.id !== MY);
    if (ui.tradeWho === null || !others.some(p => p.id === ui.tradeWho)) ui.tradeWho = others[0].id;
    // 거절당해도 고른 자원이 그대로 남음 (가진 것보다 많으면 줄임)
    if (ui.tradeTurn !== S.turn) { ui.tradeTurn = S.turn; ui.tradeGive = {}; ui.tradeGet = {}; }
    const give = ui.tradeGive, get = ui.tradeGet;
    for (const r of RES) if ((give[r] || 0) > me.hand[r]) give[r] = me.hand[r];
    const tr = S.tradeRes && S.tradeRes.turn === S.turn ? S.tradeRes.list : [];
    const resHtml = tr.length ? `<div class="lbl">이번 턴 거래 결과</div><div class="tres">${tr.slice().reverse().map(x =>
      `<div class="${x.ok ? 'ok' : 'no'}">${x.ok ? '✅' : '❌'} ${esc(pname(S, x.to))} · ${x.txt} · ${x.ok ? '성공' : '거절합니다'}</div>`).join('')}</div>` : '';
    openModal(`<h2>거래</h2>${tabs}
      <div class="lbl">상대</div><div class="pick" id="tw">${others.map(p => `<button data-w="${p.id}" style="border-left:6px solid ${p.color}">${p.isBot ? '🤖' : '🙂'} ${esc(p.name)} (🂠${handCount(p)})</button>`).join('')}</div>
      <div class="lbl">내가 주는 것</div>${counterGrid('tgv', give, me.hand)}
      <div class="lbl">내가 받는 것</div>${counterGrid('tgt', get)}
      <div class="msg" id="tmsg"></div>${resHtml}
      <div class="btns"><button id="tclose">닫기</button><button id="treset">초기화</button>${others.length > 1 ? '<button id="tall">🤝 모두에게</button>' : ''}<button class="primary" id="tok">제안하기</button></div>`, 'trade');
    const upd = () => document.querySelectorAll('#tw button').forEach(b => b.classList.toggle('on', +b.dataset.w === ui.tradeWho));
    document.querySelectorAll('#tw button').forEach(b => b.onclick = () => { ui.tradeWho = +b.dataset.w; upd(); });
    bindCounter('tgv', give, r => me.hand[r]);
    bindCounter('tgt', get, () => 7);
    upd();
    const go = all => {
      const g = {}, t = {};
      for (const r of RES) { if (give[r]) g[r] = give[r]; if (get[r]) t[r] = get[r]; }
      if (!Object.keys(g).length || !Object.keys(t).length) { $('tmsg').textContent = '주는 것과 받는 것을 둘 다 고르세요'; return; }
      if (Object.keys(g).some(r => t[r])) { $('tmsg').textContent = '같은 자원을 주고받을 수 없습니다'; return; }
      ui.tradeDirty = true;
      $('tok').disabled = true; if ($('tall')) $('tall').disabled = true;
      send(all ? { t: 'proposeAll', give: g, get: t } : { t: 'propose', to: ui.tradeWho, give: g, get: t });
    };
    $('tok').onclick = () => go(false);
    if ($('tall')) $('tall').onclick = () => go(true);
    $('treset').onclick = () => { ui.tradeGive = {}; ui.tradeGet = {}; modalTrade('player'); };
  }
  document.querySelectorAll('#modalBox [data-tab]').forEach(b => b.onclick = () => modalTrade(b.dataset.tab));
  $('tclose').onclick = () => { closeModal(); render(); };
}

function modalGameOver() {
  const rows = S.players.slice().sort((a, b) => vp(S, b.id) - vp(S, a.id)).map(p =>
    `<tr><td style="color:${p.color === '#f2f2f2' ? '#777' : p.color};font-weight:700">${esc(p.name)}</td><td>${vp(S, p.id)}점</td><td>⭐내림 ${p.vpShown || 0} · 안 내림 ${p.dev.filter(d => d.type === 'vp').length}</td></tr>`).join('');
  const again = NET.mode === 'client' ? '<div>방장이 다시 시작하면 대기실로 돌아갑니다.</div>' : '<button class="primary" id="again">다시 하기</button>';
  openModal(`<h2>🏆 ${esc(S.players[S.winner].name)} 승리!</h2>
    <table style="width:100%;font-size:17px">${rows}</table>
    <div class="btns">${again}</div>`, 'gameover');
  if ($('again')) $('again').onclick = playAgain;
}

// ---------- 시작 화면·대기실 ----------
function showScreen(name) {
  $('title').classList.toggle('hidden', name !== 'title');
  $('lobby').classList.toggle('hidden', name !== 'lobby');
}
function titleMsg(t) { $('titleMsg').textContent = t; if ($('joinMsg')) $('joinMsg').textContent = t; }
function lobbyMsg(t) { $('lobbyMsg').textContent = t; }

function titleInit() {
  try { $('nameIn').value = localStorage.getItem('settlersName') || ''; } catch (e) { }
  const saveName = () => { try { localStorage.setItem('settlersName', $('nameIn').value); } catch (e) { } return $('nameIn').value; };
  document.querySelectorAll('[data-speed]').forEach(b => b.onclick = () => {
    SPEED = +b.dataset.speed;
    document.querySelectorAll('[data-speed]').forEach(x => x.classList.toggle('on', x === b));
  });
  try { const l = JSON.parse(localStorage.getItem('settlersLevels')); if (Array.isArray(l) && l.length === 3) LOCAL_LEVELS = l; } catch (e) { }
  const drawLevels = () => {
    $('botLevels').innerHTML = LOCAL_LEVELS.map((cur, i) => `<div class="row"><span style="width:44px">봇 ${i + 1}</span>${['easy', 'normal', 'hard'].map(v =>
      `<button data-bot="${i}" data-lv="${v}" class="${cur === v ? 'on' : ''}">${LEVEL_KO[v]}</button>`).join('')}</div>`).join('');
    document.querySelectorAll('[data-bot]').forEach(b => b.onclick = () => {
      LOCAL_LEVELS[+b.dataset.bot] = b.dataset.lv;
      try { localStorage.setItem('settlersLevels', JSON.stringify(LOCAL_LEVELS)); } catch (e) { }
      drawLevels();
    });
  };
  drawLevels();
  $('localBtn').onclick = startLocal;
  $('hostBtn').onclick = () => netHost(saveName());
  $('joinBtn').onclick = () => netJoin(saveName(), $('codeIn').value);
  $('codeIn').addEventListener('keydown', e => { if (e.key === 'Enter') $('joinBtn').click(); });
  $('lobbyStart').onclick = hostStart;
  $('lobbyLeave').onclick = () => location.reload();
  // 주소에 #방코드 가 있으면 미리 채움
  // 초대 주소(#방코드)로 들어오면 들어가기 화면만 크게 보여 줌
  const h = location.hash.replace('#', '').toUpperCase();
  if (/^[A-Z0-9]{4}$/.test(h)) {
    $('codeIn').value = h;
    $('title').classList.add('invited');
    $('inviteBox').classList.remove('hidden');
    $('inviteBox').innerHTML = `🎉 <b>${h}</b> 방에 초대받았어요!<br>이름을 넣고 <b>방 들어가기</b>를 누르세요`;
    $('inviteBack').classList.remove('hidden');
    setTimeout(() => $('nameIn').focus(), 100);
  }
  $('inviteBack').onclick = e => {
    e.preventDefault();
    history.replaceState(null, '', location.pathname);
    $('title').classList.remove('invited');
    $('inviteBox').classList.add('hidden'); $('inviteBack').classList.add('hidden');
  };
  $('nameIn').addEventListener('keydown', e => { if (e.key === 'Enter' && $('title').classList.contains('invited')) $('joinBtn').click(); });
}

function renderLobby() {
  if (!NET.seats) return;
  $('lobbyCode').textContent = NET.code;
  const host = NET.mode === 'host';
  $('lobbySeats').innerHTML = NET.seats.map((s, i) => {
    let body;
    if (s.kind === 'human') body = `🙂 ${esc(s.name)}${i === 0 ? ' <small>(방장)</small>' : ''}${(host ? s.me : s.name === NET.myName) ? ' <small>(나)</small>' : ''}`;
    else if (host) body = `<span class="lv">${['empty', 'easy', 'normal', 'hard'].map(v => {
      const on = v === 'empty' ? s.kind === 'empty' : s.kind === 'bot' && s.level === v;
      return `<button data-seat="${i}" data-lv="${v}" class="${on ? 'on' : ''}">${v === 'empty' ? '비움' : '🤖 ' + LEVEL_KO[v]}</button>`;
    }).join('')}</span>`;
    else body = s.kind === 'bot' ? `🤖 봇 · ${LEVEL_KO[s.level] || '보통'}` : '— 비움 (친구를 기다리는 중)';
    return `<div class="seat" style="border-color:${PLAYER_COLORS[i]}"><b>${i + 1}</b> ${body}</div>`;
  }).join('');
  document.querySelectorAll('[data-seat]').forEach(b => b.onclick = () => hostSetSeat(+b.dataset.seat, b.dataset.lv));
  $('lobbyStart').classList.toggle('hidden', !host);
  $('lobbyWait').classList.toggle('hidden', host);
  // 내 컴퓨터(localhost)에서 열었어도 친구에게는 인터넷 주소를 보냄
  const base = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? PUBLIC_URL : location.href.split('#')[0];
  const link = base + '#' + NET.code;
  $('lobbyLink').value = link;
  $('lobbyLink').onclick = () => $('lobbyLink').select();
  $('lobbyCopy').onclick = () => copyText(link);
  // 휴대폰: 공유 창으로 카톡 등에 바로 보내기
  $('lobbyShare').classList.toggle('hidden', !navigator.share);
  $('lobbyShare').onclick = () => navigator.share({ title: '섬의 개척자', text: `섬의 개척자 같이 하자! 방 코드 ${NET.code}`, url: link }).catch(() => { });
}

// 복사: 클립보드 → 옛날 방식 → 직접 복사 안내 순서로 시도
function copyText(text) {
  const ok = () => showToast('초대 주소를 복사했어요');
  const old = () => {
    const box = $('lobbyLink');
    box.focus(); box.select(); box.setSelectionRange(0, text.length);
    let done = false;
    try { done = document.execCommand('copy'); } catch (e) { }
    if (done) ok();
    else showToast('주소를 길게 눌러(또는 Ctrl+C) 직접 복사하세요');
  };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(ok, old);
  else old();
}
