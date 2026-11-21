/* 桌宠像素画（安全帽小鸭 + 工程机甲）—— desk_pet.py 里 render() 的逐像素移植。
   改形象时两边一起改；mac_pet.html 和 duck-preview.html 都加载这个文件。
   导出到 window.PetSprites：{GW, GH, C, Grid, render, fxGrid, FX, PETS, HEAD_TOP, badgeAt} */
(function(){
const GW = 40, GH = 40;
const C = {line:'#4a3212',body:'#ffd43b',shade:'#f0b400',light:'#fff3b0',beak:'#ff8c1a',beak2:'#d9650b',
  eye:'#24180a',white:'#ffffff',cheek:'#ff9eaa',hat:'#2f6fe0',hat2:'#1c4fb8',stripe:'#e8eef9',cup:'#f4f7fb',tea:'#8fd3ff',
  print:'#2f6fe0',print2:'#1c4fb8',wood:'#c98a4b',wood2:'#a86b34',water:'#8fd3ff',
  yuzu:'#ffb703',mline:'#121a33',hblue:'#2f6fe0',hblue2:'#1f4fb5',hblue3:'#6f9cff',hnavy:'#152a5c',hnavy2:'#22407f',
  myellow:'#ffc83d',myellow2:'#e0a21a',msteel2:'#8b97aa',mvisor:'#14324a',mglow:'#5ef2ff',mdim:'#3b6b80',mred:'#ff3b30',
  mlaser:'#7df9ff',hglow2:'#b8fbff',sred:'#e63946',sred2:'#a4161a',sred3:'#ff8a93',mdark:'#3a4657',mbody:'#8b97aa',mbody2:'#4a5568'};
const T = Math.trunc;
class Grid {
  constructor(w = GW, h = GH){ this.w = w; this.h = h; this.px = Array.from({length:h}, () => Array(w).fill(null)); }
  set(x, y, c){ x = T(x); y = T(y); if (x >= 0 && x < this.w && y >= 0 && y < this.h) this.px[y][x] = c; }
  ellipse(cx, cy, rx, ry, c, grow = 0, maxY = null){
    rx += grow; ry += grow; if (rx <= 0 || ry <= 0) return;
    for (let y = T(cy - ry - 1); y < T(cy + ry + 2); y++){
      if (maxY !== null && y > maxY) continue;
      for (let x = T(cx - rx - 1); x < T(cx + rx + 2); x++){
        const dx = (x + .5 - cx) / rx, dy = (y + .5 - cy) / ry;
        if (dx*dx + dy*dy <= 1) this.set(x, y, c);
      }
    }
  }
  ring(cx, cy, rx, ry, c, maxY){
    const inner = new Grid(this.w, this.h); inner.ellipse(cx, cy, rx - 1, ry - 1, 1);
    const outer = new Grid(this.w, this.h); outer.ellipse(cx, cy, rx, ry, 1, 0, maxY);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (outer.px[y][x] && !inner.px[y][x]) this.px[y][x] = c;
  }
  rect(x0, y0, x1, y1, c){ for (let y = T(y0); y <= T(y1); y++) for (let x = T(x0); x <= T(x1); x++) this.set(x, y, c); }
}
const range = (a, b, step = 1) => { const out = []; for (let i = a; step > 0 ? i < b : i > b; i += step) out.push(i); return out; };

/* ---------------- 小鸭（正面） ---------------- */
function feetOf(kind, cx, by){
  if (kind === 'tuck') return [];
  if (kind === 'dangle') return [[cx-3.5,37.5+by,1.4,2.2],[cx+3.5,37.5+by,1.4,2.2]];
  let l = [cx-4,37,2.6,1.3], r = [cx+4,37,2.6,1.3];
  if (kind === 'stepL') l = [cx-4.5,35.8,2.4,1.2];
  if (kind === 'stepR') r = [cx+4.5,35.8,2.4,1.2];
  return [l, r];
}
function wingsOf(kind, cx, cy){
  const dl=[cx-10.5,cy+1,2.4,4.2], dr=[cx+10.5,cy+1,2.4,4.2], ul=[cx-12,cy-5,2.3,4], ur=[cx+12,cy-5,2.3,4],
        ol=[cx-11.5,cy-1,2.6,3.6], or=[cx+11.5,cy-1,2.6,3.6], hr=[cx+8,cy-1,3.2,2.4];
  return ({down:[dl,dr],up:[ul,ur],out:[ol,or],leftup:[ul,dr],rightup:[dl,ur],hold:[dl,hr]})[kind] || [dl,dr];
}
function eyes(g, kind, hx, hy, look){
  const e = C.eye, w = C.white;
  for (const x0 of [hx-5+look, hx+3+look]){
    const y0 = hy - 1;
    if (kind === 'blink') g.rect(x0, y0+2, x0+1, y0+2, e);
    else if (kind === 'happy') [[x0-1,y0+1],[x0,y0],[x0+1,y0],[x0+2,y0+1]].forEach(([x,y]) => g.set(x,y,e));
    else if (kind === 'closed') [[x0-1,y0+1],[x0,y0+2],[x0+1,y0+2],[x0+2,y0+1]].forEach(([x,y]) => g.set(x,y,e));
    else if (kind === 'wide'){ g.rect(x0, y0-1, x0+1, y0+2, e); g.set(x0+1, y0-1, w); }
    else if (kind === 'down') g.rect(x0, y0+1, x0+1, y0+2, e);
    else {
      g.rect(x0, y0, x0+1, y0+2, e); g.set(x0+1, y0, w);
      if (kind === 'worried'){ const left = x0 < hx; g.set(x0 + (left?1:0), y0-3, e); g.set(x0 + (left?0:1), y0-2, e); }
    }
  }
}
function beak(g, kind, hx, hy){
  g.rect(hx-2, hy+2, hx+1, hy+2, C.beak); g.rect(hx-3, hy+3, hx+2, hy+3, C.beak);
  if (kind === 'open'){ g.rect(hx-2, hy+4, hx+1, hy+4, C.eye); g.rect(hx-2, hy+5, hx+1, hy+5, C.beak2); }
  else g.rect(hx-2, hy+4, hx+1, hy+4, C.beak2);
}
function hat(g, hx, top, outline){
  if (outline){ g.ellipse(hx, top, 8, 6, C.line, 1, top); g.rect(hx-11.5, top-1, hx+10.5, top+2, C.line); return; }
  g.ellipse(hx, top, 8, 6, C.hat, 0, top); g.rect(hx-10.5, top, hx+9.5, top+1, C.hat2);
  g.rect(hx-1, top-6, hx, top-1, C.stripe); g.set(hx-5, top-4, C.stripe); g.set(hx-4, top-5, C.stripe);
}
function paper(g, x0, y0, x1, y1){
  g.rect(x0-1, y0-1, x1+1, y1+1, C.line); g.rect(x0, y0, x1, y1, C.print);
  for (const x of range(T(x0)+1, T(x1), 3)) g.set(x, y0+1, C.stripe);
  g.rect(x0+1, y1-1, x1-1, y1-1, C.stripe); g.rect(x0, y0, x0, y1, C.print2); g.rect(x1, y0, x1, y1, C.print2);
}
function tub(g, x0, x1, top){
  g.rect(x0-1, top-1, x1+1, GH-2, C.line); g.rect(x0, top+2, x1, GH-3, C.wood);
  for (const x of range(T(x0)+3, T(x1), 4)) g.rect(x, top+2, x, GH-3, C.wood2);
  g.rect(x0, top+4, x1, top+4, C.line); g.rect(x0, top, x1, top+1, C.water);
  g.set(x0+2, top, C.white); g.set(x1-3, top, C.white);
}
function renderDuck(p){
  const g = new Grid(), L = C.line;
  const bx = p.bx||0, by = p.by||0, sq = p.sq||0, tilt = p.tilt||0, look = p.look||0, nod = p.nod||0;
  const cx = 20 + bx, bcx = cx, bcy = 28 + by, brx = 11 + sq*.6, bry = 8 - sq*.8;
  const hx = cx + tilt, hy = 15 + by + (sq > 0 ? 1 : sq < 0 ? -1 : 0) + nod, hatTop = hy - 6 + (p.hat||0);
  const prop = p.prop;
  const feet = feetOf(prop === 'tub' ? 'tuck' : (p.feet||'stand'), cx, by), wings = wingsOf(p.wings||'down', bcx, bcy);
  feet.forEach(f => g.ellipse(...f, L, 1));
  g.ellipse(bcx, bcy, brx, bry, L, 1); g.ellipse(hx, hy, 9.5, 9, L, 1); hat(g, hx, hatTop, true);
  feet.forEach(f => g.ellipse(...f, C.beak));
  g.ellipse(bcx, bcy, brx, bry, C.shade); g.ellipse(bcx, bcy-1.2, brx-.6, bry-1.2, C.body); g.ellipse(bcx, bcy+1, brx*.45, bry*.5, C.light);
  g.ellipse(hx, hy, 9.5, 9, C.body); g.ellipse(hx, hy+6.5, 6, 2.2, C.body);
  g.set(hx-6, hy-2, C.light); g.set(hx-7, hy-1, C.light);
  hat(g, hx, hatTop, false);
  if (prop === 'cup'){
    g.rect(cx+8, bcy-6, cx+14, bcy, L); g.rect(cx+15, bcy-5, cx+16, bcy-2, L);
    g.rect(cx+9, bcy-5, cx+13, bcy-1, C.cup); g.rect(cx+9, bcy-5, cx+13, bcy-4, C.tea);
    g.set(cx+15, bcy-4, C.cup); g.set(cx+15, bcy-3, C.cup);
  }
  wings.forEach(w => g.ellipse(...w, L, 1));
  wings.forEach(([wx,wy,wrx,wry]) => { g.ellipse(wx, wy, wrx, wry, C.shade); g.ellipse(wx, wy-.6, wrx-.7, wry-1, C.body); });
  if (prop === 'paper') paper(g, cx-8, bcy-2, cx+7, bcy+2);
  if (prop === 'tub') tub(g, cx-13, cx+12, 31);
  eyes(g, p.eyes||'open', hx, hy, look); beak(g, p.beak||'closed', hx, hy);
  if (p.eyes !== 'closed' || p.cheeks) [hx-8,hx-7,hx+6,hx+7].forEach(x => g.set(x, hy+2, C.cheek));
  if (prop === 'phones'){
    g.ring(hx, hy-2, 11, 12.5, L, hy-3);
    for (const sx of [hx-10.5, hx+10.5]){ g.ellipse(sx, hy+.5, 1.8, 3, L, 1); g.ellipse(sx, hy+.5, 1.8, 3, C.hat2); }
  }
  return g;
}

/* ---------------- 工程机甲·英雄型（原创设计：蓝色战衣 + 安全黄护甲；睡觉时变挖掘机） ---------------- */
function line(g, x0, y0, x1, y1, color, r = 0){
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let i = 0; i <= T(n); i++){
    const x = Math.floor(x0 + (x1 - x0) * i / n + .5), y = Math.floor(y0 + (y1 - y0) * i / n + .5);
    g.rect(x - r, y - r, x + r, y + r, color);
  }
}
function rows(g, rs, color, outline = null, mirror = null){
  const shapes = [rs];
  if (mirror !== null) shapes.push(rs.map(([y, x0, x1]) => [y, 2*mirror - 1 - x1, 2*mirror - 1 - x0]));
  if (outline) shapes.forEach(sh => sh.forEach(([y, x0, x1]) => g.rect(x0 - 1, y - 1, x1 + 1, y + 1, outline)));
  shapes.forEach(sh => sh.forEach(([y, x0, x1]) => g.rect(x0, y, x1, y, color)));
}
function hazard(g, x0, y0, x1, y1){
  for (let y = T(y0); y <= T(y1); y++) for (let x = T(x0); x <= T(x1); x++)
    g.set(x, y, Math.floor((x + y) / 2) % 2 === 0 ? C.myellow : C.mline);
}
function renderExcavator(p){
  const g = new Grid(), L = C.mline, o = (p.sq || 0) > 0 ? 1 : 0, awake = (p.eyes || 'closed') !== 'closed';
  g.rect(4, 32, 28, 38, L); g.rect(5, 33, 27, 37, C.mdark); g.rect(5, 33, 27, 33, C.mbody2);
  for (const x of [7, 11, 15, 19, 23]) g.rect(x, 35, x + 1, 36, C.mbody);
  for (let x = 5; x < 28; x += 2) g.set(x, 37, L);
  g.rect(3, 25 + o, 9, 32, L); g.rect(6, 24 + o, 26, 32, L); g.rect(4, 26 + o, 8, 31, C.mdark);
  g.rect(7, 25 + o, 25, 31, C.myellow); g.rect(7, 25 + o, 25, 25 + o, C.light); hazard(g, 9, 30, 25, 31);
  for (const x of [10, 12, 14]) g.rect(x, 27 + o, x, 28 + o, C.myellow2);
  line(g, 24, 23 + o, 31, 12 + o, L, 1); line(g, 31, 12 + o, 34, 26 + o, L, 1); g.rect(31, 26 + o, 37, 33, L);
  line(g, 24, 23 + o, 31, 12 + o, C.myellow, 0); line(g, 31, 12 + o, 34, 26 + o, C.myellow, 0);
  g.rect(32, 27 + o, 36, 32, C.mdark); g.rect(32, 27 + o, 36, 27 + o, C.myellow2);
  for (const x of [32, 34, 36]) g.set(x, 33, C.mbody);
  g.set(31, 12 + o, C.mbody); g.set(24, 23 + o, C.mbody);
  g.rect(18, 12 + o, 21, 15 + o, L); g.rect(19, 13 + o, 20, 15 + o, C.myellow);
  g.rect(15, 15 + o, 24, 25 + o, L); g.rect(16, 16 + o, 23, 24 + o, C.myellow); g.rect(18, 17 + o, 23, 22 + o, C.mvisor);
  if (awake) g.rect(19, 19 + o, 22, 20 + o, C.mglow); else g.rect(19, 21 + o, 22, 21 + o, C.mdim);
  return g;
}
const HERO_ARM = {
  down: [[-11,-9,16,21,'hblue'], [-11,-9,22,23,'myellow'], [-12,-9,24,26,'hnavy']],
  up: [[-11,-9,9,14,'hblue'], [-11,-9,7,8,'myellow'], [-12,-9,4,6,'hnavy']],
  out: [[-13,-10,16,18,'hblue'], [-15,-13,17,19,'myellow'], [-18,-15,17,20,'hnavy']],
  guard: [[-11,-9,16,19,'hblue'], [-9,-7,17,19,'myellow'], [-8,-5,14,17,'hnavy']],
  carry: [[-11,-9,16,21,'hblue'], [-10,-8,22,23,'myellow'], [-9,-6,24,26,'hnavy']],
};
function heroArm(wings, side){
  if (wings === 'leftup') wings = side === 0 ? 'up' : 'down';
  else if (wings === 'rightup') wings = side === 1 ? 'up' : 'down';
  else if (wings === 'hold'){
    if (side === 1) return [[[9,11,16,19,'hblue'], [6,8,19,20,'myellow'], [4,7,17,20,'hnavy']], false];
    wings = 'down';
  }
  return [HERO_ARM[wings] || HERO_ARM.down, side === 1];
}
function renderMecha(p){
  if (p.form === 'dig') return renderExcavator(p);
  const g = new Grid(), L = C.mline;
  const bx = p.bx||0, sq = p.sq||0, tilt = p.tilt||0, look = p.look||0, nod = p.nod||0, prop = p.prop;
  const feet = prop === 'tub' ? 'tuck' : (p.feet||'stand'), hov = feet === 'dangle' ? -3 : 0;
  const eyesK = p.eyes||'open', alarm = eyesK === 'wide' || eyesK === 'worried', glow = alarm ? C.mred : C.mglow;
  const jet = p.jet||0, cx = 20 + bx;
  const up = feet === 'tuck' ? hov + 2 + (sq > 0 ? 1 : 0) : (p.by||0) + hov + (sq > 0 ? 1 : sq < 0 ? -1 : 0);
  const spread = feet === 'wide' ? 1 : 0, m = x => 2*cx - 1 - x;
  for (const side of [0, 1]){
    const lift = (feet === 'stepL' && side === 0) || (feet === 'stepR' && side === 1) ? 2 : 0;
    const bottom = 38 + hov - lift, d = side === 0 ? -spread : spread;
    const X = (x0, x1) => side === 0 ? [x0 + d, x1 + d] : [m(x1) + d, m(x0) + d];
    const [lx0, lx1] = X(cx - 5, cx - 2), top = 27 + up;
    g.rect(lx0 - 1, top, lx1 + 1, bottom - 3, L); g.rect(lx0, top + 1, lx1, bottom - 4, C.hblue);
    const edge = side === 0 ? lx0 : lx1; g.rect(edge, top + 1, edge, bottom - 4, C.hblue2);
    const knee = Math.floor((top + bottom) / 2) - 1; g.rect(lx0, knee, lx1, knee + 1, C.myellow);
    const [bx0, bx1] = X(cx - 6, cx - 2);
    g.rect(bx0 - 1, bottom - 4, bx1 + 1, bottom, L); g.rect(bx0, bottom - 3, bx1, bottom - 1, C.hnavy);
    g.rect(bx0, bottom - 3, bx1, bottom - 3, C.myellow);
    g.rect(bx0, bottom - 2, bx1, bottom - 2, C.hnavy2); g.set(side === 0 ? bx0 + 1 : bx1 - 1, bottom - 3, C.light);
    if (jet && hov){
      g.rect(bx0, bottom + 1, bx1, bottom + 1, C.white); g.rect(bx0, bottom + 2, bx1, bottom + 2, C.yuzu);
      g.rect(bx0 + 1, bottom + 3, bx1 - 1, bottom + 3, C.beak);
      if (jet === 2) g.rect(bx0 + 2, bottom + 4, bx1 - 2, bottom + 4, C.mred);
    }
  }
  const flap = p.flap || 0;
  const scarf = [[12, cx-7, cx-3], [13, cx-7, cx-4], [11, cx-11, cx-6], [12, cx-11, cx-7],
    [11+flap, cx-14, cx-10], [12+flap, cx-14, cx-11], [12+flap, cx-17, cx-13], [13+flap, cx-16, cx-14],
    [13+flap, cx-19, cx-16], [14+flap, cx-18, cx-17]];
  rows(g, scarf.map(([y, a, b]) => [y + up, a, b]), C.sred, L);
  scarf.forEach(([y, a, b], i) => { if (i % 2 === 1) g.rect(a, y + up, b, y + up, C.sred2); });
  g.set(cx - 10, 11 + up, C.sred3);
  const torso = [[15, cx - 7, cx + 6], ...[16,17,18,19].map(y => [y, cx - 8, cx + 7]),
    ...[20,21,22,23,24].map(y => [y, cx - 6, cx + 5]), ...[25,26,27].map(y => [y, cx - 5, cx + 4])];
  rows(g, torso.map(([y, a, b]) => [y + up, a, b]), C.hblue, L);
  g.rect(cx - 8, 16 + up, cx - 8, 19 + up, C.hblue3); g.rect(cx - 6, 20 + up, cx - 6, 24 + up, C.hblue3);
  g.rect(cx + 7, 16 + up, cx + 7, 19 + up, C.hblue2); g.rect(cx + 5, 20 + up, cx + 5, 24 + up, C.hblue2);
  g.rect(cx - 6, 15 + up, cx + 5, 15 + up, C.myellow);
  g.rect(cx - 4, 14 + up, cx + 3, 14 + up, C.sred); g.rect(cx - 2, 15 + up, cx + 1, 16 + up, C.sred);
  g.set(cx - 2, 16 + up, C.sred2); g.set(cx + 1, 16 + up, C.sred2);
  rows(g, [[17 + up, cx - 7, cx - 4], [18 + up, cx - 7, cx - 4]], C.hblue3, null, cx);
  g.rect(cx + 3, 17 + up, cx + 6, 18 + up, C.hblue);
  g.rect(cx - 3, 23 + up, cx + 2, 23 + up, C.hblue2);
  g.rect(cx - 5, 25 + up, cx + 4, 26 + up, C.myellow); g.rect(cx - 1, 25 + up, cx, 26 + up, C.hnavy);
  const hexa = [[17, cx - 1, cx], [18, cx - 2, cx + 1], [19, cx - 2, cx + 1], [20, cx - 2, cx + 1], [21, cx - 1, cx]];
  rows(g, hexa.map(([y, a, b]) => [y + up, a, b]), C.myellow, L);
  g.rect(cx - 1, 18 + up, cx, 20 + up, glow); g.set(cx - 1, 18 + up, C.white);
  [[cx - 3, 19], [cx + 2, 19]].forEach(([x, y]) => g.set(x, y + up, alarm ? C.mred : C.hglow2));
  const wings = prop === 'paper' ? 'carry' : (p.wings||'down');
  for (const side of [0, 1]){
    const [segs, mirror] = heroArm(wings, side);
    const boxes = segs.map(([x0, x1, y0, y1, col]) => mirror ? [m(cx + x1), m(cx + x0), y0 + up, y1 + up, col] : [cx + x0, cx + x1, y0 + up, y1 + up, col]);
    boxes.forEach(([x0, x1, y0, y1]) => g.rect(x0 - 1, y0 - 1, x1 + 1, y1 + 1, L));
    boxes.forEach(([x0, x1, y0, y1, col]) => {
      g.rect(x0, y0, x1, y1, C[col]);
      if (col === 'hnavy') g.rect(x0, y0, x1, y0, C.hnavy2);
      else if (col === 'hblue') g.rect(x0, y0, x0, y1, C.hblue3);
    });
  }
  for (const sx of [cx - 9, cx + 9]){
    g.ellipse(sx, 16 + up, 3, 2.4, L, 1); g.ellipse(sx, 16 + up, 3, 2.4, C.myellow2); g.ellipse(sx, 15.6 + up, 2.6, 1.8, C.myellow);
    g.rect(sx < cx ? sx - 2 : sx, 15 + up, sx < cx ? sx - 1 : sx + 1, 15 + up, C.light);
  }
  if (prop === 'cup'){ g.rect(cx + 3, 12 + up, cx + 8, 18 + up, L); g.rect(cx + 4, 13 + up, cx + 7, 17 + up, C.msteel2); g.rect(cx + 4, 15 + up, cx + 7, 15 + up, C.myellow); }
  const hy = up + nod, hx = cx + tilt, hat = p.hat||0;
  g.rect(hx - 2, hy + hat, hx + 1, 5 + hy, L); g.rect(hx - 1, 1 + hy + hat, hx, 5 + hy, C.myellow); g.rect(hx - 1, 1 + hy + hat, hx - 1, 5 + hy, C.light);
  for (const fx of [hx - 8, m(hx - 7)]){ g.rect(fx - 1, 6 + hy, fx + 2, 10 + hy, L); g.rect(fx, 7 + hy, fx + 1, 9 + hy, C.myellow); }
  const head = [[3, hx - 4, hx + 3], [4, hx - 5, hx + 4], ...[5,6,7,8,9,10,11].map(y => [y, hx - 6, hx + 5]), [12, hx - 5, hx + 4], [13, hx - 4, hx + 3]];
  rows(g, head.map(([y, a, b]) => [y + hy, a, b]), C.hblue, L);
  g.rect(hx - 6, 5 + hy, hx - 6, 10 + hy, C.hblue3); g.rect(hx + 5, 5 + hy, hx + 5, 10 + hy, C.hblue2);
  g.rect(hx - 1, 3 + hy, hx, 5 + hy, C.myellow);
  g.rect(hx - 4, 4 + hy, hx - 3, 4 + hy, C.hblue3); g.set(hx - 5, 5 + hy, C.hblue3); g.set(hx - 4, 5 + hy, C.white);
  const face = [[6, hx - 4, hx + 3], ...[7,8,9,10,11].map(y => [y, hx - 5, hx + 4]), [12, hx - 4, hx + 3]];
  rows(g, face.map(([y, a, b]) => [y + hy, a, b]), C.hnavy);
  const eyeL = [[hx-4,7],[hx-3,7],[hx-2,7],[hx-4,8],[hx-3,8],[hx-2,8],[hx-1,8],[hx-3,9],[hx-2,9],[hx-1,9]];
  eyeL.forEach(([x, y]) => { g.set(x + look, y + hy, C.hnavy2); g.set(m(x) + look, y + hy, C.hnavy2); });
  let lit;
  if (eyesK === 'wide') lit = [...eyeL, [hx-4,6], [hx-3,6]];
  else if (eyesK === 'blink') lit = [[hx-4,8],[hx-3,8],[hx-2,8],[hx-1,8]];
  else if (eyesK === 'happy') lit = [[hx-4,9],[hx-3,8],[hx-2,8],[hx-1,9]];
  else if (eyesK === 'closed'){ lit = []; for (let x = hx - 4; x < hx; x++){ g.set(x + look, 9 + hy, C.mdim); g.set(m(x) + look, 9 + hy, C.mdim); } }
  else if (eyesK === 'down') lit = [[hx-3,9],[hx-2,9],[hx-1,9],[hx-4,8],[hx-3,8]];
  else if (eyesK === 'worried') lit = [[hx-3,8],[hx-2,8],[hx-1,8],[hx-1,7],[hx-3,9],[hx-2,9],[hx-1,9]];
  else lit = eyeL;
  lit.forEach(([x, y]) => { const c = (!alarm && y === 7) ? C.hglow2 : glow; g.set(x + look, y + hy, c); g.set(m(x) + look, y + hy, c); });
  if (eyesK === 'open' || eyesK === 'wide' || eyesK === 'down'){ g.set(hx - 4 + look, 7 + hy, C.white); g.set(m(hx - 4) + look, 7 + hy, C.white); }
  g.rect(hx - 1, 11 + hy, hx, 11 + hy, p.beak === 'open' ? glow : C.hblue2);
  if (eyesK !== 'closed' || p.cheeks){ g.set(hx - 5, 10 + hy, C.cheek); g.set(hx + 4, 10 + hy, C.cheek); }
  const siren = p.siren || 0;
  if (siren){
    const lamp = siren === 1 ? C.mred : C.beak;
    g.rect(hx - 1, hy + hat, hx, 1 + hy + hat, lamp);
    const rays = siren === 1 ? [[hx-3,0],[hx+2,0],[hx-4,2],[hx+3,2]] : [[hx-3,1],[hx+2,1],[hx-2,0],[hx+1,0]];
    rays.forEach(([x, y]) => g.set(x, y + hy + hat, lamp));
  }
  if (prop === 'phones'){ g.ring(hx, 8 + hy, 8.5, 7, L, 4 + hy); for (const sx of [hx - 8, hx + 7]) g.rect(sx, 7 + hy, sx + 1, 9 + hy, C.mglow); }
  if (prop === 'paper'){
    paper(g, cx - 8, 24 + up, cx + 7, 28 + up);
    const tx = cx - 7 + 2 * ((p.scan || 0) % 8);
    line(g, hx - 2, 9 + hy, tx, 23 + up, C.mlaser, 0); line(g, hx + 1, 9 + hy, tx, 23 + up, C.mlaser, 0);
    g.rect(tx, 24 + up, tx, 28 + up, C.white);
  }
  if (prop === 'tub') tub(g, cx - 13, cx + 12, 31);
  return g;
}

const PETS = {duck:'安全帽小鸭', mecha:'工程机甲'};
const BADGE_AT = {duck:[33,5], mecha:[27,4]};
const HEAD_TOP = {duck:2, mecha:0};
function badgeAt(kind){ return BADGE_AT[kind] || BADGE_AT.duck; }
function render(p){ return p.kind === 'mecha' ? renderMecha(p) : renderDuck(p); }

/* ---------------- 小特效 ---------------- */
const FX = {
  heart:[['.XX.XX.','XXXXXXX','XXXXXXX','.XXXXX.','..XXX..','...X...'],'#ff4d6d'],
  note:[['..XXX','..X.X','..X..','..X..','XXX..','XXX..'],'#2f6fe0'],
  zed:[['XXXX','..X.','.X..','XXXX'],'#8c9bb5'],
  bang:[['XX','XX','XX','XX','..','XX'],'#ff3b30'],
  spark:[['..X..','..X..','XX.XX','..X..','..X..'],'#ffd43b'],
  drop:[['.X.','XXX','XXX','.X.'],'#7cc8ff'],
  steam:[['X.','.X','X.','.X'],'#ffffff'],
  dust:[['.XX.','XXXX','.XX.'],'#c7ced8'],
};
function fxGrid(name){
  const [rows, color] = FX[name], g = new Grid(rows[0].length + 2, rows.length + 2), on = new Set();
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch === 'X') on.add((x+1) + ',' + (y+1)); }));
  for (const k of on){ const [x,y] = k.split(',').map(Number);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (!on.has((x+dx)+','+(y+dy))) g.set(x+dx, y+dy, C.line); }
  for (const k of on){ const [x,y] = k.split(',').map(Number); g.set(x, y, color); }
  return g;
}

window.PetSprites = {GW, GH, C, Grid, render, renderDuck, renderMecha, fxGrid, FX, PETS, HEAD_TOP, badgeAt};
})();
