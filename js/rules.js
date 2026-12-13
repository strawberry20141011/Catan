// 규칙: 비용, 건설 판정, 생산, 도둑, 최장 교역로·최대 기사단, 점수, 거래
var COST = {
  road: { wood: 1, brick: 1 },
  settlement: { wood: 1, brick: 1, sheep: 1, wheat: 1 },
  city: { wheat: 2, ore: 3 },
  dev: { sheep: 1, wheat: 1, ore: 1 }
};
var WIN_VP = 10;
var PLAYER_COLORS = ['#2f6fe0', '#d8343a', '#f08a1c', '#f2f2f2'];

function newGame(opts) {
  const rnd = opts.rnd || Math.random;
  const b = makeBoard(rnd);
  const n = opts.players.length;
  const start = opts.start !== undefined ? opts.start : Math.floor(rnd() * n);
  const order = [];
  for (let i = 0; i < n; i++) order.push((start + i) % n);
  const setupOrder = order.concat(order.slice().reverse());
  const s = {
    rnd, tiles: b.tiles, verts: b.verts, edges: b.edges, ports: b.ports, robber: b.robber,
    players: opts.players.map((p, i) => ({
      id: i, name: p.name, isBot: p.isBot, level: p.level || 'normal', color: PLAYER_COLORS[i],
      hand: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 },
      dev: [], knights: 0, vpShown: 0, roads: 15, settlements: 5, cities: 4, roadLen: 0
    })),
    bank: { wood: 19, brick: 19, sheep: 19, wheat: 19, ore: 19 },
    devDeck: makeDevDeck(rnd),
    start, setupOrder, setupIdx: 0, setupSub: 'settlement', setupVertex: null,
    cur: setupOrder[0], phase: 'setup', turn: 0, dice: null,
    longest: -1, army: -1, armySize: 2,
    devPlayed: false, freeRoads: 0, returnPhase: 'main',
    pendingDiscard: {}, victims: [], offer: null, botOffers: 0, botTrades: 0, toast: null,
    winner: -1, log: []
  };
  log(s, '게임 시작! 개척지와 도로를 2번씩 놓으세요.');
  return s;
}

// priv: { to: [자리], m: 그 사람들에게만 보일 문구 }
function log(s, msg, priv) { s.log.push(priv ? { m: msg, to: priv.to, pm: priv.m } : msg); if (s.log.length > 80) s.log.shift(); }
function notify(s, pi, text) { s.toast = { to: pi, text, n: (s.toast ? s.toast.n : 0) + 1 }; }
function pname(s, pi) { return s.players[pi].name; }
function handCount(p) { return RES.reduce((a, r) => a + p.hand[r], 0); }
function hasRes(p, cost) { return Object.keys(cost).every(r => p.hand[r] >= cost[r]); }
function pay(s, p, cost) { for (const r in cost) { p.hand[r] -= cost[r]; s.bank[r] += cost[r]; } }
function resText(obj) {
  return Object.keys(obj).filter(r => obj[r] > 0).map(r => RES_ICON[r] + RES_KO[r] + (obj[r] > 1 ? '×' + obj[r] : '')).join(' ');
}

// ---------- 판정 ----------
function canSettle(s, pi, vi, setup) {
  const v = s.verts[vi];
  if (v.building) return false;
  if (v.adj.some(a => s.verts[a].building)) return false;
  if (setup) return true;
  return v.edges.some(ei => s.edges[ei].owner === pi);
}

function canRoad(s, pi, ei) {
  const e = s.edges[ei];
  if (e.owner !== null) return false;
  if (s.phase === 'setup') return e.v.includes(s.setupVertex);
  return e.v.some(vi => {
    const v = s.verts[vi];
    if (v.building) return v.building.owner === pi;
    return v.edges.some(x => x !== ei && s.edges[x].owner === pi);
  });
}

function canCity(s, pi, vi) {
  const b = s.verts[vi].building;
  return !!b && b.owner === pi && b.type === 'settlement';
}

function validSettlements(s, pi) {
  const setup = s.phase === 'setup';
  return s.verts.filter(v => canSettle(s, pi, v.id, setup)).map(v => v.id);
}
function validRoads(s, pi) { return s.edges.filter(e => canRoad(s, pi, e.id)).map(e => e.id); }
function validCities(s, pi) { return s.verts.filter(v => canCity(s, pi, v.id)).map(v => v.id); }

