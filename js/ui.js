// 화면: 보드 그리기, 옆 패널, 창(모달)
var cv, cx, view = { scale: 40, ox: 0, oy: 0, w: 0, h: 0 };
var TILE_COLOR = { wood: '#2f7d3a', brick: '#c0612f', sheep: '#93cf5c', wheat: '#e9c64b', ore: '#8c8f9c', desert: '#e3d2a0' };
var $ = id => document.getElementById(id);

function uiInit() {
  cv = $('board'); cx = cv.getContext('2d');
  window.addEventListener('resize', resize);
  resize();
  cv.addEventListener('pointerdown', onBoardClick);
  requestAnimationFrame(frame);
}

function resize() {
  const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  cv.width = r.width * dpr; cv.height = r.height * dpr;
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  view.w = r.width; view.h = r.height;
  view.scale = Math.min(r.width / 12.4, r.height / 11.2);
  view.ox = r.width / 2; view.oy = r.height / 2;
}

function sx(x) { return view.ox + x * view.scale; }
function sy(y) { return view.oy + y * view.scale; }

function frame(t) {
  if (S) { drawBoard(t / 1000); drawRollPopup(t); }
  requestAnimationFrame(frame);
}

function hexPath(x, y, rad) {
  cx.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = Math.PI / 180 * (60 * k - 90);
    const px = sx(x + Math.cos(a) * rad), py = sy(y + Math.sin(a) * rad);
    k ? cx.lineTo(px, py) : cx.moveTo(px, py);
  }
  cx.closePath();
}

function emoji(ch, x, y, size) {
  cx.font = `${size}px "Segoe UI Emoji","Apple Color Emoji",sans-serif`;
  cx.textAlign = 'center'; cx.textBaseline = 'middle';
  cx.fillText(ch, x, y);
}

