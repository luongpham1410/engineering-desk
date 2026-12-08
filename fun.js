/* ---------- 趣味层（第四十五版）：界面风格、三个彩蛋、完成任务时的一点彩纸 ----------
   干活的界面要安静、可靠；玩的东西藏起来，谁愿意找谁找。所以：
   · 什么都不设置的时候，这个文件对页面没有任何改动。
   · 风格在「设置」里选，跟着账号走（members.overview_prefs 里的 ui.skin）。样式在 fun.css：
     纸、白板、手绘、终端四套，每套有自己的纸面颜色、字体、圆角和阴影（第四十六版重做）。
   · 彩蛋有三个，找到一个记一个（ui.fun.found），设置里看得到进度，找到过的可以直接再玩：
       1 盖章手：键盘按 上上下下左右左右 B A。图纸一张张从传送带上过来，对准图签把章盖上。
       2 随手画：连点五下左上角的「工程协同台」。整个页面变成一张可以乱画的纸，画完就擦，不保存。
       3 打个招呼：不在输入框里的时候敲出 hello。所有头像一起晃两下。
   · 完成一条任务时撒一点彩纸，可以在设置里关掉。
   动画都看系统的「减少动态效果」：开了就不动。 */
const FX_SKINS = [['','标准'],['paper','纸'],['board','白板'],['hand','手绘'],['tech','终端']];
const FX_EGGS = [['stamp','盖章手','键盘按 上上下下左右左右，再按 B、A。'],['doodle','随手画','连点五下左上角的「工程协同台」。'],['wave','打个招呼','不在输入框里的时候，敲出 hello。']];
const fxCalm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function fxPrefs(){const saved = uiPref('fun') || {};return {found:Array.isArray(saved.found) ? saved.found : [],cheer:saved.cheer!==false};}
function fxSkin(){const saved = uiPref('skin');return FX_SKINS.some(([key])=>key===saved) ? saved : '';}

/* ---------- 界面风格 ---------- */
function applySkin(){
  const root = document.documentElement, skin = state?.user ? fxSkin() : '';
  if(skin) root.dataset.skin = skin;else delete root.dataset.skin;
}
// 强调色是每次画页面时套上去的，风格跟着一起套。
if(typeof applyAccent==='function'){
  const accentBefore = applyAccent;
  applyAccent = function(){accentBefore();applySkin();};
}

/* ---------- 设置里的那一栏 ---------- */
function funSettings(){
  const skin = fxSkin(), prefs = fxPrefs();
  const skins = FX_SKINS.map(([key,label])=>`<button type="button" class="fx-skin" data-action="view-fx-skin" data-id="${key || 'std'}" aria-pressed="${skin===key}"><span class="fx-prev is-${key || 'std'}" aria-hidden="true"></span><span>${label}</span></button>`).join('');
  const found = FX_EGGS.filter(([key])=>prefs.found.includes(key));
  const eggs = `<div class="fx-eggs"><span>彩蛋 <b>${found.length}/${FX_EGGS.length}</b></span>${found.map(([key,label])=>`<button type="button" class="fx-egg" data-action="view-fx-play" data-id="${key}">${label}</button>`).join('')}${found.length < FX_EGGS.length ? '<button type="button" class="text-button" data-action="view-fx-hints">给点提示</button>' : ''}</div>`;
  // 第五十九版：界面风格、主题各是一栏（theme.js 给出主题那一栏），彩纸和彩蛋在它们下面，不属于哪一栏。
  return `<div class="fx-all"><fieldset class="fx-set"><legend>界面风格</legend><div class="fx-skins" role="group" aria-label="界面风格">${skins}</div></fieldset>${typeof themeSettings==='function' ? themeSettings() : ''}<div class="fx-more"><label class="fx-opt"><input type="checkbox" data-fx-cheer${prefs.cheer ? ' checked' : ''}><span>完成任务时撒一点彩纸</span></label>${eggs}</div></div>`;
}
function fxSettingsRefresh(){
  const box = dialog.open && dialog.querySelector('.fx-all');
  if(box) box.outerHTML = funSettings();
}
document.addEventListener('change',event=>{
  if(!event.target.matches?.('[data-fx-cheer]')) return;
  uiPrefSet('fun',{...fxPrefs(),cheer:event.target.checked});
});
function fxFound(key){
  const prefs = fxPrefs();
  if(prefs.found.includes(key)) return;
  const found = [...prefs.found,key];
  uiPrefSet('fun',{...prefs,found});
  showToast(`找到一个彩蛋（${found.length}/${FX_EGGS.length}）`);
}
function funAction(button,action,id){
  switch(action){
    case 'fx-skin':
      uiPrefSet('skin',id==='std' ? null : id);
      applySkin();
      fxSettingsRefresh();
      return true;
    case 'fx-hints': {
      const box = button.closest('.fx-eggs'), prefs = fxPrefs();
      if(box && !box.querySelector('.fx-hints')) box.insertAdjacentHTML('beforeend',`<ol class="fx-hints">${FX_EGGS.filter(([key])=>!prefs.found.includes(key)).map(([,,hint])=>`<li>${hint}</li>`).join('')}</ol>`);
      button.remove();
      return true;
    }
    case 'fx-play':
      if(id==='stamp') fxStampGame();
      else if(id==='doodle'){closeDialog();setTimeout(fxDoodle,180);}
      else if(id==='wave'){closeDialog();setTimeout(fxWave,180);}
      return true;
    case 'fx-again': fxStampGame();return true;
    default: return false;
  }
}