function ratio(s, pi, res) {
  let r = 4;
  for (const v of s.verts) {
    if (!v.building || v.building.owner !== pi || !v.port) continue;
    if (v.port === 'any') r = Math.min(r, 3);
    else if (v.port === res) r = 2;
  }
  return r;
}

// ---------- 점수 ----------
function roadLength(s, pi) {
  let best = 0;
  const used = new Set();
  function dfs(vi, len) {
    if (len > best) best = len;
    const b = s.verts[vi].building;
    if (len > 0 && b && b.owner !== pi) return;
    for (const ei of s.verts[vi].edges) {
      const e = s.edges[ei];
      if (e.owner !== pi || used.has(ei)) continue;
      used.add(ei);
      dfs(e.v[0] === vi ? e.v[1] : e.v[0], len + 1);
      used.delete(ei);
    }
  }
  for (const e of s.edges) if (e.owner === pi) { dfs(e.v[0], 0); dfs(e.v[1], 0); }
  return best;
}

function updateLongest(s) {
  const lens = s.players.map(p => (p.roadLen = roadLength(s, p.id)));
  const h = s.longest, max = Math.max(...lens);
  let owner;
  if (max < 5) owner = -1;
  else if (h >= 0 && lens[h] === max) owner = h;
  else {
    const who = lens.map((l, i) => l === max ? i : -1).filter(i => i >= 0);
    owner = who.length === 1 ? who[0] : -1;
  }
  if (owner !== h) {
    if (owner >= 0) log(s, `🛣️ ${pname(s, owner)} 최장 교역로 획득! (${max})`);
    else log(s, `🛣️ 최장 교역로 주인이 없어졌습니다.`);
    s.longest = owner;
  }
}

function updateArmy(s, pi) {
  const k = s.players[pi].knights;
  if (k > s.armySize && s.army !== pi) {
    s.army = pi; s.armySize = k;
    log(s, `⚔️ ${pname(s, pi)} 최대 기사단 획득! (기사 ${k})`);
  } else if (s.army === pi) s.armySize = k;
}

function vp(s, pi, hidden) {
  let v = 0;
  for (const vt of s.verts) {
    const b = vt.building;
    if (b && b.owner === pi) v += b.type === 'city' ? 2 : 1;
  }
  if (s.longest === pi) v += 2;
  if (s.army === pi) v += 2;
  // 승리 점수 카드는 직접 내린(공개한) 것만 점수가 됨
  v += s.players[pi].vpShown || 0;
  return v;
}

function checkWin(s) {
  if (s.phase === 'gameover') return true;
  if (vp(s, s.cur) >= WIN_VP) {
    s.winner = s.cur; s.phase = 'gameover';
    log(s, `🏆 ${pname(s, s.cur)} 승리! (${vp(s, s.cur)}점)`);
    return true;
  }
  return false;
}

// ---------- 행동 ----------
function build(s, pi, vi, type) {
  s.verts[vi].building = { owner: pi, type };
}

function actSettlement(s, pi, vi) {
  const p = s.players[pi];
  if (s.cur !== pi) return false;
  if (s.phase === 'setup') {
    if (s.setupSub !== 'settlement' || !canSettle(s, pi, vi, true)) return false;
    build(s, pi, vi, 'settlement'); p.settlements--;
    s.setupVertex = vi; s.setupSub = 'road';
    if (s.setupIdx >= s.players.length) {
      const got = {};
      for (const ti of s.verts[vi].tiles) {
        const t = s.tiles[ti];
        if (t.res === 'desert') continue;
        p.hand[t.res]++; s.bank[t.res]--; got[t.res] = (got[t.res] || 0) + 1;
      }
      log(s, `${p.name}: 개척지 → ${resText(got) || '자원 없음'}`);
    } else log(s, `${p.name}: 개척지 건설`);
    return true;
  }
  if (s.phase !== 'main' || p.settlements <= 0 || !hasRes(p, COST.settlement) || !canSettle(s, pi, vi, false)) return false;
  pay(s, p, COST.settlement); build(s, pi, vi, 'settlement'); p.settlements--;
  log(s, `${p.name}: 🏠 개척지 건설`);
  updateLongest(s); checkWin(s);
  return true;
}