function drawBoard(time) {
  const u = view.scale;
  cx.fillStyle = '#2a6f9e'; cx.fillRect(0, 0, view.w, view.h);
  // 물결
  cx.strokeStyle = 'rgba(255,255,255,.07)'; cx.lineWidth = 2;
  for (let i = 0; i < 14; i++) {
    const y = (i / 14) * view.h + Math.sin(time + i) * 4;
    cx.beginPath(); cx.moveTo(0, y);
    for (let x = 0; x <= view.w; x += 30) cx.lineTo(x, y + Math.sin(x / 40 + time + i) * 3);
    cx.stroke();
  }
  // 모래 해안
  cx.fillStyle = '#e8d49a';
  for (const t of S.tiles) { hexPath(t.x, t.y, 1.22); cx.fill(); }

  const hl = highlights();
  const lr = S.lastRoll, sum = lr ? lr.d[0] + lr.d[1] : 0;

  // 항구
  for (const p of S.ports) {
    cx.strokeStyle = '#7a5530'; cx.lineWidth = u * 0.08;
    for (const vi of p.v) { const v = S.verts[vi]; cx.beginPath(); cx.moveTo(sx(p.x), sy(p.y)); cx.lineTo(sx(v.x), sy(v.y)); cx.stroke(); }
    cx.fillStyle = '#f7eedc'; cx.strokeStyle = '#7a5530'; cx.lineWidth = 2;
    cx.beginPath(); cx.arc(sx(p.x), sy(p.y), u * 0.34, 0, 7); cx.fill(); cx.stroke();
    cx.fillStyle = '#2a2018'; cx.font = `bold ${u * 0.2}px sans-serif`; cx.textAlign = 'center'; cx.textBaseline = 'middle';
    if (p.type === 'any') cx.fillText('3:1', sx(p.x), sy(p.y));
    else { emoji(RES_ICON[p.type], sx(p.x), sy(p.y) - u * 0.1, u * 0.22); cx.fillStyle = '#2a2018'; cx.font = `bold ${u * 0.16}px sans-serif`; cx.fillText('2:1', sx(p.x), sy(p.y) + u * 0.16); }
  }

  // 타일
  for (const t of S.tiles) {
    hexPath(t.x, t.y, 0.98);
    cx.fillStyle = TILE_COLOR[t.res]; cx.fill();
    cx.strokeStyle = 'rgba(0,0,0,.25)'; cx.lineWidth = 2; cx.stroke();
    // 무늬
    hexPath(t.x, t.y, 0.82);
    cx.strokeStyle = 'rgba(255,255,255,.15)'; cx.lineWidth = 2; cx.stroke();
    emoji(RES_ICON[t.res], sx(t.x - 0.42), sy(t.y - 0.42), u * 0.3);
    emoji(RES_ICON[t.res], sx(t.x + 0.42), sy(t.y - 0.42), u * 0.3);
    if (sum && t.num === sum) {
      hexPath(t.x, t.y, 0.9);
      cx.strokeStyle = `rgba(255,240,120,${0.6 + 0.4 * Math.sin(time * 6)})`; cx.lineWidth = 5; cx.stroke();
    }
    if (t.num) {
      cx.fillStyle = '#f7eedc'; cx.beginPath(); cx.arc(sx(t.x), sy(t.y + 0.05), u * 0.3, 0, 7); cx.fill();
      cx.strokeStyle = '#8a7350'; cx.lineWidth = 1.5; cx.stroke();
      const hot = t.num === 6 || t.num === 8;
      cx.fillStyle = hot ? '#c8231b' : '#2a2018';
      cx.font = `bold ${u * (hot ? 0.3 : 0.26)}px sans-serif`; cx.textAlign = 'center'; cx.textBaseline = 'middle';
      cx.fillText(t.num, sx(t.x), sy(t.y));
      const n = pips(t.num);
      for (let i = 0; i < n; i++) { cx.beginPath(); cx.arc(sx(t.x + (i - (n - 1) / 2) * 0.07), sy(t.y + 0.22), u * 0.025, 0, 7); cx.fill(); }
    }
    if (t.id === S.robber) {
      hexPath(t.x, t.y, 0.98); cx.fillStyle = 'rgba(0,0,0,.35)'; cx.fill();
      drawRobber(t.x, t.y + 0.55);
    }
  }
  for (const ti of hl.tiles) {
    const t = S.tiles[ti];
    cx.strokeStyle = `rgba(255,255,255,${0.5 + 0.5 * Math.sin(time * 5)})`; cx.lineWidth = 4;
    cx.beginPath(); cx.arc(sx(t.x), sy(t.y + 0.05), u * 0.42, 0, 7); cx.stroke();
  }

  // 도로
  for (const e of S.edges) {
    if (e.owner === null) continue;
    drawRoad(e, S.players[e.owner].color);
  }
  for (const ei of hl.edges) {
    const e = S.edges[ei], a = S.verts[e.v[0]], b = S.verts[e.v[1]];
    cx.strokeStyle = `rgba(255,255,255,${0.45 + 0.4 * Math.sin(time * 5)})`; cx.lineWidth = u * 0.13; cx.lineCap = 'round';
    cx.beginPath(); cx.moveTo(sx(a.x * 0.8 + b.x * 0.2), sy(a.y * 0.8 + b.y * 0.2)); cx.lineTo(sx(a.x * 0.2 + b.x * 0.8), sy(a.y * 0.2 + b.y * 0.8)); cx.stroke();
  }

  // 건물
  for (const v of S.verts) if (v.building) drawBuilding(v, S.players[v.building.owner].color, v.building.type);
  for (const vi of hl.verts) {
    const v = S.verts[vi];
    cx.strokeStyle = '#fff'; cx.lineWidth = 3;
    cx.fillStyle = `rgba(255,255,255,${0.3 + 0.3 * Math.sin(time * 5)})`;
    cx.beginPath(); cx.arc(sx(v.x), sy(v.y), u * 0.15, 0, 7); cx.fill(); cx.stroke();
  }
}

function drawRoad(e, color) {
  const a = S.verts[e.v[0]], b = S.verts[e.v[1]], u = view.scale;
  const x1 = sx(a.x * 0.85 + b.x * 0.15), y1 = sy(a.y * 0.85 + b.y * 0.15);
  const x2 = sx(a.x * 0.15 + b.x * 0.85), y2 = sy(a.y * 0.15 + b.y * 0.85);
  cx.lineCap = 'round';
  cx.strokeStyle = '#1a1a1a'; cx.lineWidth = u * 0.17;
  cx.beginPath(); cx.moveTo(x1, y1); cx.lineTo(x2, y2); cx.stroke();
  cx.strokeStyle = color; cx.lineWidth = u * 0.11;
  cx.beginPath(); cx.moveTo(x1, y1); cx.lineTo(x2, y2); cx.stroke();
}

function drawBuilding(v, color, type) {
  const u = view.scale * 0.16, x = sx(v.x), y = sy(v.y);
  const pts = type === 'city'
    ? [[-1.4, 0.9], [-1.4, -0.5], [-0.7, -1.3], [0, -0.5], [0, -0.1], [1.4, -0.1], [1.4, 0.9]]
    : [[-1, 0.9], [-1, -0.2], [0, -1.1], [1, -0.2], [1, 0.9]];
  cx.beginPath();
  pts.forEach(([px, py], i) => i ? cx.lineTo(x + px * u, y + py * u) : cx.moveTo(x + px * u, y + py * u));
  cx.closePath();
  cx.fillStyle = color; cx.fill();
  cx.strokeStyle = '#1a1a1a'; cx.lineWidth = 2; cx.stroke();
}