/* ---------- 彩纸 ---------- */
function fxCheer(x=window.innerWidth/2,y=window.innerHeight*.38){
  if(fxCalm() || !fxPrefs().cheer) return;
  const colors = ['var(--blue)','var(--ok)','var(--amber)','var(--danger)','var(--step)'];
  const box = document.createElement('div');
  box.className = 'fx-cheer';
  box.setAttribute('aria-hidden','true');
  box.style.transform = `translate(${x}px,${y}px)`;
  for(let i = 0;i < 44;i++){
    const angle = Math.PI*(1.05+Math.random()*.9), reach = 80+Math.random()*190;
    const piece = document.createElement('i');
    piece.style.cssText = `--c:${colors[i % colors.length]};--x:${Math.round(Math.cos(angle)*reach)}px;--y:${Math.round(Math.sin(angle)*reach+90)}px;--r:${Math.round(Math.random()*720-360)}deg;--d:${(Math.random()*.08).toFixed(2)}s`;
    box.append(piece);
  }
  // 弹窗开着的时候放进弹窗里（弹窗在浏览器的最上层，放在页面里会被它盖住，看不见）。
  (dialog.open ? dialog : document.body).append(box);
  setTimeout(()=>box.remove(),1400);
}
// 完成一条任务就撒：任务弹窗里点「完成任务」、看板上拖到「已完成」、清单和卡片上打勾，都算。从指针所在的位置撒出来。
const fxAt = {x:0,y:0,t:0};
document.addEventListener('pointerup',event=>{Object.assign(fxAt,{x:event.clientX,y:event.clientY,t:Date.now()});},true);
function fxCheerHere(){
  const fresh = Date.now()-fxAt.t < 5000;
  fxCheer(fresh ? fxAt.x : undefined,fresh ? fxAt.y : undefined);
}
if(typeof showToast==='function'){
  const toastBefore = showToast;
  showToast = function(message,error=false){
    toastBefore(message,error);
    if(!error && message==='任务已完成') fxCheerHere();
  };
}
if(typeof moveTask==='function'){
  const moveBefore = moveTask;
  const statusOf = id => {const key = String(id);return key[0]==='p' ? (state.personal_tasks || []).find(t=>String(t.id)===key.slice(1))?.status : fromId(state.tasks,key)?.status;};
  moveTask = async function(id,status){
    const was = statusOf(id);
    await moveBefore(id,status);
    if(status==='done' && was!=='done' && statusOf(id)==='done') fxCheerHere();
  };
}

/* ---------- 彩蛋三：打个招呼 ---------- */
function fxWave(){
  document.documentElement.classList.add('fx-wave');
  setTimeout(()=>document.documentElement.classList.remove('fx-wave'),2200);
  showToast('大家向你问好。');
}

/* ---------- 彩蛋二：随手画 ----------
   一层透明的画布盖在页面上。三种颜色，画错了清空，按 Esc 或者「画完了」收起来。什么都不保存。 */