function actCity(s, pi, vi) {
  const p = s.players[pi];
  if (s.cur !== pi || s.phase !== 'main' || p.cities <= 0 || !hasRes(p, COST.city) || !canCity(s, pi, vi)) return false;
  pay(s, p, COST.city); build(s, pi, vi, 'city'); p.cities--; p.settlements++;
  log(s, `${p.name}: 🏰 도시 건설`);
  checkWin(s);
  return true;
}

function actRoad(s, pi, ei) {
  const p = s.players[pi];
  if (s.cur !== pi || p.roads <= 0) return false;
  if (s.phase === 'setup') {
    if (s.setupSub !== 'road' || !canRoad(s, pi, ei)) return false;
    s.edges[ei].owner = pi; p.roads--;
    s.setupIdx++;
    if (s.setupIdx >= s.setupOrder.length) {
      s.phase = 'roll'; s.cur = s.start; s.turn = 1;
      log(s, `— ${pname(s, s.cur)}의 차례 —`);
    } else {
      s.cur = s.setupOrder[s.setupIdx]; s.setupSub = 'settlement'; s.setupVertex = null;
    }
    updateLongest(s);
    return true;
  }
  if (s.phase === 'roadBuilding') {
    if (!canRoad(s, pi, ei)) return false;
    s.edges[ei].owner = pi; p.roads--; s.freeRoads--;
    log(s, `${p.name}: 🛤️ 도로 건설 (무료)`);
    if (s.freeRoads <= 0 || p.roads <= 0 || validRoads(s, pi).length === 0) s.phase = s.returnPhase;
    updateLongest(s); checkWin(s);
    return true;
  }
  if (s.phase !== 'main' || !hasRes(p, COST.road) || !canRoad(s, pi, ei)) return false;
  pay(s, p, COST.road); s.edges[ei].owner = pi; p.roads--;
  log(s, `${p.name}: 🛤️ 도로 건설`);
  updateLongest(s); checkWin(s);
  return true;
}

function produce(s, roll) {
  const gain = s.players.map(() => ({}));
  const demand = {};
  for (const t of s.tiles) {
    if (t.num !== roll || t.id === s.robber) continue;
    for (const vi of t.verts) {
      const b = s.verts[vi].building;
      if (!b) continue;
      const n = b.type === 'city' ? 2 : 1;
      gain[b.owner][t.res] = (gain[b.owner][t.res] || 0) + n;
      demand[t.res] = (demand[t.res] || 0) + n;
    }
  }
  for (const r in demand) {
    if (demand[r] <= s.bank[r]) continue;
    const who = gain.map((g, i) => g[r] ? i : -1).filter(i => i >= 0);
    if (who.length === 1) gain[who[0]][r] = s.bank[r];
    else { for (const i of who) delete gain[i][r]; log(s, `은행에 ${RES_KO[r]}이(가) 모자라 아무도 못 받습니다.`); }
  }
  gain.forEach((g, i) => {
    for (const r in g) { s.players[i].hand[r] += g[r]; s.bank[r] -= g[r]; }
    const t = resText(g);
    if (t) log(s, `  ${pname(s, i)} ← ${t}`);
  });
}

function actRoll(s, pi, forced) {
  if (s.cur !== pi || s.phase !== 'roll') return false;
  const d1 = forced ? forced[0] : 1 + Math.floor(s.rnd() * 6);
  const d2 = forced ? forced[1] : 1 + Math.floor(s.rnd() * 6);
  s.dice = [d1, d2];
  s.lastRoll = { who: pi, d: [d1, d2] }; // 턴이 끝나도 남겨 두는 마지막 주사위
  s.rollN = (s.rollN || 0) + 1;
  const sum = d1 + d2;
  log(s, `${pname(s, pi)}: 🎲 ${d1}+${d2} = ${sum}`);
  if (sum === 7) {
    s.pendingDiscard = {};
    for (const p of s.players) {
      const c = handCount(p);
      if (c > 7) s.pendingDiscard[p.id] = Math.floor(c / 2);
    }
    s.returnPhase = 'main';
    s.phase = Object.keys(s.pendingDiscard).length ? 'discard' : 'robber';
    if (s.phase === 'discard') log(s, '7! 카드 8장 이상인 사람은 절반을 버립니다.');
    else log(s, '7! 도둑을 옮기세요.');
  } else {
    produce(s, sum);
    s.phase = 'main';
  }
  return true;
}

