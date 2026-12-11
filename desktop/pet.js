/* 桌宠前端：与服务端同源，复用同一份登录 Cookie。
   每 8 秒拉一次 /api/state，比出“新增的待办”，通过气泡 + 桌面外壳原生提醒推送。
   窗口尺寸由本页说了算：算出需要多大就报给外壳，外壳按猫咪轮廓裁窗口区域。 */
(() => {
  const POLL = 8000;
  const KEY = 'engineering.pet.known.v2.';
  const ALARM_KEY = 'engineering.pet.alarm-fired.v1.';
  const alarmFiredMemory = new Set();
  const bubble = document.getElementById('bubble');
  const body = document.getElementById('bubble-body');
  const title = document.getElementById('bubble-title');
  const dot = document.getElementById('bubble-dot');
  const pet = document.getElementById('pet');
  const badge = document.getElementById('badge');

  /* ---------- 缩放 ---------- */
  const PET_H = 190, GAP = 6, MIN_W = 232;
  const scaleFromQuery = () => {
    const raw = Number(new URLSearchParams(location.search).get('k'));
    return Number.isFinite(raw) && raw >= 0.7 && raw <= 1.8 ? raw : 1;
  };
  let K = scaleFromQuery();
  function applyK(value) {
    K = Math.max(0.7, Math.min(1.8, Number(value) || 1));
    document.documentElement.style.setProperty('--k', String(K));
  }
  applyK(K);

  const view = { user: null, todos: [], known: null, open: false, online: true, checking: false, fresh: [] };
  const canvas = pet.querySelector('canvas');
  const ctx = canvas.getContext('2d',{willReadFrequently:true});
  const run = [120,120,120,120,120,120,120,220];
  const timings = [[280,110,110,140,140,320],run,run,[140,140,140,280]];
  const frames = new Map();
  const portrait = pet.querySelector('.pet-img');
  let native = false, smoothBadge = false, defaultTick = 0, lastFrame = null;
  let skin = '', sheet = null, frameTimer, clipTick, retryAfter = 0, frame = 0, row = 0, mask = '';
  function prepareNativeFrame(){
    const {width,height} = canvas;
    const bitmap = ctx.getImageData(0,0,width,height), pixels = bitmap.data;
    const solid = new Uint8Array(width*height);
    const strips = [];
    for(let y=0;y<height;y++){
      let start = -1;
      for(let x=0;x<=width;x++){
        const opaque = x<width && pixels[(y*width+x)*4+3]>=100;
        if(opaque){solid[y*width+x]=1;pixels[(y*width+x)*4+3]=255;if(start<0) start=x;}
        if(!opaque && start>=0){strips.push(String.fromCharCode(y,start,x));start=-1;}
      }
    }
    // Win32 clips a binary region. Extend the edge color under it so fractional
    // scaling never blends the retained pixels with WebView2's white backing.
    for(let pass=1;pass<=3;pass++){
      const near=j=>solid[j]>0 && solid[j]<=pass;
      for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const i=y*width+x;
        if(solid[i])continue;
        const j=x&&near(i-1)?i-1:x+1<width&&near(i+1)?i+1:y&&near(i-width)?i-width:y+1<height&&near(i+width)?i+width:-1;
        if(j<0)continue;
        pixels.copyWithin(4*i,4*j,4*j+3);pixels[4*i+3]=255;solid[i]=pass+1;
      }
    }
    const tile=document.createElement('canvas');tile.width=width;tile.height=height;
    tile.getContext('2d').putImageData(bitmap,0,0);
    return {mask:btoa(strips.join('')),tile};
  }
  function paintFrame(source,key,...rect){
    let prepared=native && frames.get(key);
    if(!prepared){
      ctx.clearRect(0,0,192,208);
      ctx.drawImage(source,...rect,0,0,192,208);
      if(!native)return;
      prepared=prepareNativeFrame();frames.set(key,prepared);
    }
    mask=prepared.mask;
    ctx.clearRect(0,0,192,208);
    // The native clip changes asynchronously. Keep the outgoing pose behind
    // the new one until its old outline has been replaced.
    if(lastFrame && lastFrame!==prepared)ctx.drawImage(lastFrame.tile,0,0);
    ctx.drawImage(prepared.tile,0,0);lastFrame=prepared;
  }
  function defaultFrame(){
    if(!native || sheet || !portrait.naturalWidth)return;
    paintFrame(portrait,'default',0,0,portrait.naturalWidth,portrait.naturalHeight);
    pet.classList.add('native-portrait');
    // Keep the built-in portrait's floating animation and its clickable outline together.
    cancelAnimationFrame(defaultTick);
    let last='';
    const follow=()=>{
      if(sheet)return;
      const meta=reportMeta(), position=JSON.stringify([meta.pet,meta.badge,meta.bubble]);
      if(position!==last){last=position;callApi('pet_frame',meta);}
      defaultTick=requestAnimationFrame(follow);
    };
    follow();
  }
  portrait.addEventListener('load',defaultFrame);
  function drawFrame(){
    clearTimeout(frameTimer);
    if(!sheet) return;
    const delays = timings[row];
    paintFrame(sheet,row*8+frame,frame*192,row*208,192,208);
    if(native){
      // A native region can reach the desktop before WebView2 presents its canvas.
      // Leave one paint between drawing the new pose and revealing its outline.
      cancelAnimationFrame(clipTick);
      clipTick=requestAnimationFrame(()=>{clipTick=requestAnimationFrame(()=>callApi('pet_frame',reportMeta()));});
    }
    const delay = delays[frame];
    frame = (frame+1) % delays.length;
    if(!frame && row===3) row=0;
    if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches) frameTimer = setTimeout(drawFrame,delay);
  }
  function applySkin(id){
    id = id || '';
    if(skin === id && (!retryAfter || Date.now()<retryAfter)) return;
    skin = id; sheet = null; retryAfter = 0; frame = 0; row = 0; mask=''; frames.clear();lastFrame=null;
    clearTimeout(frameTimer);cancelAnimationFrame(clipTick);
    pet.classList.remove('custom','native-portrait');defaultFrame();syncSize();
    if(!id) return;
    const img = new Image();
    img.onload = ()=>{if(skin===id){sheet=img;lastFrame=null;pet.classList.add('custom');drawFrame();syncSize();}};
    img.onerror = ()=>{if(skin===id) retryAfter=Date.now()+30000;};
    img.src = `/api/pets/${encodeURIComponent(id)}/atlas`;
  }

  /* ---------- 与桌面外壳通信（在普通浏览器里自动降级） ---------- */
  function callApi(name, ...args) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (value) => { if (!done) { done = true; resolve(value); } };
      const fire = () => {
        try {
          const fn = window.pywebview && window.pywebview.api && window.pywebview.api[name];
          if (typeof fn !== 'function') return finish(null);
          Promise.resolve(fn(...args)).then(finish).catch(() => finish(null));
        } catch (error) { finish(null); }
      };
      if (window.pywebview && window.pywebview.api) fire();
      else {
        window.addEventListener('pywebviewready', fire, { once: true });
        setTimeout(() => { if (!window.pywebview || !window.pywebview.api) finish(null); }, 6000);
      }
    });
  }

  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));

  function shortTime(value) {
    if (!value) return '';
    const text = String(value).replace('T', ' ');
    return text.length > 10 ? `${text.slice(5, 10)} ${text.slice(11, 16)}` : text.slice(5, 10);
  }
  function late(item) {
    const now = new Date();
    const today = [now.getFullYear(), now.getMonth()+1, now.getDate()].map(n => String(n).padStart(2,'0')).join('-');
    return Boolean(item.due) && String(item.due).slice(0,10) < today;
  }

  /* ---------- 待办口径与网页端保持一致：任务 / 图纸包 / 单张图纸 ---------- */
  function collect(st) {
    const todos = [];
    if (!st || !st.user) return todos;
    const projects = new Map((st.projects || []).map((p) => [p.id, p]));
    const projectName = (id) => (projects.get(id) || {}).name || '';
    for (const request of st.dispatch_requests || []) {
      if (request.needs_ack) {
        todos.push({ key: `dispatch-rejected:${request.id}`, kind: 'dispatch', id: request.id, icon: '退',
          label: request.title, meta: `跨组派工已退回 · ${request.project_name}`, returnedAt: request.decided_at, due: '' });
        continue;
      }
      if (request.status !== 'pending' || ![request.approver_id, request.cc_id].includes(st.user.id)) continue;
      const action = request.approver_id === st.user.id ? '待审批' : '抄送';
      todos.push({ key: `dispatch:${request.id}`, kind: 'dispatch', id: request.id, icon: '派',
        label: request.title, meta: `${action} · ${request.project_name}`, due: request.due_at });
    }
    for (const task of st.tasks || []) {
      if (task.assignee_id !== st.user.id || task.status !== 'progress') continue;
      todos.push({ key: `task:${task.id}`, kind: 'task', id: task.id, icon: '任',
        label: task.title || '未命名任务', meta: [task.received_at ? '已签收' : '待签收', projectName(task.project_id)].filter(Boolean).join(' · '), due: task.due_at || '' });
    }
    for (const t of st.personal_tasks || []) if (t.status === 'progress') {
      todos.push({ key: `personal:${t.id}`, kind:'personal', id:t.id, icon:'临', label:t.title, meta:'个人临时任务', due:t.due_at });
    }
    const files=st.file_reviews ?? Object.values(st.file_boards||{}).flat().flatMap(frame=>frame.files);
    for(const f of files){
      if(f.drawing_id || f.handler_id!==st.user.id)continue;
      const stage=({checking:'待标准化',reviewing:'待审核',approving:'待批准'})[f.stage]||'待处理';
      todos.push({key:`file:${f.id}:${f.version}:${f.stage}`,kind:'file',id:f.id,icon:'文',label:f.filename,meta:`${stage} · ${projectName(f.project_id)}`,due:''});
    }
    for (const pack of st.sets || []) {
      if (pack.current_assignee_id !== st.user.id) continue;
      todos.push({ key: `set:${pack.id}:${pack.status}:${pack.revision}`, kind: 'set', id: pack.id, icon: '包',
        label: pack.name || '未命名图纸包', meta: `${pack.count || 0} 张图纸 · ${projectName(pack.project_id)}`, due: '' });
    }
    for (const drawing of st.drawings || []) {
      if (drawing.set_id || drawing.current_assignee_id !== st.user.id) continue;
      todos.push({ key: `drawing:${drawing.id}:${drawing.status}:${drawing.version}`, kind: 'drawing', id: drawing.id, icon: '图',
        label: drawing.title || drawing.code || '未命名图纸', meta: projectName(drawing.project_id), due: '' });
    }
    const now=Date.now(),windowMs=10*60*1000;
    for(const alarm of st.overview_prefs?.alarms||[]){
      const at=new Date(alarm.at).getTime();
      if(Number.isFinite(at)&&at>now&&at-now<=windowMs)todos.push({key:`alarm:${alarm.id}`,kind:'alarm',id:alarm.id,icon:'钟',
        label:alarm.label||'工作闹钟',meta:'工作闹钟 · 即将提醒',due:alarm.at});
    }
    todos.sort((a, b) => (b.returnedAt || '').localeCompare(a.returnedAt || '') || (a.due || '9999').localeCompare(b.due || '9999'));
    return todos;
  }

  function loadKnown(userId) {
    try {
      const raw = localStorage.getItem(KEY + userId);
      if (raw === null) return null;
      const list = JSON.parse(raw);
      return Array.isArray(list) ? new Set(list) : null;
    } catch (error) { return null; }
  }
  function saveKnown(set) {
    try { localStorage.setItem(KEY + view.user.id, JSON.stringify([...set])); } catch (error) { /* 无痕模式忽略 */ }
  }
  function alarmFired(userId){
    try{const value=JSON.parse(localStorage.getItem(ALARM_KEY+userId)||'[]');return new Set([...alarmFiredMemory,...(Array.isArray(value)?value:[])]);}catch(error){return new Set(alarmFiredMemory);}
  }
  function saveAlarmFired(userId,ids){
    for(const id of ids)alarmFiredMemory.add(id);
    try{localStorage.setItem(ALARM_KEY+userId,JSON.stringify([...ids].slice(-100)));}catch(error){/* 无痕模式忽略 */}
  }

  /* ---------- 渲染 ---------- */
  function renderBadge() {
    const count = view.todos.length;
    const hidden = count === 0, changed = badge.hidden !== hidden;
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.toggleAttribute('data-overflow', count > 99);
    badge.hidden = hidden;
    if (changed) syncSize();
  }

  function renderBubble() {
    if (!view.user) {
      title.textContent = '请先登录';
      dot.style.background = '#8c4e12';
      body.innerHTML = '<div class="empty-line">还没有登录工程协同台，登录后我才能帮你盯待办。</div>';
      return;
    }
    if (!view.online) {
      title.textContent = '连接中断';
      dot.style.background = '#a72835';
      body.innerHTML = '<div class="empty-line">连不上服务器，正在自动重试…</div>';
      return;
    }
    /* 新到的待办顶到最前面，让弹出的气泡第一眼就能看到它 */
    const freshKeys = new Set(view.fresh);
    const ordered = freshKeys.size
      ? [...view.todos.filter((item) => freshKeys.has(item.key)), ...view.todos.filter((item) => !freshKeys.has(item.key))]
      : view.todos;
    const list = ordered.slice(0, 3);
    const rest = ordered.length - list.length;
    const alarmFresh=view.todos.some(item=>item.kind==='alarm'&&freshKeys.has(item.key));
    title.textContent = alarmFresh ? '工作闹钟即将响起' : view.fresh.length ? `${view.fresh.length} 条新的待办` : `我的待办 ${view.todos.length} 项`;
    dot.style.background = view.fresh.length ? '#a72835' : '#1c55cb';
    body.innerHTML = list.length
      ? list.map((item) => `<div class="todo ${item.kind === 'set' ? 'pack' : ''}">
          <span class="ico">${item.icon}</span>
          <span class="txt"><b>${freshKeys.has(item.key) ? '<i class="new">新</i>' : ''}${esc(item.label)}</b><small class="${late(item) ? 'late' : ''}">${esc(item.meta)}${item.due ? ` · ${late(item) ? '已逾期 ' : '截止 '}${esc(shortTime(item.due))}` : ''}</small></span>
        </div>`).join('') + (rest > 0 ? `<div class="more">还有 ${rest} 项</div>` : '')
      : '<div class="empty-line">现在没有待办，安心画图 <span aria-hidden="true">·</span></div>';
  }

  function openBubble(fresh) {
    view.open = true;
    bubble.hidden = false;
    if (Array.isArray(fresh)) view.fresh = fresh;
    renderBubble();
    syncSize();
  }
  function closeBubble() {
    view.open = false;
    view.fresh = [];
    bubble.hidden = true;
    syncSize();
  }

  /* ---------- 窗口尺寸 ---------- */
  /* 页面上报 CSS 像素和设备像素比，外壳统一换算窗口与轮廓的尺寸。 */
  /* 报给外壳的形状都用「水平中心比例 + 宽高 + 离窗口底部的距离」，
     这样窗口往上长、或者换宽度，坐标都还算得准（内容永远是贴底排的）。 */
  function shapeOf(el) {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || !window.innerWidth) return null;
    return {
      cx: Number(((r.left + r.width / 2) / window.innerWidth).toFixed(4)),
      w: Math.round(r.width),
      h: Math.round(r.height),
      bottom: Math.round(window.innerHeight - r.bottom),
    };
  }
  function targetSize() {
    const open = !bubble.hidden;
    const w = Math.round(MIN_W * K);
    const petH = Math.round(PET_H * K);
    const gap = Math.round(GAP * K);
    const bubbleH = open ? Math.ceil(bubble.getBoundingClientRect().height) : 0;
    const h = open ? Math.min(Math.round(560 * K), bubbleH + petH + gap) : petH + Math.round(4 * K);
    return { w, h, bubbleH };
  }
  function reportMeta() {
    const clipped=native && (sheet || pet.classList.contains('native-portrait'));
    const mark = view.todos.length ? shapeOf(badge) : null;
    if (mark) mark.label = badge.textContent;
    return {k:K, pixelRatio:window.devicePixelRatio || 1, smoothBadge, bubble:shapeOf(bubble), pet:shapeOf(clipped ? canvas : pet), badge:mark,
      ...(clipped ? {mask} : {})};
  }

  let sizeTimer = null;
  let sizeTries = 0;
  function syncSize() {
    clearTimeout(sizeTimer);
    sizeTimer = setTimeout(pushSize, 40);
  }
  /* 报一次尺寸不算数：外壳可能正在忙、窗口还没建好，或者消息丢在半路。
     这里拿 window.innerWidth/innerHeight 当“实际值”核对，差超过 2px 就再要一次。 */
  function pushSize() {
    const want = targetSize();
    if (!(want.w > 0 && want.h > 0)) return;
    sizeTries = 0;
    let settled = false;
    const ask = () => {
      callApi('pet_size', want.w, want.h, reportMeta());
      const want2 = targetSize();
      setTimeout(() => {
        const offW = Math.abs(window.innerWidth - want2.w);
        const offH = Math.abs(window.innerHeight - want2.h);
        if (offW <= 2 && offH <= 2) {
          // 窗口到位后再补报一次：这时的坐标才是最终位置，角标/气泡不会被裁掉一角
          if (!settled) { settled = true; callApi('pet_size', want2.w, want2.h, reportMeta()); }
          return;
        }
        if (++sizeTries > 8) {
          callApi('pet_note', `尺寸没生效：想要 ${want2.w}x${want2.h}，实际 ${window.innerWidth}x${window.innerHeight}`);
          return;
        }
        want.w = want2.w; want.h = want2.h;
        ask();
      }, 150);
    };
    ask();
  }

  function flashPet() {
    if(sheet){if(row!==1 && row!==2){row=3;frame=0;drawFrame();}return;}
    pet.classList.remove('alert');
    void pet.offsetWidth;
    pet.classList.add('alert');
    setTimeout(() => pet.classList.remove('alert'), 2200);
  }

  // 外壳（托盘/开机）需要重新摆放时可以点名让页面自检一次。
  window.__petScale = (value) => { applyK(value); syncSize(); return K; };
  window.__petHeal = () => {
    renderBadge();
    if (view.open) renderBubble();
    syncSize();
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) window.__petHeal(); });
  window.addEventListener('focus', () => window.__petHeal());

  /* ---------- 取数与比对 ---------- */
  function applyState(st) {
    if(st?.user?.pet_size && K!==st.user.pet_size/100){
      applyK(st.user.pet_size/100);
      callApi('pet_scale',K).then(syncSize);
    }
    applySkin(st?.user?.pet_slug);
    if (!st || !st.user) {
      view.user = null;
      view.fresh = [];
      view.known = null;
      view.online = true;
      view.todos = [];
      renderBadge();
      if (!view.open) openBubble(); else renderBubble();
      return;
    }
    if (view.user?.id !== st.user.id) {
      view.known = loadKnown(st.user.id);
      view.fresh = [];
    }
    const first = view.known === null;
    view.user = st.user || null;
    view.online = true;
    view.todos = collect(st);
    renderBadge();
    const keys = new Set(view.todos.map((item) => item.key));
    view.fresh = view.fresh.filter(key=>keys.has(key));
    const fresh = first ? [] : view.todos.filter((item) => item.kind!=='alarm'&&!view.known.has(item.key));
    const fired=alarmFired(view.user.id), alarmDue=view.todos.filter(item=>item.kind==='alarm'&&!fired.has(item.id));
    for(const item of alarmDue)fired.add(item.id);
    if(alarmDue.length)saveAlarmFired(view.user.id,fired);
    view.known = keys;
    saveKnown(keys);
    if (fresh.length || alarmDue.length) {
      flashPet();
      view.fresh=[...fresh.map(item=>item.key),...alarmDue.map(item=>item.key)];
      openBubble(view.fresh);
      if(alarmDue.length)callApi('alert',{title:'工作闹钟提醒',body:alarmDue.length===1?`${alarmDue[0].label} · 预定时间将在 10 分钟内到达`:`${alarmDue[0].label} 等 ${alarmDue.length} 个工作闹钟将在 10 分钟内到达`});
      if(fresh.length)callApi('alert',{
        title:fresh[0].returnedAt?'跨组派工已退回':`新的${({personal:'临时任务',task:'任务',set:'图纸包',drawing:'图纸',file:'项目文件',dispatch:'跨组派工'})[fresh[0].kind]}待办`,
        body:fresh.length===1?`${fresh[0].label}${fresh[0].meta?` · ${fresh[0].meta}`:''}`:`${fresh[0].label} 等 ${fresh.length} 项`,
      });
    } else if (view.open) {
      renderBubble();
    }
    callApi('pet_report', {
      user: view.user && view.user.id,
      name: view.user && view.user.name,
      total: view.todos.length,
      fresh: fresh.length,
    });
  }

  // 桌面外壳把主窗的 state 直接喂进来：登录态与主窗完全一致。
  window.__deskFeed = (st) => {
    try { applyState(typeof st === 'string' ? JSON.parse(st) : st); } catch (error) { /* 忽略脏数据 */ }
  };

  /* ---------- 浏览器里直接打开 /pet 时的兜底轮询 ---------- */
  async function poll() {
    if (view.embedded) return;   // 在桌面外壳里跑，等外壳喂数据
    if (view.checking) return;
    view.checking = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const response = await fetch('/api/state', { credentials: 'same-origin', cache: 'no-store', signal: controller.signal });
      if (response.status === 401) {
        applyState(null);
        return;
      }
      if (!response.ok) throw new Error(String(response.status));
      applyState(await response.json());
    } catch (error) {
      view.online = false;
      if (!view.open) openBubble();
      else renderBubble();
    } finally {
      clearTimeout(timer);
      view.checking = false;
      setTimeout(poll, POLL);
    }
  }

  /* ---------- 交互 ---------- */
  let pressAt=null, dragged=false;
  window.__petDrag = direction => {
    dragged = true;
    const next = direction>0 ? 1 : direction<0 ? 2 : 0;
    if(sheet && row!==next){row=next;frame=0;drawFrame();}
  };
  pet.addEventListener('pointerdown',event=>{
    if(event.button!==0) return;
    pressAt={x:event.screenX,y:event.screenY};dragged=false;
    if(event.isTrusted) pet.setPointerCapture(event.pointerId);
  });
  pet.addEventListener('pointermove',event=>{
    if(!pressAt || !event.buttons || dragged) return;
    if(Math.abs(event.screenX-pressAt.x)+Math.abs(event.screenY-pressAt.y)>4){
      dragged=true;callApi('start_drag');
    }
  });
  pet.addEventListener('pointerup',()=>{pressAt=null;});
  pet.addEventListener('pointercancel',()=>{pressAt=null;dragged=true;});
  function openWorkbench(){
    if(view.open) closeBubble();
    if(window.pywebview?.api) callApi('open_main','',0);
    else window.open('/','engineering-workbench');
  }
  pet.addEventListener('dblclick',event=>{event.preventDefault();if(!dragged) openWorkbench();});
  pet.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openWorkbench(); }
  });
  document.getElementById('bubble-close').addEventListener('click', closeBubble);

  applyK(K);
  syncSize();
  // 在外壳里跑就以主窗数据为准；直接在浏览器打开 /pet 才自己拉接口。
  callApi('pet_ready').then(capabilities => {
    view.embedded = !!(window.pywebview && window.pywebview.api);
    native = typeof window.pywebview?.api?.pet_frame==='function';
    smoothBadge = native && capabilities?.smoothBadge === true;
    document.documentElement.classList.toggle('smooth-badge',smoothBadge);
    document.documentElement.classList.toggle('native-pet',native);
    if(native){if(sheet)drawFrame();else defaultFrame();}
    if (!view.embedded) poll();
    else syncSize();
  });
})();
