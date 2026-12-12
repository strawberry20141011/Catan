// 봇: 자리 평가, 건설 우선순위, 거래, 도둑, 발전 카드
var RES_W = { wood: 1, brick: 1, sheep: 0.8, wheat: 1.1, ore: 1.05 };
var LEVEL_KO = { easy: '쉬움', normal: '보통', hard: '어려움' };
function lv(s, pi) { return s.players[pi].level || 'normal'; }

// 섬 전체에서 그 자원이 얼마나 귀한지 (어려움 봇이 씀)
function scarcity(s, res) {
  let tot = 0, all = 0;
  for (const t of s.tiles) if (t.res !== 'desert') { all += pips(t.num); if (t.res === res) tot += pips(t.num); }
  return Math.min(1.5, Math.max(0.75, (all / 5) / Math.max(1, tot)));
}

function production(s, pi) {
  const prod = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
  for (const v of s.verts) {
    if (!v.building || v.building.owner !== pi) continue;
    for (const ti of v.tiles) {
      const t = s.tiles[ti];
      if (t.res !== 'desert') prod[t.res] += pips(t.num) * (v.building.type === 'city' ? 2 : 1);
    }
  }
  return prod;
}

function vertexValue(s, vi, pi) {
  const v = s.verts[vi], prod = production(s, pi), hard = lv(s, pi) === 'hard';
  let val = 0;
  const kinds = new Set();
  for (const ti of v.tiles) {
    const t = s.tiles[ti];
    if (t.res === 'desert') continue;
    const lack = prod[t.res] < 3 ? 1.4 : 1;
    val += pips(t.num) * RES_W[t.res] * lack * (hard ? scarcity(s, t.res) : 1) * (hard && ti === s.robber ? 0.6 : 1);
    kinds.add(t.res);
  }
  val += kinds.size * (hard ? 1.2 : 0.8);
  if (v.port) {
    if (hard) val += v.port === 'any' ? 1.5 : (prod[v.port] >= 4 ? 3 : 0.8);
    else val += v.port === 'any' ? 1 : (prod[v.port] >= 4 ? 2 : 0.6);
  }
  return val;
}

// 지금 목표로 할 건설과 그 비용
function botGoal(s, pi) {
  const p = s.players[pi];
  const spots = validSettlements(s, pi);
  if (p.settlements > 0 && spots.length) return 'settlement';
  if (p.cities > 0 && validCities(s, pi).length) return 'city';
  if (p.settlements > 0 && p.roads > 0 && roadPlan(s, pi)) return 'road';
  if (s.devDeck.length) return 'dev';
  return null;
}

function goalNeeds(s, pi) {
  const g = botGoal(s, pi);
  return g ? COST[g] : {};
}

// 새 개척지 자리를 향한 도로의 첫 변
function roadPlan(s, pi) {
  const dist = {}, first = {}, q = [];
  for (const v of s.verts) {
    const b = v.building;
    const mine = b ? b.owner === pi : v.edges.some(ei => s.edges[ei].owner === pi);
    if (mine) { dist[v.id] = 0; first[v.id] = null; q.push(v.id); }
  }
  let best = null, bestScore = 0;
  while (q.length) {
    const u = q.shift();
    if (dist[u] >= 4) continue;
    for (const ei of s.verts[u].edges) {
      const e = s.edges[ei];
      if (e.owner !== null) continue;
      const w = e.v[0] === u ? e.v[1] : e.v[0];
      if (dist[w] !== undefined) continue;
      dist[w] = dist[u] + 1;
      first[w] = first[u] === null ? ei : first[u];
      const b = s.verts[w].building;
      if (b && b.owner !== pi) continue;
      if (canSettle(s, pi, w, true)) {
        const sc = vertexValue(s, w, pi) / (dist[w] + 0.5);
        if (sc > bestScore) { bestScore = sc; best = first[w]; }
      }
      q.push(w);
    }
  }
  return best;
}

function bestRoad(s, pi) {
  const plan = roadPlan(s, pi);
  if (plan !== null && canRoad(s, pi, plan)) return plan;
  const all = validRoads(s, pi);
  return all.length ? all[Math.floor(s.rnd() * all.length)] : null;
}

function bestSettlement(s, pi) {
  const list = validSettlements(s, pi).map(vi => [vi, vertexValue(s, vi, pi)]).sort((a, b) => b[1] - a[1]);
  if (!list.length) return null;
  // 쉬움: 좋은 자리 절반 중 아무 데나
  if (lv(s, pi) === 'easy') return list[Math.floor(s.rnd() * Math.max(1, Math.ceil(list.length / 2)))][0];
  return list[0][0];
}

