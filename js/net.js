// 온라인 대전: PeerJS로 브라우저끼리 직접 연결
// 방장 브라우저가 게임을 진행하고, 친구는 행동만 보내고 상태를 받는다
var NET = {
  mode: 'local',      // local | host | client
  peer: null, code: '', myName: '',
  seats: null,        // 대기실 자리 4개: { kind: human|bot|empty, name, conn }
  conns: {},          // 방장: 친구 peer id → 연결
  seatOf: {},         // 방장: 친구 peer id → 게임 자리
  host: null,         // 친구: 방장 연결
  lastSeen: {},       // 방장: 친구별 마지막 신호 시각
  idle: {},           // 방장: 신호가 끊겨 봇으로 바뀐 친구 peer id → 자리
  hostSeen: 0         // 친구: 방장 마지막 신호 시각
};
var NET_TIMEOUT = 15000;

// 2초마다 신호를 주고받아 끊김을 알아챔 (탭을 닫으면 close 이벤트가 안 오는 경우가 있음)
setInterval(() => {
  const now = Date.now();
  if (NET.mode === 'host') {
    for (const [pid, c] of Object.entries(NET.conns)) {
      if (c.open) c.send({ type: 'ping' });
      if (NET.idle[pid] === undefined && now - (NET.lastSeen[pid] || now) > NET_TIMEOUT) hostIdle(pid);
    }
  } else if (NET.mode === 'client' && NET.host && NET.host.open) {
    NET.host.send({ type: 'ping' });
    if (NET.hostSeen && now - NET.hostSeen > NET_TIMEOUT && !NET.lost) {
      NET.lost = true;
      showToast('방장과 연결이 불안정해요…');
    }
  }
}, 2000);
var PEER_PREFIX = 'island-settlers-kr-';

function genCode() {
  const ch = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c = '';
  for (let i = 0; i < 4; i++) c += ch[Math.floor(Math.random() * ch.length)];
  return c;
}

function cleanName(n) {
  n = String(n || '').trim().slice(0, 8);
  return n || '플레이어';
}

function peerErrorText(e) {
  if (e.type === 'peer-unavailable') return '방을 찾을 수 없어요. 방 코드를 확인하세요.';
  if (e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error') return '연결 서버에 접속할 수 없어요. 인터넷을 확인하세요.';
  if (e.type === 'browser-incompatible') return '이 브라우저는 온라인 대전을 지원하지 않아요.';
  return '연결 오류: ' + e.type;
}

// ---------- 방장 ----------
function netHost(name) {
  if (typeof Peer === 'undefined') return titleMsg('연결 프로그램을 불러오지 못했어요. 인터넷을 확인하세요.');
  NET.mode = 'host'; NET.myName = cleanName(name);
  NET.seats = [{ kind: 'human', name: NET.myName, me: true }, { kind: 'bot', level: 'normal' }, { kind: 'bot', level: 'normal' }, { kind: 'bot', level: 'normal' }];
  titleMsg('방을 만드는 중…');
  const tryOpen = () => {
    NET.code = genCode();
    const peer = new Peer(PEER_PREFIX + NET.code);
    peer.on('open', () => { NET.peer = peer; lobbyChanged(); showScreen('lobby'); titleMsg(''); });
    peer.on('connection', conn => {
      conn.on('data', d => hostOnData(conn, d));
      conn.on('close', () => hostOnClose(conn));
    });
    peer.on('error', e => {
      if (e.type === 'unavailable-id') { peer.destroy(); tryOpen(); return; }
      if (e.type === 'peer-unavailable') return;
      titleMsg(peerErrorText(e)); lobbyMsg(peerErrorText(e));
    });
    peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { } });
  };
  tryOpen();
}