let fxPad = null;
function fxDoodleClose(){
  if(!fxPad) return;
  fxPad.canvas.remove();
  fxPad.bar.remove();
  document.removeEventListener('keydown',fxPad.key,true);
  fxPad = null;
}
function fxDoodle(){
  if(fxPad) return fxDoodleClose();
  const canvas = document.createElement('canvas'), ratio = window.devicePixelRatio || 1;
  canvas.className = 'fx-pad';
  canvas.width = Math.round(window.innerWidth*ratio);
  canvas.height = Math.round(window.innerHeight*ratio);
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio,ratio);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  const look = getComputedStyle(document.documentElement);
  const inks = ['--text','--blue','--danger'].map(name=>look.getPropertyValue(name).trim() || '#292A2E');
  ctx.strokeStyle = inks[1];
  const bar = document.createElement('div');
  bar.className = 'fx-padbar';
  bar.innerHTML = `<span>随手画</span>${inks.map((ink,i)=>`<button type="button" class="fx-ink" data-ink="${i}" style="--c:${ink}" aria-pressed="${i===1}" aria-label="换颜色" title="换颜色"></button>`).join('')}<button type="button" class="button compact" data-pad="clear">清空</button><button type="button" class="button primary compact" data-pad="done">画完了</button>`;
  let drawing = false;
  canvas.addEventListener('pointerdown',event=>{drawing = true;canvas.setPointerCapture(event.pointerId);ctx.beginPath();ctx.moveTo(event.clientX,event.clientY);});
  canvas.addEventListener('pointermove',event=>{if(drawing){ctx.lineTo(event.clientX,event.clientY);ctx.stroke();}});
  canvas.addEventListener('pointerup',()=>{drawing = false;});
  bar.addEventListener('click',event=>{
    const ink = event.target.closest('[data-ink]'), act = event.target.closest('[data-pad]')?.dataset.pad;
    if(ink){ctx.strokeStyle = inks[Number(ink.dataset.ink)];bar.querySelectorAll('.fx-ink').forEach(el=>el.setAttribute('aria-pressed',String(el===ink)));}
    if(act==='clear') ctx.clearRect(0,0,canvas.width,canvas.height);
    if(act==='done') fxDoodleClose();
  });
  const key = event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();fxDoodleClose();}};
  document.addEventListener('keydown',key,true);
  document.body.append(canvas,bar);
  fxPad = {canvas,bar,key};
  bar.querySelector('[data-pad=done]').focus({preventScroll:true});
}

/* ---------- 彩蛋一：盖章手 ----------
   图纸从左往右在传送带上走，章停在中间。图签（图纸右下角的小格）走到章的正下方时按空格或者点一下：
   盖在图签里得 1 分，正中得 2 分；盖空了、或者让一张没盖章的图纸走掉，记一次失误，三次结束。越往后越快。
   这是照着这里每天做的事（给图纸盖受控章）自己编的小游戏，最高分记在这台电脑上。 */
