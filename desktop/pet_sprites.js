/* 桌宠像素画（安全帽小鸭 + 柚子卡皮巴拉）—— desk_pet.py 里 render() 的逐像素移植。
   改形象时两边一起改；mac_pet.html 和 duck-preview.html 都加载这个文件。
   导出到 window.PetSprites：{GW, GH, C, Grid, render, fxGrid, FX, PETS, HEAD_TOP, badgeAt} */
(function(){
const GW = 40, GH = 40;
const C = {line:'#4a3212',body:'#ffd43b',shade:'#f0b400',light:'#fff3b0',beak:'#ff8c1a',beak2:'#d9650b',
  eye:'#24180a',white:'#ffffff',cheek:'#ff9eaa',hat:'#2f6fe0',hat2:'#1c4fb8',stripe:'#e8eef9',cup:'#f4f7fb',tea:'#8fd3ff',
  print:'#2f6fe0',print2:'#1c4fb8',wood:'#c98a4b',wood2:'#a86b34',water:'#8fd3ff',
  capy:'#b5835a',capy2:'#8f6140',capy3:'#6e4a2f',capy4:'#cfa277',nose:'#3b2414',yuzu:'#ffb703',leaf:'#52b788'};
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

/* ---------------- 卡皮巴拉（侧面，头顶柚子） ---------------- */
function capyEye(g, kind, x0, y0){
  const e = C.eye, w = C.white;
  if (kind === 'blink' || kind === 'closed') g.rect(x0, y0+1, x0+1, y0+1, e);
  else if (kind === 'happy') [[x0-1,y0+1],[x0,y0],[x0+1,y0],[x0+2,y0+1]].forEach(([x,y]) => g.set(x,y,e));
  else if (kind === 'wide'){ g.rect(x0, y0-1, x0+1, y0+1, e); g.set(x0+1, y0-1, w); }
  else if (kind === 'down'){ g.rect(x0, y0+1, x0+1, y0+1, e); g.set(x0, y0, C.capy2); }
  else {
    g.rect(x0, y0, x0+1, y0+1, e); g.set(x0+1, y0, w);
    if (kind === 'worried'){ g.set(x0-1, y0-1, e); g.set(x0, y0-2, e); }
  }
}
function renderCapy(p){
  const g = new Grid(), L = C.line;
  const bx = p.bx||0, by = p.by||0, sq = p.sq||0, tilt = p.tilt||0, nod = p.nod||0, prop = p.prop;
  const feet = prop === 'tub' ? 'tuck' : (p.feet||'stand'), wings = p.wings||'down';
  const bcx = 17 + bx, bcy = 29 + by, brx = 12.5 + sq*.6, bry = 7.5 - sq*.8;
  const hx = 29 + bx + Math.max(-1, Math.min(1, tilt));
  const hy = 22 + by + nod + (sq > 0 ? 1 : sq < 0 ? -1 : 0), hat = p.hat||0;
  const top = T(bcy + 3), xs = [bcx-10, bcx-6, bcx+5, bcx+8];
  const raised = ({up:[3], out:[3], leftup:[2], rightup:[3], hold:[3]})[wings] || [];
  const legs = [], paws = [];
  if (feet !== 'tuck'){
    xs.forEach((x, i) => {
      if (raised.includes(i)){ paws.push([x+3, bcy-1, 1.6, 2.6]); return; }
      let bottom = GH - 2;
      if (feet === 'dangle') bottom = top + 6;
      else if ((feet === 'stepL' && (i === 0 || i === 3)) || (feet === 'stepR' && (i === 1 || i === 2))) bottom -= 1;
      legs.push([x, top, x+2, bottom]);
    });
  }
  legs.forEach(([x0,y0,x1,y1]) => g.rect(x0-1, y0, x1+1, y1+1, L));
  paws.forEach(q => g.ellipse(...q, L, 1));
  g.ellipse(bcx, bcy, brx, bry, L, 1); g.ellipse(hx, hy, 7.2, 6.2, L, 1); g.ellipse(hx+4.5, hy+2.5, 4.2, 4.2, L, 1);
  g.ellipse(hx-4, hy-6, 1.7, 1.9, L, 1); g.ellipse(hx-1, hy-8+hat, 2.6, 2.4, L, 1);
  legs.forEach(([x0,y0,x1,y1]) => { g.rect(x0, y0, x1, y1, C.capy2); g.rect(x0, y1, x1, y1, C.capy3); });
  g.ellipse(bcx, bcy, brx, bry, C.capy2); g.ellipse(bcx+.5, bcy-1, brx-.8, bry-1.2, C.capy);
  g.ellipse(bcx+1, bcy+3.8, brx*.55, 2.0, C.capy4);
  [[-7,-3],[-3,-5],[2,-4],[-9,1],[5,-2]].forEach(([dx,dy]) => g.set(bcx+dx, bcy+dy, C.capy2));
  paws.forEach(q => g.ellipse(...q, C.capy2));
  g.ellipse(hx, hy, 7.2, 6.2, C.capy); g.ellipse(hx+4.5, hy+2.5, 4.2, 4.2, C.capy);
  g.ellipse(hx-4, hy-6, 1.7, 1.9, C.capy2); g.set(hx-4, hy-6, C.capy3);
  g.rect(hx+7, hy, hx+8, hy+1, C.nose); g.set(hx+6, hy+1, C.nose);
  g.ellipse(hx-1, hy-8+hat, 2.6, 2.4, C.yuzu); g.set(hx-2, hy-9+hat, C.light); g.set(hx-1, hy-10+hat, C.line);
  g.set(hx, hy-11+hat, C.leaf); g.set(hx+1, hy-11+hat, C.leaf); g.set(hx+1, hy-10+hat, C.leaf);
  capyEye(g, p.eyes||'open', hx+1, hy-2);
  if (p.beak === 'open'){ g.rect(hx+5, hy+5, hx+7, hy+6, C.eye); g.set(hx+6, hy+6, C.cheek); }
  else g.rect(hx+5, hy+5, hx+7, hy+5, C.capy3);
  if (p.eyes !== 'closed' || p.cheeks){ g.set(hx+1, hy+2, C.cheek); g.set(hx+2, hy+2, C.cheek); }
  if (prop === 'cup'){ g.rect(hx+3, hy+7, hx+8, hy+12, L); g.rect(hx+4, hy+8, hx+7, hy+11, C.cup); g.rect(hx+4, hy+8, hx+7, hy+9, C.tea); }
  if (prop === 'paper') paper(g, bcx+6, GH-7, bcx+19, GH-3);
  if (prop === 'tub') tub(g, bcx-14, bcx+15, 30);
  if (prop === 'phones'){ g.ring(hx, hy-1, 8, 8.5, L, hy-2); g.ellipse(hx-5.5, hy, 1.8, 2.6, L, 1); g.ellipse(hx-5.5, hy, 1.8, 2.6, C.hat2); }
  if ((p.face || 1) < 0) g.px.forEach(row => row.reverse());
  return g;
}

const PETS = {duck:'安全帽小鸭', capy:'柚子卡皮巴拉'};
const BADGE_AT = {duck:[33,5], capy:[33,13]};
const HEAD_TOP = {duck:2, capy:10};
function badgeAt(kind, face){ const [x, y] = BADGE_AT[kind] || BADGE_AT.duck; return kind === 'capy' && face < 0 ? [GW-1-x, y] : [x, y]; }
function render(p){ return p.kind === 'capy' ? renderCapy(p) : renderDuck(p); }

/* ---------------- 小特效 ---------------- */
const FX = {
  heart:[['.XX.XX.','XXXXXXX','XXXXXXX','.XXXXX.','..XXX..','...X...'],'#ff4d6d'],
  note:[['..XXX','..X.X','..X..','..X..','XXX..','XXX..'],'#2f6fe0'],
  zed:[['XXXX','..X.','.X..','XXXX'],'#8c9bb5'],
  bang:[['XX','XX','XX','XX','..','XX'],'#ff3b30'],
  spark:[['..X..','..X..','XX.XX','..X..','..X..'],'#ffd43b'],
  drop:[['.X.','XXX','XXX','.X.'],'#7cc8ff'],
  steam:[['X.','.X','X.','.X'],'#ffffff'],
};
function fxGrid(name){
  const [rows, color] = FX[name], g = new Grid(rows[0].length + 2, rows.length + 2), on = new Set();
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch === 'X') on.add((x+1) + ',' + (y+1)); }));
  for (const k of on){ const [x,y] = k.split(',').map(Number);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (!on.has((x+dx)+','+(y+dy))) g.set(x+dx, y+dy, C.line); }
  for (const k of on){ const [x,y] = k.split(',').map(Number); g.set(x, y, color); }
  return g;
}

window.PetSprites = {GW, GH, C, Grid, render, renderDuck, renderCapy, fxGrid, FX, PETS, HEAD_TOP, badgeAt};
})();