function hostOnData(conn, raw) {
  let d = raw;
  if (typeof raw === 'string') { try { d = JSON.parse(raw); } catch (e) { return; } }
  NET.lastSeen[conn.peer] = Date.now();
  if (NET.idle[conn.peer] !== undefined) hostBack(conn.peer);
  if (d.type === 'ping') return;
  if (d.type === 'join') {
    const name = cleanName(d.name);
    if (!S) {
      if (NET.seats.some(s => s.kind === 'human' && s.name === name)) return reject(conn, '같은 이름이 이미 있어요. 다른 이름을 쓰세요.');
      const idx = NET.seats.findIndex((s, i) => i > 0 && s.kind !== 'human');
      if (idx < 0) return reject(conn, '방이 꽉 찼어요.');
      NET.seats[idx] = { kind: 'human', name, conn: conn.peer };
      NET.lastSeen[conn.peer] = Date.now();
      NET.conns[conn.peer] = conn;
      lobbyChanged();
    } else {
      // 게임 중: 끊겼던 사람이 같은 이름으로 돌아오면 자리를 돌려줌
      const p = S.players.find(x => x.away && x.name === name);
      if (!p) return reject(conn, '게임이 이미 시작됐어요.');
      for (const [pid, si] of Object.entries(NET.seatOf)) if (si === p.id) { delete NET.seatOf[pid]; delete NET.idle[pid]; try { NET.conns[pid].close(); } catch (e) { } delete NET.conns[pid]; }
      p.isBot = false; p.away = false;
      NET.conns[conn.peer] = conn; NET.seatOf[conn.peer] = p.id;
      const seat = NET.seats.find(s => s.name === name);
      if (seat) { seat.kind = 'human'; seat.conn = conn.peer; }
      log(S, `🔌 ${p.name} 다시 접속!`);
      loop();
    }
  } else if (d.type === 'act') {
    const pi = NET.seatOf[conn.peer];
    if (!S || pi === undefined || S.players[pi].isBot) return;
    if (applyAction(pi, d.a || {})) loop();
    else netSendState(conn, pi);
  }
}

// 신호가 끊긴 친구: 게임 중이면 봇이 대신함 (연결은 남겨 두고, 신호가 다시 오면 돌려줌)
function hostIdle(pid) {
  if (!S) { const c = NET.conns[pid]; if (c) { try { c.close(); } catch (e) { } hostOnClose(c); } return; }
  const pi = NET.seatOf[pid];
  if (pi === undefined) return;
  NET.idle[pid] = pi;
  if (S.phase === 'gameover') return;
  const p = S.players[pi];
  p.isBot = true; p.away = true;
  log(S, `🔌 ${p.name} 응답 없음 → 돌아올 때까지 봇이 대신합니다`);
  loop();
}

function hostBack(pid) {
  const pi = NET.idle[pid];
  delete NET.idle[pid];
  if (!S || NET.seatOf[pid] !== pi) return;
  const p = S.players[pi];
  if (!p.away) return;
  p.isBot = false; p.away = false;
  log(S, `🔌 ${p.name} 다시 연결됨!`);
  loop();
}

function reject(conn, msg) {
  conn.send({ type: 'reject', msg });
  setTimeout(() => conn.close(), 500);
}

function hostOnClose(conn) {
  if (!NET.conns[conn.peer]) return;
  delete NET.conns[conn.peer];
  const seat = NET.seats.find(s => s.conn === conn.peer);
  if (!S) {
    if (seat) { seat.kind = 'bot'; seat.level = 'normal'; delete seat.name; delete seat.conn; }
    lobbyChanged();
    return;
  }
  if (seat) seat.conn = null;
  const pi = NET.seatOf[conn.peer];
  const wasIdle = NET.idle[conn.peer] !== undefined;
  delete NET.seatOf[conn.peer]; delete NET.idle[conn.peer];
  if (pi !== undefined && !wasIdle && S.phase !== 'gameover') {
    const p = S.players[pi];
    p.isBot = true; p.away = true;
    log(S, `🔌 ${p.name} 연결 끊김 → 돌아올 때까지 봇이 대신합니다`);
    loop();
  }
}

function lobbySeatsPublic() {
  return NET.seats.map(s => ({ kind: s.kind, name: s.name || '', me: !!s.me, level: s.level || 'normal' }));
}