let fxGame = null;
function fxStampStop(){
  if(!fxGame) return;
  cancelAnimationFrame(fxGame.frame);
  document.removeEventListener('keydown',fxGame.key,true);
  fxGame = null;
}
function fxStampGame(){
  fxStampStop();
  const W = 640, H = 260, BELT = 196, STAMP_X = W/2;
  openDialog('盖章手',`<div class="fx-game"><canvas width="${W*2}" height="${H*2}" aria-label="盖章手：图签走到章下面时按空格"></canvas><p><kbd>空格</kbd> 或点一下画面盖章。盖在图签里得分，三次失误结束。</p></div>`,{footer:`<button type="button" class="button" data-action="view-fx-again">重新开始</button>${btn('关闭','close',{primary:true})}`});
  const canvas = dialog.querySelector('.fx-game canvas'), ctx = canvas.getContext('2d');
  ctx.scale(2,2);
  const look = getComputedStyle(document.documentElement), color = name => look.getPropertyValue(name).trim();
  const ink = color('--text'), soft = color('--muted'), line = color('--line'), paper = color('--panel'), red = color('--danger'), blue = color('--blue');
  let best = 0;
  try{best = Number(localStorage.getItem('desk.fx.stamp')) || 0;}catch{/* 记不了就从零开始 */}
  const game = fxGame = {sheets:[],score:0,miss:0,speed:150,next:0,press:0,marks:[],over:false,started:false,last:0,frame:0,key:null,note:''};
  const sheetW = 150, sheetH = 104, zone = sheetW-30;      // 图签中心离图纸左边的距离
  const stamp = () => {
    if(game.over) return;
    if(!game.started){game.started = true;return;}
    game.press = 1;
    const hit = game.sheets.find(s=>!s.sealed && Math.abs(s.x+zone-STAMP_X) <= 16);
    if(hit){
      const exact = Math.abs(hit.x+zone-STAMP_X) <= 5;
      hit.sealed = true;hit.off = STAMP_X-(hit.x+zone);
      game.score += exact ? 2 : 1;
      game.note = exact ? '+2' : '+1';
      game.speed = Math.min(420,game.speed+9);
    }else{
      game.miss += 1;game.note = '';
      game.marks.push({x:STAMP_X,life:1});
    }
    game.noteLife = 1;
  };
  const draw = now => {
    if(fxGame!==game) return;
    const dt = Math.min(.05,(now-(game.last || now))/1000);
    game.last = now;
    if(game.started && !game.over){
      game.next -= dt;
      if(game.next <= 0){game.sheets.push({x:-sheetW,sealed:false,off:0});game.next = (sheetW+70+Math.random()*120)/game.speed;}
      for(const s of game.sheets) s.x += game.speed*dt;
      const gone = game.sheets.filter(s=>s.x > W);
      game.miss += gone.filter(s=>!s.sealed).length;
      game.sheets = game.sheets.filter(s=>s.x <= W);
      if(game.miss >= 3){
        game.over = true;
        if(game.score > best){best = game.score;try{localStorage.setItem('desk.fx.stamp',String(best));}catch{/* 同上 */}}
      }
    }
    game.press = Math.max(0,game.press-dt*7);
    game.noteLife = Math.max(0,(game.noteLife || 0)-dt*1.6);
    for(const m of game.marks) m.life -= dt*.9;
    game.marks = game.marks.filter(m=>m.life > 0);
    ctx.clearRect(0,0,W,H);
    // 传送带
    ctx.strokeStyle = line;ctx.lineWidth = 2;
    ctx.beginPath();ctx.moveTo(0,BELT);ctx.lineTo(W,BELT);ctx.moveTo(0,BELT+14);ctx.lineTo(W,BELT+14);ctx.stroke();
    const roll = game.started && !game.over ? (now/1000*game.speed) % 40 : 0;
    for(let x = roll-40;x < W;x += 40){ctx.beginPath();ctx.arc(x,BELT+7,4,0,Math.PI*2);ctx.stroke();}
    // 盖空的印子
    for(const m of game.marks){ctx.globalAlpha = Math.max(0,m.life)*.5;ctx.strokeStyle = red;ctx.beginPath();ctx.arc(m.x,BELT-6,11,0,Math.PI*2);ctx.stroke();ctx.globalAlpha = 1;}
    // 图纸
    for(const s of game.sheets){
      const top = BELT-sheetH-2;
      ctx.fillStyle = paper;ctx.strokeStyle = ink;ctx.lineWidth = 1.5;
      ctx.fillRect(s.x,top,sheetW,sheetH);ctx.strokeRect(s.x,top,sheetW,sheetH);
      ctx.lineWidth = 1;ctx.strokeStyle = line;
      ctx.strokeRect(s.x+8,top+8,sheetW-16,sheetH-16);
      ctx.strokeRect(s.x+18,top+20,52,34);ctx.strokeRect(s.x+78,top+20,34,18);
      ctx.beginPath();ctx.moveTo(s.x+18,top+66);ctx.lineTo(s.x+92,top+66);ctx.stroke();
      ctx.strokeStyle = soft;
      ctx.strokeRect(s.x+sheetW-52,top+sheetH-36,44,28);                // 图签
      if(s.sealed){
        const cx = s.x+zone+s.off, cy = top+sheetH-22;
        ctx.strokeStyle = red;ctx.lineWidth = 2;
        ctx.beginPath();ctx.arc(cx,cy,11,0,Math.PI*2);ctx.stroke();
        ctx.beginPath();ctx.moveTo(cx-5,cy);ctx.lineTo(cx+5,cy);ctx.moveTo(cx,cy-5);ctx.lineTo(cx,cy+5);ctx.stroke();
      }
    }
    // 章
    const down = game.press*34, sy = 34+down;
    ctx.strokeStyle = soft;ctx.lineWidth = 1;ctx.setLineDash([3,5]);
    ctx.beginPath();ctx.moveTo(STAMP_X,sy+30);ctx.lineTo(STAMP_X,BELT-40);ctx.stroke();ctx.setLineDash([]);
    ctx.fillStyle = blue;ctx.fillRect(STAMP_X-7,sy-26,14,34);
    ctx.fillStyle = red;ctx.beginPath();ctx.arc(STAMP_X,sy+16,13,0,Math.PI*2);ctx.fill();
    // 分数
    ctx.fillStyle = ink;ctx.font = '600 15px system-ui, "Microsoft YaHei UI", sans-serif';ctx.textAlign = 'left';
    ctx.fillText(String(game.score),16,28);
    ctx.fillStyle = soft;ctx.font = '12px system-ui, "Microsoft YaHei UI", sans-serif';
    ctx.fillText(`${fxText('最高')} ${Math.max(best,game.score)}`,16,46);
    for(let i = 0;i < 3;i++){ctx.strokeStyle = i < 3-game.miss ? red : line;ctx.lineWidth = 2;ctx.beginPath();ctx.arc(W-22-i*24,24,8,0,Math.PI*2);ctx.stroke();}
    if(game.noteLife > 0 && game.note){ctx.globalAlpha = game.noteLife;ctx.fillStyle = red;ctx.font = '600 16px system-ui, sans-serif';ctx.textAlign = 'center';ctx.fillText(game.note,STAMP_X+34,70-(1-game.noteLife)*18);ctx.globalAlpha = 1;}
    if(!game.started || game.over){
      ctx.textAlign = 'center';ctx.fillStyle = ink;ctx.font = '600 17px system-ui, "Microsoft YaHei UI", sans-serif';
      ctx.fillText(game.over ? `${fxText('结束')} · ${game.score} ${fxText('分')}` : fxText('按空格开始'),W/2,H/2-36);
    }
    game.frame = requestAnimationFrame(draw);
  };
  game.key = event => {
    if(event.code!=='Space' || !dialog.open) return;
    event.preventDefault();event.stopPropagation();
    stamp();
  };
  document.addEventListener('keydown',game.key,true);
  canvas.addEventListener('pointerdown',event=>{event.preventDefault();stamp();});
  dialog.addEventListener('close',fxStampStop,{once:true});
  game.frame = requestAnimationFrame(draw);
}
// 画布里的几个字也跟着界面语言走。
function fxText(text){return typeof window.I18N_EN==='object' && document.documentElement.lang==='en' ? (window.I18N_EN[text] || text) : text;}