function bestCity(s, pi) {
  let best = null, bv = -1;
  for (const vi of validCities(s, pi)) {
    let v = 0;
    for (const ti of s.verts[vi].tiles) { const t = s.tiles[ti]; if (t.id !== s.robber) v += pips(t.num); }
    if (v > bv) { bv = v; best = vi; }
  }
  return best;
}

function setupRoad(s, pi) {
  let best = null, bv = -1;
  for (const ei of validRoads(s, pi)) {
    const e = s.edges[ei];
    const w = e.v[0] === s.setupVertex ? e.v[1] : e.v[0];
    let v = 0;
    for (const x of s.verts[w].adj) if (canSettle(s, pi, x, true)) v = Math.max(v, vertexValue(s, x, pi));
    v += s.rnd() * 0.5;
    if (v > bv) { bv = v; best = ei; }
  }
  return best;
}

function bestRobberTile(s, pi) {
  const level = lv(s, pi);
  let leader = -1, lvp = -1;
  for (const o of s.players) if (o.id !== pi && vp(s, o.id, false) > lvp) { lvp = vp(s, o.id, false); leader = o.id; }
  let best = null, bv = -Infinity;
  for (const t of s.tiles) {
    if (t.id === s.robber) continue;
    let v = 0, mine = false;
    for (const vi of t.verts) {
      const b = s.verts[vi].building;
      if (!b) continue;
      if (b.owner === pi) { mine = true; continue; }
      const w = (b.type === 'city' ? 2 : 1) * pips(t.num);
      if (level === 'hard') v += w * (b.owner === leader ? 3 : 0.5) * (1 + vp(s, b.owner, false) / 3);
      else v += w * (1 + vp(s, b.owner, false) / 4);
      if (handCount(s.players[b.owner]) > 0) v += 1;
    }
    if (mine) v -= 100;
    v += s.rnd() * (level === 'easy' ? 20 : 0.3);
    if (v > bv) { bv = v; best = t.id; }
  }
  return best;
}

function botDiscard(s, pi) {
  const p = s.players[pi], need = goalNeeds(s, pi);
  const left = { ...p.hand }, out = {};
  for (let k = 0; k < s.pendingDiscard[pi]; k++) {
    let br = null, bv = -Infinity;
    for (const r of RES) {
      if (left[r] <= 0) continue;
      const v = left[r] - (need[r] || 0) * 1.5;
      if (v > bv) { bv = v; br = r; }
    }
    left[br]--; out[br] = (out[br] || 0) + 1;
  }
  return actDiscard(s, pi, out);
}

function missing(p, cost) {
  const m = {};
  for (const r in cost) if (p.hand[r] < cost[r]) m[r] = cost[r] - p.hand[r];
  return m;
}

// 거래 판단: 받는 것이 주는 것보다 쓸모 있으면 수락 (fromPi = 제안한 사람)
function botAcceptsTrade(s, pi, receive, give, fromPi) {
  const p = s.players[pi];
  if (!hasRes(p, give)) return false;
  const level = lv(s, pi);
  if (fromPi !== undefined && vp(s, fromPi, false) >= (level === 'hard' ? 7 : level === 'easy' ? 9 : 8)) return false;
  const need = goalNeeds(s, pi);
  let gain = 0, loss = 0;
  for (const r in receive) for (let i = 0; i < receive[r]; i++) gain += p.hand[r] + i < (need[r] || 0) ? 2 : 0.8;
  for (const r in give) for (let i = 0; i < give[r]; i++) loss += p.hand[r] - i - 1 < (need[r] || 0) ? 2.2 : (p.hand[r] - i > 2 ? 0.6 : 1);
  return gain > loss + (level === 'hard' ? 0.6 : level === 'easy' ? -0.4 : 0.1);
}

// 남는 자원 목록 (많이 남는 순)
function surplusList(p, cost, except) {
  return RES.filter(r => r !== except && p.hand[r] - (cost[r] || 0) > 0)
    .map(r => [r, p.hand[r] - (cost[r] || 0)]).sort((a, b) => b[1] - a[1]);
}