function drawRobber(x, y) {
  const u = view.scale;
  cx.fillStyle = '#2b2b30'; cx.strokeStyle = '#000'; cx.lineWidth = 1.5;
  cx.beginPath(); cx.ellipse(sx(x), sy(y + 0.06), u * 0.13, u * 0.17, 0, 0, 7); cx.fill(); cx.stroke();
  cx.beginPath(); cx.arc(sx(x), sy(y - 0.15), u * 0.09, 0, 7); cx.fill(); cx.stroke();
}

// 지금 고를 수 있는 자리 (사람 차례일 때만)
function highlights() {
  const h = { verts: [], edges: [], tiles: [] };
  if (!S || S.cur !== MY || S.offer) return h;
  const m = ui.mode;
  if (m === 'settlement') h.verts = validSettlements(S, MY);
  else if (m === 'city') h.verts = validCities(S, MY);
  else if (m === 'road') h.edges = validRoads(S, MY);
  else if (m === 'robber') h.tiles = S.tiles.filter(t => t.id !== S.robber).map(t => t.id);
  return h;
}

function onBoardClick(ev) {
  if (!S) return;
  const r = cv.getBoundingClientRect();
  const bx = (ev.clientX - r.left - view.ox) / view.scale, by = (ev.clientY - r.top - view.oy) / view.scale;
  const h = highlights();
  let best = null, bd = 0.45;
  for (const vi of h.verts) { const v = S.verts[vi], d = Math.hypot(v.x - bx, v.y - by); if (d < bd) { bd = d; best = ['v', vi]; } }
  for (const ei of h.edges) {
    const e = S.edges[ei], a = S.verts[e.v[0]], b = S.verts[e.v[1]];
    const d = Math.hypot((a.x + b.x) / 2 - bx, (a.y + b.y) / 2 - by);
    if (d < bd) { bd = d; best = ['e', ei]; }
  }
  if (h.tiles.length) {
    bd = 0.85;
    for (const ti of h.tiles) { const t = S.tiles[ti], d = Math.hypot(t.x - bx, t.y - by); if (d < bd) { bd = d; best = ['t', ti]; } }
  }
  if (best) onPick(best[0], best[1]);
}


// 주사위를 굴리면 보드 가운데에 크게 보여 줌
var DIE_PIPS = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
function drawRollPopup(t) {
  const lr = S.lastRoll;
  if (!lr || !ui.rollAt) return;
  const age = (t - ui.rollAt) / 1000, SHOW = ROLL_PAUSE / 1000;
  if (age > SHOW) return;
  const a = Math.min(1, age * 6, (SHOW - age) * 3);
  const sum = lr.d[0] + lr.d[1], seven = sum === 7;
  const u = Math.min(view.w, view.h) / 9, cxp = view.w / 2, cyp = view.h / 2;
  const roll = Math.max(0, 1 - age * 4); // 처음 0.25초 동안 굴러가는 느낌
  cx.save();
  cx.globalAlpha = a;
  cx.fillStyle = 'rgba(10,20,30,.78)';
  const bw = u * 5.2, bh = u * 3.6;
  cx.beginPath(); cx.roundRect(cxp - bw / 2, cyp - bh / 2, bw, bh, u * 0.4); cx.fill();
  [-1, 1].forEach((side, i) => {
    const v = roll > 0 ? 1 + Math.floor(Math.random() * 6) : lr.d[i];
    const x = cxp + side * u * 1.1, y = cyp - u * 0.35, s = u * 1.6;
    cx.save(); cx.translate(x, y); cx.rotate(roll * side * 1.2);
    cx.fillStyle = seven ? '#ffd9d9' : '#fff';
    cx.beginPath(); cx.roundRect(-s / 2, -s / 2, s, s, s * 0.18); cx.fill();
    cx.fillStyle = '#222';
    for (const [px, py] of DIE_PIPS[v]) { cx.beginPath(); cx.arc(px * s * 0.27, py * s * 0.27, s * 0.09, 0, 7); cx.fill(); }
    cx.restore();
  });
  cx.textAlign = 'center'; cx.textBaseline = 'middle';
  cx.fillStyle = seven ? '#ff8a7a' : '#ffd36b';
  cx.font = `bold ${u * 0.7}px sans-serif`;
  const who = S.players[lr.who] ? S.players[lr.who].name : '';
  cx.fillText(roll > 0 ? '…' : `${who}: ${sum}${seven ? ' 도둑!' : ''}`, cxp, cyp + u * 1.15);
  cx.restore();
}
