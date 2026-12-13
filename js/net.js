// 온라인 대전: 공개 중계 서버(MQTT, 웹소켓)를 거쳐 메시지를 주고받음
// 휴대폰 데이터·회사 와이파이처럼 브라우저끼리 직접 연결이 안 되는 망에서도 됨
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
  hostSeen: 0,        // 친구: 방장 마지막 신호 시각
  lastN: {},          // 방장: 친구별 마지막 메시지 번호
  seq: 0              // 친구: 보낸 메시지 번호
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
    if (NET.hostSeen && now - NET.hostSeen > 45000) {
      NET.host.open = false; NET.mode = 'local';
      try { NET.peer.end(true); } catch (e) { }
      S = null; closeModal(); showScreen('title');
      titleMsg('방장과 연결이 끊겼어요. 같은 이름으로 다시 들어가면 자리를 이어받을 수 있어요.');
    }
  }
}, 2000);
var MQTT_URLS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
var TOPIC = 'island-settlers-kr/v2/';

// 중계 서버 연결. 방 코드 첫 글자로 서버를 정해 방장과 친구가 같은 서버를 씀
function mqConnect(url, onReady, onFail) {
  if (typeof mqtt === 'undefined') return onFail('연결 프로그램을 불러오지 못했어요. 인터넷을 확인하세요.');
  const id = 'is' + Math.random().toString(36).slice(2, 10);
  let ready = false;
  const cli = mqtt.connect(url, { clientId: id, clean: true, connectTimeout: 8000, reconnectPeriod: 2000, keepalive: 30 });
  cli.on('connect', () => { if (!ready) { ready = true; onReady(cli, id); } });
  cli.on('message', (topic, buf) => {
    let d; try { d = JSON.parse(buf.toString()); } catch (e) { return; }
    if (cli._onMsg) cli._onMsg(topic, d);
  });
  setTimeout(() => { if (!ready) { try { cli.end(true); } catch (e) { } onFail('연결 서버에 접속할 수 없어요. 인터넷을 확인하세요.'); } }, 10000);
  return cli;
}

function serverFor(code) { return MQTT_URLS['ABCDEFGHJKLMNPQR'.includes(code[0]) ? 0 : 1]; }

// server: 0이면 첫 글자 A~R(첫 번째 서버), 1이면 S~9(두 번째 서버)
function genCode(server) {
  const ch = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const first = server ? 'STUVWXYZ23456789' : 'ABCDEFGHJKLMNPQR';
  let c = first[Math.floor(Math.random() * first.length)];
  for (let i = 0; i < 3; i++) c += ch[Math.floor(Math.random() * ch.length)];
  return c;
}

function cleanName(n) {
  n = String(n || '').trim().slice(0, 8);
  return n || '플레이어';
}


// ---------- 방장 ----------
function netHost(name) {
  NET.mode = 'host'; NET.myName = cleanName(name);
  NET.seats = [{ kind: 'human', name: NET.myName, me: true }, { kind: 'bot', level: 'normal' }, { kind: 'bot', level: 'normal' }, { kind: 'bot', level: 'normal' }];
  titleMsg('방을 만드는 중…');
  const tryOpen = (tries) => {
    NET.code = genCode(tries);
    mqConnect(serverFor(NET.code), (cli) => {
      NET.peer = cli;
      const up = TOPIC + NET.code + '/up';
      cli._onMsg = (topic, d) => {
        if (topic !== up || !d.from) return;
        // 같은 메시지가 두 번 오면 무시 (중계 서버가 다시 보낼 때)
        if (d.n) { if (d.n <= (NET.lastN[d.from] || 0)) return; NET.lastN[d.from] = d.n; }
        let conn = NET.conns[d.from];
        if (!conn) {
          if (d.type !== 'join') return;
          conn = hostConn(cli, d.from);
        }
        if (d.type === 'bye') return hostOnClose(conn);
        hostOnData(conn, d);
      };
      cli.subscribe(up, { qos: 1 }, err => {
        if (err) return titleMsg('방을 만들지 못했어요. 다시 눌러 주세요.');
        lobbyChanged(); showScreen('lobby'); titleMsg('');
      });
    }, msg => {
      if (tries < 1) tryOpen(tries + 1); // 다른 서버로 한 번 더
      else titleMsg(msg);
    });
  };
  tryOpen(0);
}

// 친구 한 명과의 연결 (중계 서버의 그 친구 전용 주소로 보냄)
function hostConn(cli, id) {
  const topic = TOPIC + NET.code + '/down/' + id;
  return {
    peer: id, open: true,
    send(m) { if (this.open) cli.publish(topic, JSON.stringify(m), { qos: 1 }); },
    close() { this.open = false; }
  };
}

function hostOnData(conn, d) {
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
  code = String(code || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{4}$/.test(code)) return titleMsg('방 코드 4글자를 넣으세요.');
  NET.mode = 'client'; NET.myName = cleanName(name); NET.code = code; NET.rejected = false; NET.hostSeen = 0; NET.lost = false;
  titleMsg('방에 들어가는 중…');
  mqConnect(serverFor(code), (cli, id) => {
    NET.peer = cli;
    const up = TOPIC + code + '/up', down = TOPIC + code + '/down/' + id;
    NET.host = { open: true, send(m) { m.from = id; m.n = ++NET.seq; cli.publish(up, JSON.stringify(m), { qos: 1 }); } };
    cli._onMsg = (topic, d) => { if (topic === down) clientOnData(d); };
    cli.subscribe(down, { qos: 1 }, () => NET.host.send({ type: 'join', name: NET.myName }));
    // 방장이 답이 없으면 방이 없는 것
    setTimeout(() => {
      if (NET.hostSeen || NET.rejected) return;
      NET.host.open = false; try { cli.end(true); } catch (e) { }
      NET.mode = 'local';
      titleMsg('방을 찾을 수 없어요. 방 코드를 확인하고, 방장이 대기실 화면에 있는지 확인하세요.');
    }, 9000);
  }, msg => { NET.mode = 'local'; titleMsg(msg); });
}

// 창을 닫으면 방장에게 바로 알림
window.addEventListener('pagehide', () => {
  if (NET.mode === 'client' && NET.host && NET.host.open) NET.host.send({ type: 'bye' });
});

function clientOnData(d) {
  NET.hostSeen = Date.now();
  if (NET.lost) { NET.lost = false; showToast('다시 연결됐어요'); }
  if (d.type === 'ping') return;
  if (d.type === 'reject') { NET.rejected = true; NET.host.open = false; NET.mode = 'local'; showScreen('title'); titleMsg(d.msg); try { NET.peer.end(true); } catch (e) { } return; }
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