// 봇 → 사람 거래 제안: 한 턴 최대 2번, 1:1 또는 2:1
function botMakeOffer(s, pi) {
  if (s.botOffers >= 2) return false;
  const humans = s.players.filter(x => !x.isBot && x.id !== pi && vp(s, x.id, false) < 8);
  if (!humans.length) return false;
  const easy = lv(s, pi) === 'easy';
  if (s.rnd() < (easy ? 0.7 : 0.1)) { s.botOffers = 2; return false; }
  const p = s.players[pi], cost = goalNeeds(s, pi);
  const wants = shuffle(Object.keys(missing(p, cost)), s.rnd);
  for (const want of wants) {
    const targets = humans.filter(h => h.hand[want] > 0);
    const sur = surplusList(p, cost, want);
    if (!targets.length || !sur.length) continue;
    // 거절당한 것과 똑같은 제안은 다시 하지 않음
    const cands = [];
    for (const [give, extra] of sur)
      for (const h of targets) {
        const n = !easy && extra >= 2 && (s.botOffers === 1 || extra >= 3) ? 2 : 1;
        if (s.lastOfferKey !== [pi, h.id, give, n, want].join()) cands.push([give, n, h.id]);
      }
    if (!cands.length) continue;
    const [give, n, to] = cands[Math.floor(s.rnd() * Math.min(cands.length, targets.length))];
    s.lastOfferKey = [pi, to, give, n, want].join();
    s.offer = { from: pi, to, give: { [give]: n }, get: { [want]: 1 } };
    s.botOffers++;
    log(s, `${p.name} → ${pname(s, to)}: 🤝 거래 제안 ${RES_ICON[give]}×${n} ↔ ${RES_ICON[want]}`);
    return true;
  }
  s.botOffers = 2;
  return false;
}

// 봇 ↔ 봇 거래: 한 턴 최대 2번
function botTradeBots(s, pi) {
  if (s.botTrades >= (lv(s, pi) === 'easy' ? 1 : 2)) return false;
  const p = s.players[pi], cost = goalNeeds(s, pi);
  for (const want of Object.keys(missing(p, cost))) {
    for (const o of s.players) {
      if (o.id === pi || !o.isBot || o.hand[want] <= 0) continue;
      for (const [give, extra] of surplusList(p, cost, want)) {
        for (const n of [1, 2]) {
          if (extra < n) break;
          const g = { [give]: n }, t = { [want]: 1 };
          if (botAcceptsTrade(s, o.id, g, t, pi) && actPlayerTrade(s, pi, o.id, g, t)) { s.botTrades++; return true; }
        }
      }
    }
  }
  s.botTrades = 2;
  return false;
}

function botBankTrade(s, pi, cost) {
  const p = s.players[pi], m = missing(p, cost);
  const want = Object.keys(m).find(r => s.bank[r] > 0);
  if (!want) return false;
  const easy = lv(s, pi) === 'easy';
  // 어려움: 비율이 좋은(항구) 자원부터
  const order = RES.filter(r => r !== want).sort((a, b) => ratio(s, pi, a) - ratio(s, pi, b) || p.hand[b] - p.hand[a]);
  for (const r of order) {
    const r_ = easy ? 4 : ratio(s, pi, r);
    if (p.hand[r] - (cost[r] || 0) >= r_ + (easy ? 2 : 0)) return actBankTrade(s, pi, r, want);
  }
  return false;
}

// 어려움: 턴을 끝내기 전에 8장 이상이면 남는 걸 써서 7이 나와도 덜 버리게
function botSpendExtra(s, pi) {
  const p = s.players[pi];
  if (handCount(p) <= 7) return false;
  if (s.devDeck.length && hasRes(p, COST.dev) && actBuyDev(s, pi)) return true;
  for (const g of ['city', 'settlement', 'dev', 'road']) if (botBankTrade(s, pi, COST[g])) return true;
  return false;
}