/* ---------- 怎么找到它们 ---------- */
const FX_CODE = ['ArrowUp','ArrowUp','ArrowDown','ArrowDown','ArrowLeft','ArrowRight','ArrowLeft','ArrowRight','b','a'];
let fxKeys = [], fxTyped = '', fxBrand = [];
document.addEventListener('keydown',event=>{
  if(!state?.user || event.ctrlKey || event.metaKey || event.altKey) return;
  if(event.target.closest?.('input,textarea,select,[contenteditable=true]')) return;
  if(dialog.open || fxPad) return;
  fxKeys = [...fxKeys,event.key.length===1 ? event.key.toLowerCase() : event.key].slice(-FX_CODE.length);
  if(fxKeys.length===FX_CODE.length && fxKeys.every((key,i)=>key===FX_CODE[i])){
    fxKeys = [];
    event.preventDefault();
    fxFound('stamp');
    fxStampGame();
    return;
  }
  if(event.key.length===1){
    fxTyped = (fxTyped+event.key.toLowerCase()).slice(-5);
    if(fxTyped==='hello'){fxTyped = '';fxFound('wave');fxWave();}
  }
});
document.addEventListener('click',event=>{
  if(!event.target.closest?.('.lk-brand')) return;
  const now = Date.now();
  fxBrand = [...fxBrand.filter(at=>now-at < 2200),now];
  if(fxBrand.length >= 5){
    fxBrand = [];
    event.preventDefault();
    fxFound('doodle');
    fxDoodle();
  }
},true);
applySkin();
