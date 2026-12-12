// 보드: 육각 타일 19칸, 교차점(개척지 자리), 변(도로 자리), 항구
var RES = ['wood', 'brick', 'sheep', 'wheat', 'ore'];
var RES_KO = { wood: '목재', brick: '벽돌', sheep: '양모', wheat: '곡물', ore: '광석', desert: '사막', any: '아무 자원' };
var RES_ICON = { wood: '🌲', brick: '🧱', sheep: '🐑', wheat: '🌾', ore: '⛰️', desert: '🏜️', any: '❓' };
var TILE_KO = { wood: '숲', brick: '언덕', sheep: '목초지', wheat: '밭', ore: '산', desert: '사막' };

function shuffle(a, rnd) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pips(n) { return n ? 6 - Math.abs(7 - n) : 0; }

function makeBoard(rnd) {
  const coords = [];
  for (let r = -2; r <= 2; r++)
    for (let q = -2; q <= 2; q++)
      if (Math.abs(q + r) <= 2) coords.push([q, r]);

  const types = shuffle([
    'wood', 'wood', 'wood', 'wood', 'brick', 'brick', 'brick',
    'sheep', 'sheep', 'sheep', 'sheep', 'wheat', 'wheat', 'wheat', 'wheat',
    'ore', 'ore', 'ore', 'desert'], rnd);

  const tiles = coords.map(([q, r], i) => ({
    id: i, q, r, res: types[i], num: 0,
    x: Math.sqrt(3) * (q + r / 2), y: 1.5 * r, verts: [], edges: []
  }));

  // 교차점·변 만들기 (뾰족한 꼭짓점이 위로 가는 육각형)
  const verts = [], vkey = {}, edges = [], ekey = {};
  function vertexAt(x, y) {
    const k = Math.round(x * 100) + ',' + Math.round(y * 100);
    if (vkey[k] === undefined) {
      vkey[k] = verts.length;
      verts.push({ id: verts.length, x, y, tiles: [], adj: [], edges: [], port: null, building: null });
    }
    return vkey[k];
  }
  for (const t of tiles) {
    for (let k = 0; k < 6; k++) {
      const a = Math.PI / 180 * (60 * k - 90);
      const vi = vertexAt(t.x + Math.cos(a), t.y + Math.sin(a));
      t.verts.push(vi);
      verts[vi].tiles.push(t.id);
    }
    for (let k = 0; k < 6; k++) {
      const a = t.verts[k], b = t.verts[(k + 1) % 6];
      const key = Math.min(a, b) + '-' + Math.max(a, b);
      if (ekey[key] === undefined) {
        ekey[key] = edges.length;
        edges.push({ id: edges.length, v: [a, b], tiles: [], owner: null });
        verts[a].adj.push(b); verts[b].adj.push(a);
        verts[a].edges.push(edges.length - 1); verts[b].edges.push(edges.length - 1);
      }
      const ei = ekey[key];
      edges[ei].tiles.push(t.id);
      t.edges.push(ei);
    }
  }

  // 이웃 타일
  for (const t of tiles) {
    t.nb = tiles.filter(o => o !== t && Math.hypot(o.x - t.x, o.y - t.y) < 1.8).map(o => o.id);
  }

  // 숫자 토큰: 6·8이 서로 붙지 않게
  const tokens = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];
  for (let tries = 0; tries < 1000; tries++) {
    shuffle(tokens, rnd);
    let i = 0;
    for (const t of tiles) t.num = t.res === 'desert' ? 0 : tokens[i++];
    const hot = n => n === 6 || n === 8;
    if (!tiles.some(t => hot(t.num) && t.nb.some(n => hot(tiles[n].num)))) break;
  }

  // 항구 9곳: 해안 변 30개를 3,3,4 간격으로
  const coast = edges.filter(e => e.tiles.length === 1).map(e => {
    const a = verts[e.v[0]], b = verts[e.v[1]];
    return { e, ang: Math.atan2((a.y + b.y) / 2, (a.x + b.x) / 2) };
  }).sort((p, q) => p.ang - q.ang);
  const portTypes = shuffle(['any', 'any', 'any', 'any', 'wood', 'brick', 'sheep', 'wheat', 'ore'], rnd);
  const shift = Math.floor(rnd() * 3);
  const idx = [0, 3, 6, 10, 13, 16, 20, 23, 26].map(i => (i + shift) % coast.length);
  const ports = idx.map((ci, i) => {
    const e = coast[ci].e, a = verts[e.v[0]], b = verts[e.v[1]], t = tiles[e.tiles[0]];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const dx = mx - t.x, dy = my - t.y, d = Math.hypot(dx, dy);
    a.port = b.port = portTypes[i];
    return { type: portTypes[i], edge: e.id, v: e.v, x: mx + dx / d * 0.7, y: my + dy / d * 0.7 };
  });

  const robber = tiles.find(t => t.res === 'desert').id;
  return { tiles, verts, edges, ports, robber };
}