function actDiscard(s, pi, cards) {
  const need = s.pendingDiscard[pi];
  if (s.phase !== 'discard' || !need) return false;
  const p = s.players[pi];
  let tot = 0;
  for (const r of RES) { const n = cards[r] || 0; if (n < 0 || n > p.hand[r]) return false; tot += n; }
  if (tot !== need) return false;
  for (const r of RES) { const n = cards[r] || 0; p.hand[r] -= n; s.bank[r] += n; }
  delete s.pendingDiscard[pi];
  log(s, `${p.name}: 카드 ${need}장 버림`);
  if (Object.keys(s.pendingDiscard).length === 0) s.phase = 'robber';
  return true;
}

function robberVictims(s, pi, ti) {
  const set = new Set();
  for (const vi of s.tiles[ti].verts) {
    const b = s.verts[vi].building;
    if (b && b.owner !== pi && handCount(s.players[b.owner]) > 0) set.add(b.owner);
  }
  return [...set];
}

function actRobber(s, pi, ti) {
  if (s.cur !== pi || s.phase !== 'robber' || ti === s.robber || !s.tiles[ti]) return false;
  s.robber = ti;
  const t = s.tiles[ti];
  log(s, `${pname(s, pi)}: 🦹 도둑을 ${TILE_KO[t.res]}${t.num ? '(' + t.num + ')' : ''}(으)로 옮김`);
  const v = robberVictims(s, pi, ti);
  if (v.length === 0) s.phase = s.returnPhase;
  else if (v.length === 1) { s.phase = 'steal'; actSteal(s, pi, v[0]); }
  else { s.phase = 'steal'; s.victims = v; }
  return true;
}

function actSteal(s, pi, victim) {
  if (s.cur !== pi || s.phase !== 'steal') return false;
  const vp_ = s.players[victim], p = s.players[pi];
  const pool = [];
  for (const r of RES) for (let i = 0; i < vp_.hand[r]; i++) pool.push(r);
  if (pool.length) {
    const r = pool[Math.floor(s.rnd() * pool.length)];
    vp_.hand[r]--; p.hand[r]++;
    log(s, `${p.name}: ${vp_.name}에게서 카드 1장을 훔침`,
      { to: [pi, victim], m: `${p.name}: ${vp_.name}에게서 ${RES_ICON[r]}${RES_KO[r]}을(를) 훔침` });
  }
  s.victims = [];
  s.phase = s.returnPhase;
  return true;
}

function actEndTurn(s, pi) {
  if (s.cur !== pi || s.phase !== 'main') return false;
  s.cur = (s.cur + 1) % s.players.length;
  s.turn++; s.devPlayed = false; s.offer = null; s.botOffers = 0; s.botTrades = 0; s.lastOfferKey = null; s.dice = null;
  s.phase = 'roll';
  log(s, `— ${pname(s, s.cur)}의 차례 —`);
  checkWin(s);
  return true;
}

function actBankTrade(s, pi, give, get) {
  const p = s.players[pi];
  if (s.cur !== pi || s.phase !== 'main' || give === get) return false;
  const r = ratio(s, pi, give);
  if (p.hand[give] < r || s.bank[get] < 1) return false;
  p.hand[give] -= r; s.bank[give] += r; p.hand[get]++; s.bank[get]--;
  log(s, `${p.name}: 거래 ${RES_ICON[give]}×${r} → ${RES_ICON[get]}`);
  return true;
}

// a가 give를 b에게 주고, b가 get을 a에게 줌
function actPlayerTrade(s, a, b, give, get) {
  if (s.phase !== 'main' || (s.cur !== a && s.cur !== b) || a === b) return false;
  const pa = s.players[a], pb = s.players[b];
  if (!hasRes(pa, give) || !hasRes(pb, get)) return false;
  if (!RES.some(r => give[r] > 0) || !RES.some(r => get[r] > 0)) return false;
  for (const r in give) { pa.hand[r] -= give[r]; pb.hand[r] += give[r]; }
  for (const r in get) { pb.hand[r] -= get[r]; pa.hand[r] += get[r]; }
  log(s, `🤝 ${pa.name} ${resText(give)} ⇄ ${pb.name} ${resText(get)}`);
  return true;
}