function lobbyChanged() {
  const msg = { type: 'lobby', code: NET.code, seats: lobbySeatsPublic() };
  for (const c of Object.values(NET.conns)) if (c.open) c.send(msg);
  renderLobby();
}

// 빈자리 설정: empty(비움) 또는 봇 레벨(easy/normal/hard)
function hostSetSeat(i, v) {
  const s = NET.seats[i];
  if (NET.mode !== 'host' || S || i === 0 || s.kind === 'human') return;
  if (v === 'empty') s.kind = 'empty';
  else { s.kind = 'bot'; s.level = v; }
  lobbyChanged();
}

function hostStart() {
  const list = NET.seats.filter(s => s.kind !== 'empty');
  if (list.length < 2) return lobbyMsg('2명 이상(봇 포함)이어야 시작할 수 있어요.');
  let k = 1;
  const players = list.map(s => s.kind === 'bot' ? { name: '봇 ' + (k++), isBot: true, level: s.level || 'normal' } : { name: s.name, isBot: false });
  NET.seatOf = {};
  list.forEach((s, i) => { if (s.conn) NET.seatOf[s.conn] = i; if (s.me) MY = i; });
  beginGame(players);
}

function netBackToLobby() {
  S = null; clearTimeout(botTimer);
  for (const s of NET.seats) if (s.kind === 'human' && !s.me && !s.conn) { s.kind = 'bot'; s.level = 'normal'; delete s.name; }
  showScreen('lobby');
  lobbyChanged();
}

function stateJSON() {
  return JSON.stringify(S, (k, v) => k === 'rnd' ? undefined : v);
}

function netSendState(conn, you, json) {
  if (conn.open) conn.send({ type: 'state', s: json || stateJSON(), you });
}

function netBroadcast() {
  if (NET.mode !== 'host' || !S) return;
  const json = stateJSON();
  for (const [pid, c] of Object.entries(NET.conns)) {
    if (NET.seatOf[pid] !== undefined) netSendState(c, NET.seatOf[pid], json);
  }
}

// ---------- 친구 ----------
function netJoin(name, code) {
  if (typeof Peer === 'undefined') return titleMsg('연결 프로그램을 불러오지 못했어요. 인터넷을 확인하세요.');
  code = String(code || '').trim().toUpperCase();
  if (code.length !== 4) return titleMsg('방 코드 4글자를 넣으세요.');
  NET.mode = 'client'; NET.myName = cleanName(name); NET.code = code;
  titleMsg('방에 들어가는 중…');
  const peer = new Peer();
  NET.peer = peer;
  peer.on('open', () => {
    const conn = peer.connect(PEER_PREFIX + code, { reliable: true });
    NET.host = conn;
    conn.on('open', () => conn.send({ type: 'join', name: NET.myName }));
    conn.on('data', clientOnData);
    conn.on('close', () => {
      if (NET.rejected) return;
      S = null; closeModal(); showScreen('title');
      titleMsg('방장과 연결이 끊겼어요. 같은 이름으로 다시 들어가면 자리를 이어받을 수 있어요.');
    });
  });
  peer.on('error', e => { titleMsg(peerErrorText(e)); });
}

function clientOnData(d) {
  NET.hostSeen = Date.now();
  if (NET.lost) { NET.lost = false; showToast('다시 연결됐어요'); }
  if (d.type === 'ping') return;
  if (d.type === 'reject') { NET.rejected = true; showScreen('title'); titleMsg(d.msg); try { NET.peer.destroy(); } catch (e) { } return; }
  if (d.type === 'lobby') {
    NET.seats = d.seats; NET.code = d.code;
    if (S) { S = null; closeModal(); }
    showScreen('lobby'); renderLobby(); titleMsg('');
    return;
  }
  if (d.type === 'state') {
    const first = !S;
    S = JSON.parse(d.s);
    S.rnd = Math.random;
    MY = d.you;
    if (first) { showScreen(null); closeModal(); resize(); titleMsg(''); }
    render();
  }
}

function netSendAction(a) {
  if (NET.host && NET.host.open) NET.host.send({ type: 'act', a });
}