function botTryDev(s, pi) {
  const p = s.players[pi];
  if (s.devPlayed) return false;
  const robbed = s.tiles[s.robber].verts.some(vi => { const b = s.verts[vi].building; return b && b.owner === pi; });
  const level = lv(s, pi);
  if (playableDev(s, pi, 'knight')) {
    let play;
    if (level === 'easy') play = robbed;
    else if (level === 'hard') {
      const rival = Math.max(...s.players.filter(o => o.id !== pi).map(o => o.knights));
      play = robbed || (s.army !== pi && p.knights + 1 > s.armySize) || (s.army === pi && rival >= p.knights - 1) || s.rnd() < 0.15;
    } else play = robbed || p.knights + 1 > s.armySize || s.rnd() < 0.3;
    if (play) return actPlayDev(s, pi, 'knight');
  }
  if (s.phase !== 'main') return false;
  const cost = goalNeeds(s, pi), m = missing(p, cost);
  const mk = Object.keys(m);
  if (playableDev(s, pi, 'road') && p.roads >= 2 && (botGoal(s, pi) === 'road' || s.rnd() < 0.2)) return actPlayDev(s, pi, 'road');
  if (playableDev(s, pi, 'plenty') && mk.length) {
    const pick = [];
    for (const r of mk) for (let i = 0; i < m[r] && pick.length < 2; i++) pick.push(r);
    while (pick.length < 2) pick.push(mk[0]);
    if (actPlayDev(s, pi, 'plenty', pick)) return true;
  }
  if (playableDev(s, pi, 'monopoly') && mk.length && level !== 'easy') {
    let br = null, bn = 2;
    for (const r of RES) {
      const n = s.players.reduce((a, o) => a + (o.id === pi ? 0 : o.hand[r]), 0);
      if (n > bn) { bn = n; br = r; }
    }
    if (br) return actPlayDev(s, pi, 'monopoly', br);
  }
  return false;
}

// 봇 행동 1번. 반드시 상태를 한 단계 진행시킴
function botAct(s, pi) {
  const p = s.players[pi];
  switch (s.phase) {
    case 'setup':
      if (s.setupSub === 'settlement') return actSettlement(s, pi, bestSettlement(s, pi));
      return actRoad(s, pi, setupRoad(s, pi));
    case 'roll': {
      const robbed = s.tiles[s.robber].verts.some(vi => { const b = s.verts[vi].building; return b && b.owner === pi; });
      if (botRevealVP(s, pi)) return true;
      if (robbed && botTryDev(s, pi)) return true;
      return actRoll(s, pi);
    }
    case 'robber': return actRobber(s, pi, bestRobberTile(s, pi));
    case 'steal': {
      const v = s.victims.slice().sort((a, b) => vp(s, b, false) - vp(s, a, false))[0];
      return actSteal(s, pi, v);
    }
    case 'roadBuilding': {
      const e = bestRoad(s, pi);
      if (e === null) { s.phase = s.returnPhase; return true; }
      return actRoad(s, pi, e);
    }
    case 'main': return botMain(s, pi);
  }
  return false;
}

// 승리 점수 카드: 쉬움은 바로 내리고, 보통·어려움은 내리면 이길 때만 한꺼번에 내림 (견제 피하기)
function botRevealVP(s, pi) {
  if (!canRevealVP(s, pi)) return false;
  const p = s.players[pi], hold = p.dev.filter(d => d.type === 'vp').length;
  if (lv(s, pi) === 'easy' || vp(s, pi) + hold >= WIN_VP) return actRevealVP(s, pi);
  return false;
}

function botMain(s, pi) {
  const p = s.players[pi];
  if (botRevealVP(s, pi)) return true;
  if (botTryDev(s, pi)) return true;
  if (p.settlements > 0 && hasRes(p, COST.settlement)) {
    const v = bestSettlement(s, pi);
    if (v !== null && actSettlement(s, pi, v)) return true;
  }
  if (p.cities > 0 && hasRes(p, COST.city)) {
    const v = bestCity(s, pi);
    if (v !== null && actCity(s, pi, v)) return true;
  }
  const goal = botGoal(s, pi), level = lv(s, pi);
  const roadOk = goal === 'road' || (level === 'easy' ? s.rnd() < 0.5 : goal !== 'settlement' && p.roads > 9 && s.rnd() < (level === 'hard' ? 0.15 : 0.3));
  if (p.roads > 0 && hasRes(p, COST.road) && roadOk) {
    const e = bestRoad(s, pi);
    if (e !== null && actRoad(s, pi, e)) return true;
  }
  if (s.devDeck.length && hasRes(p, COST.dev) && (goal === 'dev' || goal === 'road' || handCount(p) > 6)) {
    if (actBuyDev(s, pi)) return true;
  }
  if (goal && botTradeBots(s, pi)) return true;
  if (goal && botMakeOffer(s, pi)) return true;
  if (goal && botBankTrade(s, pi, COST[goal])) return true;
  if (level === 'hard' && botSpendExtra(s, pi)) return true;
  return actEndTurn(s, pi);
}
