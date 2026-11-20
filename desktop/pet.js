/* 桌宠前端：与服务端同源，复用同一份登录 Cookie。
   每 8 秒拉一次 /api/state，比出“新增的待办”，通过气泡 + 桌面外壳原生提醒推送。 */
(() => {
  const POLL = 8000;
  const KEY = 'engineering.pet.known.v1';
  const bubble = document.getElementById('bubble');
  const body = document.getElementById('bubble-body');
  const title = document.getElementById('bubble-title');
  const dot = document.getElementById('bubble-dot');
  const pet = document.getElementById('pet');
  const badge = document.getElementById('badge');
  const status = document.getElementById('status');

  const view = { user: null, todos: [], known: null, open: false, online: true, checking: false, fresh: [] };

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
  const pad = (n) => String(n).padStart(2, '0');

  function shortTime(value) {
    if (!value) return '';
    const text = String(value).replace('T', ' ');
    return `${text.slice(5, 10)} ${text.slice(11, 16)}`;
  }
  function late(item) {
    if (!item.due_at) return false;
    const due = new Date(String(item.due_at).replace(' ', 'T'));
    return !Number.isNaN(due.getTime()) && due.getTime() < Date.now();
  }

  /* ---------- 待办口径与网页端保持一致：任务 / 图纸包 / 单张图纸 ---------- */
  function collect(st) {
    const todos = [];
    if (!st || !st.user) return todos;
    const projects = new Map((st.projects || []).map((p) => [p.id, p]));
    const projectName = (id) => (projects.get(id) || {}).name || '';
    for (const task of st.tasks || []) {
      if (task.assignee_id !== st.user.id || task.status === 'done') continue;
      todos.push({ key: `task:${task.id}`, kind: 'task', id: task.id, icon: '任',
        label: task.title || '未命名任务', meta: projectName(task.project_id), due: task.due_at || '' });
    }
    for (const pack of st.sets || []) {
      if (pack.current_assignee_id !== st.user.id) continue;
      todos.push({ key: `set:${pack.id}`, kind: 'set', id: pack.id, icon: '包',
        label: pack.name || '未命名图纸包', meta: `${pack.count || 0} 张图纸 · ${projectName(pack.project_id)}`, due: '' });
    }
    for (const drawing of st.drawings || []) {
      if (drawing.set_id || drawing.current_assignee_id !== st.user.id) continue;
      todos.push({ key: `drawing:${drawing.id}`, kind: 'drawing', id: drawing.id, icon: '图',
        label: drawing.title || drawing.code || '未命名图纸', meta: projectName(drawing.project_id), due: '' });
    }
    todos.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
    return todos;
  }

  function loadKnown() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw === null) return null;
      const list = JSON.parse(raw);
      return Array.isArray(list) ? new Set(list) : null;
    } catch (error) { return null; }
  }
  function saveKnown(set) {
    try { localStorage.setItem(KEY, JSON.stringify([...set])); } catch (error) { /* 无痕模式忽略 */ }
  }

  /* ---------- 渲染 ---------- */
  function renderBadge() {
    const count = view.todos.length;
    badge.textContent = count > 99 ? '99+' : String(count);
    badge.classList.toggle('show', count > 0);
    badge.classList.toggle('pulse', count > 0);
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
    title.textContent = view.fresh.length ? `${view.fresh.length} 条新的待办` : `我的待办 ${view.todos.length} 项`;
    dot.style.background = view.fresh.length ? '#a72835' : '#1c55cb';
    body.innerHTML = list.length
      ? list.map((item) => `<button class="todo ${item.kind === 'set' ? 'pack' : ''}" data-kind="${item.kind}" data-id="${item.id}">
          <span class="ico">${item.icon}</span>
          <span class="txt"><b>${freshKeys.has(item.key) ? '<i class="new">新</i>' : ''}${esc(item.label)}</b><small class="${late(item) ? 'late' : ''}">${esc(item.meta)}${item.due ? ` · ${late(item) ? '已逾期 ' : '截止 '}${esc(shortTime(item.due))}` : ''}</small></span>
        </button>`).join('') + (rest > 0 ? `<div class="more">还有 ${rest} 项，打开工程协同台查看全部</div>` : '')
      : '<div class="empty-line">现在没有待办，安心画图 <span aria-hidden="true">·</span></div>';
    if (view.open) syncSize();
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

  /* 窗口按内容伸缩：收起时只有桌宠，展开时向上长出气泡。 */
  const W_CLOSED = 196, W_OPEN = 236, H_CLOSED = 216;
  let sizeTimer = null;
  function syncSize() {
    clearTimeout(sizeTimer);
    sizeTimer = setTimeout(() => {
      if (bubble.hidden) { callApi('pet_size', W_CLOSED, H_CLOSED); return; }
      const needed = pet.offsetHeight + bubble.offsetHeight + 24;
      callApi('pet_note', `气泡高 ${bubble.offsetHeight}，桌宠高 ${pet.offsetHeight}`);
      callApi('pet_size', W_OPEN, Math.max(H_CLOSED, Math.min(540, needed)));
    }, 30);
  }
  function flashPet() {
    pet.classList.remove('alert');
    void pet.offsetWidth;
    pet.classList.add('alert');
    setTimeout(() => pet.classList.remove('alert'), 2200);
  }

  /* ---------- 取数与比对 ---------- */
  function applyState(st) {
    if (!st || !st.user) {
      view.user = null;
      view.online = true;
      view.todos = [];
      renderBadge();
      if (!view.open) openBubble();
      return;
    }
    const first = view.known === null;
    view.user = st.user || null;
    view.online = true;
    view.todos = collect(st);
    renderBadge();
    const keys = new Set(view.todos.map((item) => item.key));
    const fresh = first ? [] : view.todos.filter((item) => !view.known.has(item.key));
    view.known = keys;
    saveKnown(keys);
    if (fresh.length) {
      flashPet();
      openBubble(fresh.map((item) => item.key));
      callApi('alert', {
        title: `新的${fresh[0].kind === 'task' ? '任务' : fresh[0].kind === 'set' ? '图纸包' : '图纸'}待办`,
        body: fresh.length === 1 ? `${fresh[0].label}${fresh[0].meta ? ` · ${fresh[0].meta}` : ''}` : `${fresh[0].label} 等 ${fresh.length} 项`,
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
      status.textContent = '离线，重试中';
      status.classList.add('show');
    } finally {
      clearTimeout(timer);
      view.checking = false;
      setTimeout(poll, POLL);
    }
  }

  /* ---------- 交互 ---------- */
  // 按住就拖：位移超过 4px 算拖动，松手不再当成“点一下开气泡”。
  let pressAt = null;
  pet.addEventListener('mousedown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    // 拖拽由外壳读全局鼠标状态接管（见 _drag_watcher），这里只记按下点，
    // 用来区分“拖动”和“点一下开气泡”。
    pressAt = { x: event.screenX, y: event.screenY };
  });
  pet.addEventListener('click', (event) => {
    const moved = pressAt
      ? Math.abs(event.screenX - pressAt.x) + Math.abs(event.screenY - pressAt.y)
      : 0;
    pressAt = null;
    if (moved > 4) return;
    callApi('pet_note', `点桌宠，当前${view.open ? '开着' : '收起'}`);
    if (view.open) closeBubble();
    else openBubble();
  });
  pet.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pet.click(); }
  });
  document.getElementById('bubble-close').addEventListener('click', closeBubble);
  document.getElementById('bubble-refresh').addEventListener('click', () => { renderBubble(); });
  document.getElementById('bubble-open').addEventListener('click', () => { callApi('open_main', '', 0); });
  body.addEventListener('click', (event) => {
    const row = event.target.closest('.todo');
    if (!row) return;
    callApi('open_main', row.dataset.kind, Number(row.dataset.id));
  });

  view.known = loadKnown();
  syncSize();
  // 在外壳里跑就以主窗数据为准；直接在浏览器打开 /pet 才自己拉接口。
  callApi('pet_ready').then(() => {
    view.embedded = !!(window.pywebview && window.pywebview.api);
    if (!view.embedded) poll();
  });
})();
