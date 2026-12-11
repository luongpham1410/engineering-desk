/* ============================================================================
   Engineering Desk, version 60.

   The base is the V2 build of 9 December 2026 (nine fixed steps, WBS allocation,
   file cards, manager analytics). This file loads last and gives that build the
   interface of version 59: the top bar and sidebar, the Settings dialog with
   colour schemes, looks and themes, the language switch, and the page-level
   changes further down. V2's own functions stay in place and are wrapped here,
   the same way work.js and desk.js wrapped earlier versions.

   Sections
     1. Icons and small helpers
     2. Actions that start with "view-"
     3. Shell: top bar and sidebar
     4. Settings
   ============================================================================ */

/* ---------- 1. Icons and small helpers ---------- */
Object.assign(icons, {lock:'<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',bell:'<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>',help:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1 1-1.1 1.8M12 17h.01"/>',sidebar:'<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/>',home:'<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1Z"/>',more:'<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',list:'<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',board:'<rect x="3" y="3" width="5" height="18" rx="1"/><rect x="9.5" y="3" width="5" height="11" rx="1"/><rect x="16" y="3" width="5" height="15" rx="1"/>',grip:'<circle cx="9" cy="6" r="1.2"/><circle cx="15" cy="6" r="1.2"/><circle cx="9" cy="12" r="1.2"/><circle cx="15" cy="12" r="1.2"/><circle cx="9" cy="18" r="1.2"/><circle cx="15" cy="18" r="1.2"/>',image:'<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4.6-4.6L5 21"/>',trash:'<path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v6m4-6v6"/>',user:'<circle cx="12" cy="8" r="4"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',chart:'<path d="M4 4v16h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',minus:'<path d="M5 12h14"/>',link:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',clip:'<path d="m20 11.5-8.2 8.2a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"/>',comment:'<path d="M20 12a8 8 0 0 1-11.8 7L4 20l1-4.2A8 8 0 1 1 20 12Z"/>',checklist:'<path d="m3 6.5 2 2 3.5-4M3 16.5l2 2 3.5-4M13 7h8M13 17h8"/>',undo:'<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',status:'<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.6"/>',expand:'<path d="M15 4h5v5M20 4l-6 6M9 20H4v-5M4 20l6-6"/>',collapse:'<path d="m11 17-5-5 5-5m7 10-5-5 5-5"/>',book:'<path d="M5 4.5A1.5 1.5 0 0 1 6.500 3H19v15H6.500A1.500 1.500 0 0 0 5 19.500Z"/><path d="M5 19.500A1.500 1.500 0 0 0 6.500 21H19"/><path d="M9 7.500h6M9 11h4"/>'});
const v60 = {recentKey: () => `desk.recent.${state?.user?.id || 0}`};
function v60T(text){return window.I18N ? I18N.t(text) : text;}
/* One date style in a list (round five, S8): a due date as 12-26, the year only when it is not this year; an overdue
   one as "逾期 5 天" in red. The full date is in the tooltip. */
function v6DueSay(day, late, cls = ''){
  const d = String(day || '').slice(0, 10), today = todayDate();
  if(!/^\d{4}-\d\d-\d\d$/.test(d)) return `<span class="${cls}">${esc(time(day))}</span>`;
  if(late){
    const n = Math.max(1, Math.round((Date.parse(today) - Date.parse(d)) / 864e5));
    return `<span class="${cls} late" title="${d}">逾期 ${n} 天</span>`;
  }
  return `<span class="${cls}" title="${d}">${d.slice(0, 4) === today.slice(0, 4) ? d.slice(5) : d}</span>`;
}
function v60Recent(){
  const saved = uiPref('recent');
  return Array.isArray(saved) ? saved.map(String) : [];
}
function v60RecentTouch(id){
  const list = [String(id), ...v60Recent().filter(x => x !== String(id))].slice(0, 12);
  if(list.join() !== v60Recent().join()) uiPrefSet('recent', list);
}

/* ---------- 2. Actions that start with "view-" ----------
   Version 59 routes its own actions through names that start with "view-".
   fun.js and theme.js (unchanged) answer theirs through funAction. */
{
  const clickBefore = clickAction;
  clickAction = async function(button){
    const {action, id} = button.dataset;
    if(action && action.startsWith('view-')){
      const name = action.slice(5);
      if(v60Action(button, name, id)) return;
      if(typeof funAction === 'function' && funAction(button, name, id)) return;
      return;
    }
    // Standard drawings: with no frame on the page (service out of reach), Reload asks the service again.
    if(action === 'general-reload' && !document.getElementById('generalFrame')) return render();
    return clickBefore(button);
  };
}
function v60Action(button, action, id){
  if(action === 'general-retry'){render(); return true;}
  switch(action){
    case 'side-toggle': {
      if(sideNarrow()){sideFlySet(!(sideFly.open && sideFly.pinned), true); return true;}
      // A click pins the sidebar open or collapses it. While it is only shown by hovering (is-peek) a click pins it.
      const shell = document.querySelector('.shell.lk'), rail = !shell?.classList.contains('is-rail') && !shell?.classList.contains('is-peek');
      clearTimeout(sidePeek.timer); sidePeek.on = false; sidePeek.block = rail; v60PjFly(false);
      shell?.classList.remove('is-peek');
      shell?.classList.toggle('is-rail', rail);
      button.setAttribute('aria-pressed', String(!rail));
      try{localStorage.setItem('desk.side', rail ? 'rail' : 'open');}catch{/* The choice then lasts for this visit only. */}
      return true;
    }
    case 'side-projects': {
      // The arrow on the 项目 row folds or unfolds the project list; focus stays on the arrow.
      const opening = uiPref('sideProjects') === false;
      const nav = button.closest('.lk-projects');
      const redraw = () => {
        uiPrefSet('sideProjects', opening ? null : false);
        render();
        const again = root.querySelector('.lk-projects [data-action="view-side-projects"]');
        again?.focus({preventScroll:true});
        if(opening){
          v60SideSlide(root.querySelector('.lk-projects .lk-pjlist'), true);
          again?.querySelector('svg')?.animate?.([{transform:'rotate(-90deg)'}, {transform:'none'}], {duration:150, easing:'ease-out'});
        }
      };
      if(opening) redraw();
      else{nav?.classList.add('is-folded'); v60SideSlide(nav?.querySelector('.lk-pjlist'), false, redraw);}
      return true;
    }
    case 'side-all': {
      // Open or fold the rest of the project list in place; focus stays on the line that was clicked.
      const opening = uiPref('sideAll') !== true;
      const redraw = () => {
        uiPrefSet('sideAll', opening ? true : null);
        render();
        const side = root.querySelector('.lk-side'), line = side?.querySelector('[data-action="view-side-all"]');
        line?.focus({preventScroll:true});
        const more = side?.querySelector('.lk-pjmore');
        if(opening && more){more.scrollTop = 0; v60SideSlide(more, true, () => line?.scrollIntoView({block:'nearest'}));}
        else line?.scrollIntoView({block:'nearest'});
      };
      if(opening) redraw();
      else v60SideSlide(root.querySelector('.lk-side .lk-pjmore'), false, redraw);
      return true;
    }
    case 'accent': {
      uiPrefSet('accent', id === 'blue' ? null : id);
      if(typeof themeKeep === 'function') themeKeep();
      applyAccent();
      const box = dialog.open && dialog.querySelector('.accent-options');
      if(box) box.outerHTML = accentPicker();
      return true;
    }
    case 'mode': {
      if(!Object.hasOwn(appearanceModes, id)) return true;
      appearanceMode = id; syncAppearance();
      try{localStorage.setItem(appearanceKey, appearanceMode);}catch{showToast('本次外观已切换，此设备不允许保存设置。', true);}
      dialog.querySelectorAll('[data-action="view-mode"]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === id)));
      return true;
    }
    default: return false;
  }
}

/* ---------- 3. Shell: top bar and sidebar ----------
   V2 draws its own shell and the page inside it. After it has drawn, the top
   bar and the rail are replaced by the version 59 ones; the page itself is not
   touched, so every V2 page keeps working as it was written. */
const sideFly = {open:false, pinned:false, timer:0};
function sideNarrow(){return window.matchMedia('(max-width:899px)').matches;}
function sideFlySet(open, pinned=false){
  clearTimeout(sideFly.timer);
  sideFly.open = Boolean(open); sideFly.pinned = sideFly.open && pinned;
  const shell = document.querySelector('.shell.lk'), toggle = document.querySelector('.lk-lead .lk-toggle');
  shell?.classList.toggle('is-side-open', sideFly.open && sideNarrow());
  if(toggle && sideNarrow()) toggle.setAttribute('aria-expanded', String(sideFly.open));
}
/* Collapsed sidebar on a wide window (the owner, 11 December 2026): the pointer over the sidebar button shows the
   whole sidebar over the page until the pointer leaves it, and a click on the button pins it. The pointer over the
   Projects icon of the collapsed sidebar lists the projects beside it. Nothing here moves the page. */
const sidePeek = {on:false, block:false, timer:0, fly:0};
function sidePeekSet(on){
  clearTimeout(sidePeek.timer);
  const shell = document.querySelector('.shell.lk');
  if(!shell || sideNarrow() || !(shell.classList.contains('is-rail') || shell.classList.contains('is-peek'))) return;
  sidePeek.on = Boolean(on);
  if(on) v60PjFly(false);
  shell.classList.toggle('is-peek', sidePeek.on);
  shell.classList.toggle('is-rail', !sidePeek.on);
}
function v60PjFly(open, anchor){
  clearTimeout(sidePeek.fly);
  let box = document.getElementById('v6-pjfly');
  if(!open){box?.remove(); return;}
  if(box || !anchor || typeof state === 'undefined' || !state?.projects) return;
  const recent = v60.sideOrder || v60Recent(), at = p => {const i = recent.indexOf(String(p.id)); return i < 0 ? 99 : i;};
  const fixed = (x, y) => String(y.created_at || '').localeCompare(String(x.created_at || '')) || y.id - x.id;
  const list = [...state.projects].sort((x, y) => (x.status === 'closed') - (y.status === 'closed') || at(x) - at(y) || fixed(x, y));
  const {rest} = navRoute(), here = navPage() === 'projects' && ['detail', 'matrix'].includes(rest[0]) ? Number(rest[1]) : 0;
  box = document.createElement('div');
  box.id = 'v6-pjfly'; box.className = 'v6-pjfly'; box.setAttribute('role', 'menu'); box.setAttribute('aria-label', '项目');
  box.innerHTML = `<a class="v6-pjfly-h" href="#projects" role="menuitem"><span>全部项目</span><b>${list.length}</b></a><div class="v6-pjfly-l">${list.map(p => `<a class="v6-pjfly-r${p.status === 'closed' ? ' is-closed' : ''}" role="menuitem" href="${boardLink('detail', p.id)}" title="${esc(p.name)}"${p.id === here ? ' aria-current="page"' : ''}><i class="pj-cv sm desk-thumb ${deskCover(p)}" aria-hidden="true"></i><span>${esc(p.name)}</span></a>`).join('') || '<p class="lk-none">暂无项目</p>'}</div>`;
  document.body.append(box);
  const r = anchor.getBoundingClientRect(), h = box.offsetHeight;
  box.style.left = `${Math.round(r.right + 10)}px`;
  box.style.top = `${Math.round(Math.max(56, Math.min(r.top - 6, innerHeight - h - 12)))}px`;
  if(typeof translatePage === 'function') try{translatePage(box);}catch{/* Chinese then. */}
}
document.addEventListener('pointerover', event => {
  if(event.pointerType === 'touch' || sideNarrow()) return;
  const shell = document.querySelector('.shell.lk');
  if(!shell) return;
  const t = event.target, rail = shell.classList.contains('is-rail'), peek = shell.classList.contains('is-peek');
  if(!rail && !peek){if(!t.closest?.('.lk-lead .lk-toggle')) sidePeek.block = false; return;}
  const onToggle = Boolean(t.closest?.('.lk-lead .lk-toggle'));
  if(!onToggle) sidePeek.block = false;
  if(rail){
    clearTimeout(sidePeek.timer);
    if(onToggle && !sidePeek.block) sidePeek.timer = setTimeout(() => sidePeekSet(true), 90);
    // The Projects icon of the collapsed sidebar, and the list it opens.
    const icon = t.closest?.('.lk-side .lk-projects .lk-sec>a.lk-link'), inFly = t.closest?.('#v6-pjfly');
    clearTimeout(sidePeek.fly);
    if(icon) sidePeek.fly = setTimeout(() => v60PjFly(true, icon), 90);
    else if(!inFly && document.getElementById('v6-pjfly')) sidePeek.fly = setTimeout(() => v60PjFly(false), 220);
  }else{
    clearTimeout(sidePeek.timer);
    if(!onToggle && !t.closest?.('.lk-side,dialog,.menu-list')) sidePeek.timer = setTimeout(() => sidePeekSet(false), 260);
  }
});
document.documentElement.addEventListener('pointerleave', () => {
  if(sidePeek.on){clearTimeout(sidePeek.timer); sidePeek.timer = setTimeout(() => sidePeekSet(false), 260);}
  if(document.getElementById('v6-pjfly')){clearTimeout(sidePeek.fly); sidePeek.fly = setTimeout(() => v60PjFly(false), 220);}
});
document.addEventListener('click', event => {
  if(event.target.closest?.('#v6-pjfly a')) v60PjFly(false);
  else if(sidePeek.on && event.target.closest?.('.lk-side a[href]')) sidePeekSet(false);
});
window.addEventListener('hashchange', () => v60PjFly(false));
document.addEventListener('keydown', event => {if(event.key === 'Escape'){if(document.getElementById('v6-pjfly')) v60PjFly(false); else if(sidePeek.on) sidePeekSet(false);}});
document.addEventListener('pointerover', event => {
  if(event.pointerType === 'touch' || !sideNarrow()) return;
  const inside = event.target.closest?.('.lk-lead .lk-toggle,.lk-side');
  clearTimeout(sideFly.timer);
  if(inside){if(!sideFly.open) sideFly.timer = setTimeout(() => sideFlySet(true), 80);}
  else if(sideFly.open && !sideFly.pinned && !event.target.closest?.('dialog,.menu-list')) sideFly.timer = setTimeout(() => sideFlySet(false), 240);
});
document.documentElement.addEventListener('pointerleave', () => {if(sideFly.open && !sideFly.pinned){clearTimeout(sideFly.timer); sideFly.timer = setTimeout(() => sideFlySet(false), 240);}});
document.addEventListener('click', event => {
  // A menu in the top bar closes when something else is clicked.
  document.querySelectorAll('.lk-top details.menu[open]').forEach(menu => {if(!menu.contains(event.target) || event.target.closest('.menu-item')) menu.open = false;});
  if(!sideFly.open || !sideNarrow()) return;
  const target = event.target;
  if(target.closest?.('.lk-side a[href]')) return sideFlySet(false);
  if(!target.closest?.('.lk-side,.lk-lead .lk-toggle,dialog,.menu-list')) sideFlySet(false);
});
document.addEventListener('keydown', event => {
  // Escape closes an open top bar menu (New) and puts focus back on its button, as a click outside does.
  if(event.key === 'Escape'){const menu = document.querySelector('.lk-top details.menu[open]'); if(menu){menu.open = false; menu.querySelector('summary')?.focus({preventScroll:true}); return;}}
  if(event.key === 'Escape' && sideFly.open && sideNarrow() && !document.querySelector('dialog[open]')){sideFlySet(false); document.querySelector('.lk-lead .lk-toggle')?.focus({preventScroll:true});}
  // "/" opens search from anywhere outside a text field.
  if(event.key === '/' && state?.user && !event.ctrlKey && !event.metaKey && !event.altKey && !document.querySelector('dialog[open]') && !event.target.closest?.('input,textarea,select,[contenteditable]')){event.preventDefault(); searchDeskRecords();}
});
window.matchMedia('(max-width:899px)').addEventListener('change', () => {sideFlySet(false); if(typeof state !== 'undefined' && state?.user) render();});

function v60TodoCount(){
  try{
    // Round five: the same count as Home's "Needs my action" (v60-home.js adds the files on tasks to V2's groups),
    // so one figure means one thing.
    if(typeof hm6Groups === 'function' && typeof hm6WorkCount === 'function') return hm6WorkCount(hm6Groups());
    return homeInboxGroups().reduce((sum, [, list]) => sum + list.length, 0);
  }catch{return 0;}
}
/* The badge is drawn with the shell, but Home and the task files refresh parts of the page without a full redraw
   (a submitted file, the counts read in the background). The badge is counted again shortly after any change. */
function v60BadgeSync(){
  const link = root.querySelector?.('.lk-side a.lk-link[href="#overview"]');
  if(!link || typeof state === 'undefined' || !state?.user) return;
  const todo = v60TodoCount(), badge = link.querySelector('.nav-badge');
  if(!todo){badge?.remove(); return;}
  if(badge){if(badge.textContent !== String(todo)){badge.textContent = todo; badge.setAttribute('aria-label', `待我处理 ${todo}`);}}
  else link.insertAdjacentHTML('beforeend', `<b class="nav-badge" aria-label="待我处理 ${todo}">${todo}</b>`);
}
{
  let timer = 0;
  new MutationObserver(records => {
    if(records.every(r => r.target.closest?.('.lk-side'))) return;
    clearTimeout(timer); timer = setTimeout(v60BadgeSync, 300);
  }).observe(document.body, {childList:true, subtree:true});
}
/* The project list under 项目: the six most recently opened projects. "全部 N 个项目" opens the rest in place, below
   them in the sidebar (the list then scrolls inside its own box); "收起" folds it back. The choice follows the account
   (sideAll). The 项目 entry itself still opens the Projects page. */
/* As in V2, the 项目 row carries the arrow that folds and unfolds the list (V2's 全部项目 disclosure), and the
   count is every project the person can see, closed ones included (V2 lists them last, marked 已关闭).
   Every line is in the normal flow of the sidebar: nothing is positioned or given a fixed height, so the
   last line can never be drawn over the entries below it. */
/* Round five, third pass: the list is not reordered under the pointer. While the pointer is over the sidebar the
   order it was drawn in stays (a project clicked there stays where it was); the most recent first order is applied
   once the pointer leaves the sidebar (v60SideReorder), or on the next page drawn without the pointer over it. */
function v60SideProjects(here){
  const visible = [...state.projects], open = visible.filter(p => p.status !== 'closed');
  const onList = navPage() === 'projects' && !here;
  if(!v60.sideOrder || !v60.overSide || v60.sideUser !== state.user?.id){v60.sideOrder = v60Recent(); v60.sideUser = state.user?.id;}
  const recent = v60.sideOrder, at = p => {const i = recent.indexOf(String(p.id)); return i < 0 ? 99 : i;};
  const shown = uiPref('sideProjects') !== false;
  // Round five, final pass: after the opened ones the order is fixed (newest project first), so an edit elsewhere
  // (a Gantt drag, a date, a file) that changes a project's updated_at never moves a line; only opening one does.
  const fixed = (x, y) => String(y.created_at || '').localeCompare(String(x.created_at || '')) || y.id - x.id;
  const sorted = [...open].sort((x, y) => at(x) - at(y) || fixed(x, y));
  const closed = visible.filter(p => p.status === 'closed').sort(fixed);
  const ordered = [...sorted, ...closed], more = ordered.length > 6, all = shown && more && uiPref('sideAll') === true;
  const list = ordered.slice(0, 6);
  if(here && !all && !list.some(p => p.id === here.id)) list.push(here);
  const rest = all ? ordered.slice(6) : [];
  const row = p => `<div class="lk-row"><a class="lk-link lk-proj${p.status === 'closed' ? ' is-closed' : ''}" href="${boardLink('detail', p.id)}" data-project="${p.id}" title="${esc(p.name)}${p.status === 'closed' ? ' · 已关闭' : ''}"${here && p.id === here.id ? ' aria-current="page"' : ''}><i class="pj-cv sm desk-thumb ${deskCover(p)}" aria-hidden="true"></i><span>${esc(p.name)}</span>${p.status === 'closed' ? '<small class="lk-closed">已关闭</small>' : ''}</a></div>`;
  const line = more ? `<button type="button" class="lk-link lk-all" data-action="view-side-all" aria-expanded="${all}" aria-controls="lk-pj-more">${all ? '<span>收起列表</span>' : `<span>全部 ${ordered.length} 个项目</span>`}</button>` : '';
  const extra = all ? `<div class="lk-pjmore" id="lk-pj-more" role="group" aria-label="其他项目">${rest.map(row).join('')}</div>` : '';
  const body = shown ? `<div class="lk-pjlist" id="lk-pj-list">${list.map(row).join('')}${extra}${line}${ordered.length ? '' : '<p class="lk-none">暂无项目</p>'}</div>` : '';
  const say = shown ? '收起项目列表' : '展开项目列表';
  return `<nav class="lk-nav lk-projects${shown ? '' : ' is-folded'}${all ? ' is-all' : ''}" aria-label="项目"><div class="lk-sec"><a class="lk-link" href="#projects" title="项目"${onList ? ' aria-current="page"' : here ? ' data-within="1"' : ''}>${icon('folder')}<span>项目</span><b class="lk-count" title="可见项目 ${ordered.length} 个，进行中 ${open.length} 个">${ordered.length}</b></a><button type="button" class="lk-secbtn lk-fold" data-action="view-side-projects" aria-expanded="${shown}" aria-controls="lk-pj-list" aria-label="${say}" title="${say}">${icon('down')}</button></div>${body}</nav>`;
}
function v60SideReorder(){
  const nav = root.querySelector?.('.lk-side .lk-projects');
  if(!nav || typeof state === 'undefined' || !state?.user || (v60.sideOrder || []).join() === v60Recent().join()) return;
  const {page, rest} = navRoute();
  const here = page === 'projects' && ['detail', 'matrix'].includes(rest[0]) ? fromId(state.projects, rest[1]) : null;
  v60.sideOrder = v60Recent();
  const box = document.createElement('template');
  box.innerHTML = v60SideProjects(here);
  const fresh = box.content.firstElementChild;
  if(!fresh) return;
  // The node stays (the sidebar arrangement in desk.js keys it); only its rows change.
  const scroll = nav.querySelector('.lk-pjlist')?.scrollTop || 0;
  nav.className = fresh.className;
  nav.replaceChildren(...fresh.childNodes);
  const list = nav.querySelector('.lk-pjlist');
  if(list) list.scrollTop = scroll;
}
document.addEventListener('pointerover', event => {
  const inSide = Boolean(event.target.closest?.('.lk-side'));
  if(inSide === Boolean(v60.overSide)) return;
  v60.overSide = inSide;
  if(!inSide) v60SideReorder();
});
document.documentElement.addEventListener('pointerleave', () => {if(v60.overSide){v60.overSide = false; v60SideReorder();}});
/* A short height transition when the list or its remainder opens or folds (skipped for reduced motion). */
function v60SideSlide(box, opening, done){
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(!box || still || !box.animate){done?.(); return;}
  const full = box.scrollHeight, frames = opening ? [{height:'0px', opacity:0}, {height:`${full}px`, opacity:1}] : [{height:`${box.offsetHeight}px`, opacity:1}, {height:'0px', opacity:0}];
  box.style.overflow = 'hidden';
  const run = box.animate(frames, {duration: Math.min(220, 120 + full / 6), easing: 'cubic-bezier(.2,.8,.2,1)'});
  run.onfinish = run.oncancel = () => {box.style.overflow = ''; done?.();};
}
function v60Shell(){
  const shell = root.querySelector('.shell.desk-shell');
  if(!shell || !state?.user) return;
  const {page, rest} = navRoute();
  const inProject = page === 'projects' && rest[0] === 'detail';
  const here = inProject || (page === 'projects' && rest[0] === 'matrix') ? fromId(state.projects, rest[1]) : null;
  if(inProject && here) v60RecentTouch(here.id);
  const tool = toolboxTools.get(page);
  // A tool without its own sidebar entry (Agreements, BOM) marks Toolbox, the section it belongs to.
  const active = tool && !(page === 'general' && canSearchGeneral()) ? 'toolbox' : page;
  const user = state.user, narrow = sideNarrow();
  let rail = false;
  try{rail = localStorage.getItem('desk.side') === 'rail';}catch{/* Opens expanded. */}
  if(narrow) rail = false;
  const todo = v60TodoCount();
  const names = {overview:['首页', 'home'], tasks:['任务', 'task'], members:['成员', 'users'], general:['通用图检索', 'search'], toolbox:['工具箱', 'toolbox']};
  const link = name => `<a class="lk-link tone-${name}" href="#${name}" title="${names[name][0]}"${active === name && !here ? ' aria-current="page"' : ''}>${icon(names[name][1])}<span>${names[name][0]}</span>${name === 'overview' && todo ? `<b class="nav-badge" aria-label="待我处理 ${todo}">${todo}</b>` : ''}</a>`;
  const hasActive = state.projects.some(p => p.status !== 'closed');
  const create = [
    canRootTask() && hasActive ? ['派发任务', 'data-action="new-task"', 'task'] : null,
    canProject() ? ['新建项目', 'data-action="new-project"', 'folder'] : null,
    isAdmin() ? ['导入计划表', 'data-wbs="import" data-value=""', 'upload'] : null,
    ['新建临时任务', 'data-action="new-personal"', 'clock'],
  ].filter(Boolean);
  const createMenu = `<details class="menu lk-create"><summary class="button primary" title="新建">${icon('plus')}<span>新建</span></summary><div class="menu-list" role="menu">${create.map(([text, attrs, symbol]) => `<button type="button" class="menu-item" role="menuitem" ${attrs}>${icon(symbol)}<span>${text}</span></button>`).join('')}</div></details>`;
  const station = stationBrand();
  const top = `<header class="lk-top">
    <div class="lk-lead"><button type="button" class="lk-toggle" data-action="view-side-toggle" ${narrow ? `aria-label="导航" aria-haspopup="true" aria-expanded="${sideFly.open}"` : `aria-label="收起或展开导航" title="收起或展开导航" aria-pressed="${!rail}"`}>${icon('sidebar')}</button><a class="lk-brand" href="#overview" title="${esc(station.detail || '首页')}"><span class="lk-brand-text"><strong><span>工程协同台</span>${session.demo ? '<em class="lk-demo" title="演示环境：这里是样例数据">演示</em>' : ''}</strong><small><span>国际技术部</span></small></span></a></div>
    <div class="lk-mid"><button type="button" class="search lk-find-box" data-action="desk-search" aria-label="搜索项目、任务或图纸">${icon('search')}<span class="lk-find-hint">搜索</span><kbd aria-hidden="true">/</kbd></button>${createMenu}</div>
    <div class="lk-tools"><button type="button" class="button compact" data-action="update-page"${pageUpdateReady ? '' : ' hidden'}>载入新版</button>${window.I18N ? '<button type="button" class="button compact" data-lang-switch></button>' : ''}<button type="button" class="button icon" data-action="refresh" aria-label="同步最新数据" title="同步最新数据">${icon('refresh')}</button><button type="button" class="button icon" data-action="settings" aria-label="设置" title="设置" aria-haspopup="dialog">${icon('settings')}</button><button type="button" class="identity" data-action="account" title="当前账号" aria-haspopup="dialog">${avatar(user)}<span><strong>${esc(user.name)}</strong><small>${roles[user.role][0]}</small></span>${icon('down')}</button></div>
  </header>`;
  const first = ['overview', 'tasks'], more = [...(canViewDirectory() ? ['members'] : []), ...(canSearchGeneral() ? ['general'] : []), 'toolbox'];
  const side = `<aside class="lk-side" id="desk-rail"><nav class="lk-nav" aria-label="主导航">${first.map(link).join('')}</nav>${v60SideProjects(here)}<hr class="lk-div"><nav class="lk-nav" aria-label="资料">${more.map(link).join('')}</nav></aside>`;
  shell.querySelector('header.topbar')?.remove();
  shell.querySelector('aside.desk-rail')?.remove();
  if(!rail) sidePeek.on = false;
  shell.className = `shell lk jr v60${rail ? (sidePeek.on ? ' is-peek' : ' is-rail') : ''}${narrow && sideFly.open ? ' is-side-open' : ''}`;
  shell.insertAdjacentHTML('afterbegin', top + side);
  // The sidebar is drawn again with every page draw; its marker grows in only when the current entry changed
  // (version 59 drew the sidebar once, so its marker never replayed on a view switch).
  {const aside = shell.querySelector('.lk-side'), on = aside?.querySelector('.lk-link[aria-current=page],.lk-link[data-within]'), key = on ? on.getAttribute('href') || on.textContent : '';
    if(aside && key === v60.sideOn) aside.classList.add('is-still');
    v60.sideOn = key;}
}
/* Motion on a switch inside a page (version 59: views.js and project.js add .is-switch to the part that changed, and
   refine.css plays view-in on it). Version 60 switched these parts with no transition, which read as a jump. One
   listener covers every switch control; the part named beside it gets the class once the new content is drawn. */
const V6_SWITCH = [
  ['.pp-tabs button[data-section]', b => document.getElementById(b.getAttribute('aria-controls'))],
  ['[data-plan-view]', b => b.closest('.pp6-plan')?.querySelector('[data-plan-body]')],
  ['[data-action="view-sh6-mode"]', b => b.closest('.sh6')?.querySelector('.sh6-box') || document.querySelector('.sh6-box')],
  ['[data-action="view-tk6-view"],.tk6-scope button[data-action="scope"]', () => document.getElementById('results-tasks')],
  // A tab of the Projects page redraws everything under the tabs; a view (Table, Gantt) only the results.
  ['[data-action="view-pj6-tab"]', () => document.querySelector('.pj6-page>.pj6-tabs~*')],
  ['[data-action="view-pj6-view"]', () => document.getElementById('results-projects')],
  ['[data-action="home-wait"]', b => b.closest('.hm6-waiting')?.querySelector('.hm6-wt-list')],
];
function v6SwitchIn(el){
  if(!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  el.classList.remove('is-switch'); void el.offsetWidth; el.classList.add('is-switch');
  el.addEventListener('animationend', event => {if(event.target === el) el.classList.remove('is-switch');}, {once:true});
}
document.addEventListener('click', event => {
  if(!event.target.closest) return;
  for(const [sel, part] of V6_SWITCH){
    const b = event.target.closest(sel);
    if(!b) continue;
    if(b.getAttribute('aria-selected') === 'true' || b.getAttribute('aria-pressed') === 'true') return;
    // The page keeps its height through the switch, so a shorter view cannot pull it up under the pointer.
    window.v6Stay?.freeze();
    // After the handlers of this click and a hash change they may start have drawn the new content.
    setTimeout(() => requestAnimationFrame(() => v6SwitchIn(part(document.contains(b) ? b : document.querySelector(sel) || b))), 20);
    return;
  }
}, true);
{
  const renderBefore = render;
  render = function(){
    const scroll = root.querySelector('.lk-side')?.scrollTop || 0;
    // The history index of this address is known before the page is drawn, so its back link names the right place.
    if(typeof v6Hist !== 'undefined'){v6HistStamp(); v6TabsFromHash();}
    renderBefore();
    if(state?.user){
      applyAccent();
      v60Shell();
      v60BackLinks();
      v6Title(); setTimeout(v6Title);
      const side = root.querySelector('.lk-side');
      if(side) side.scrollTop = scroll;
    }else{
      applyAccent();
      v60Auth();
    }
  };
}
/* The back links V2 draws on its sub-pages (a tool under Toolbox, WBS allocation) become the shared v6BackLink.
   Standard drawings has its own sidebar entry, so it is a top-level page and has none. */
function v60BackLinks(){
  const main = root.querySelector('#main');
  if(!main) return;
  const tool = main.querySelector(':scope>a.toolbox-back');
  if(tool){
    if(navPage() === 'general' && canSearchGeneral()) tool.remove();
    else tool.outerHTML = v6BackLink('工具箱', '#toolbox');
  }
}
// WBS allocation: V2's "返回项目详情" becomes the shared back link (to the project, or where the person came from).
{
  const before = wbsMatrix;
  wbsMatrix = function(p){
    const html = before(p);
    if(!p) return html;
    // The back link names the project, so the heading names the page and the line under it the project code.
    const head = `<header class="page-head"><div><h1>${esc(p.name)}</h1><p>${esc('WBS 分配 · ' + p.code)}</p></div>`;
    return html.replace(/<a class="wb-back"[^>]*>[\s\S]*?<\/a>/, () => v6BackLink(p.name, boardLink('detail', p.id)))
      .replace(head, () => `<header class="page-head"><div><h1>WBS 分配</h1><p><span class="mono">${esc(p.code)}</span></p></div>`);
  };
}
/* Sign-in page: language switch in the corner, no logo. Round five: the product is named once (V2 named it in the
   brand, the heading and the button), the heading and the button say what happens ("登录"), the trial note is one
   quiet line under the field instead of a tinted box, and the demo identities are the same compact two-column list
   as in the account window, the role written beside the team instead of a coloured tag. */
function v60Auth(){
  const card = root.querySelector('.auth-card');
  if(!card || card.querySelector('[data-lang-switch]')) return;
  card.classList.add('v6-auth');
  const brandBox = card.querySelector('.brand');
  if(brandBox) brandBox.outerHTML = '<div class="brand v6-brand"><strong>工程协同台</strong><small>国际技术部</small></div>';
  const form = card.querySelector('form[data-form="login"]');
  const heading = card.querySelector('h1');
  if(heading && form) heading.textContent = '登录';
  if(form && session.passwordless){
    form.querySelector('.notice')?.remove();
    form.querySelector('.field')?.insertAdjacentHTML('beforeend', '<small class="v6-hint">试用期不用密码，填账号或姓名即可。</small>');
  }
  const submit = form?.querySelector('button[type=submit]');
  if(submit) submit.textContent = '登录';
  const demo = card.querySelector('details');
  if(demo && demo.querySelector('.account-list')){
    demo.classList.add('v6-demo');
    demo.querySelector('summary').textContent = '或选一个演示身份';
    demo.querySelector('.account-list').outerHTML = v6IdList();
  }
  if(window.I18N) card.insertAdjacentHTML('afterbegin', '<div class="lang-row"><button type="button" class="button compact" data-lang-switch></button></div>');
}
/* The demo identities as one list: avatar, name, then team and role on one quiet line. The signed-in person is
   marked 当前 and cannot be chosen again. Used on the sign-in page and in the account window. */
function v6IdList(){
  const me = session.user?.id;
  return `<div class="account-list v6-ids">${(session.demoUsers || []).map(m => {
    const role = roles[m.role]?.[0] || '';
    const here = m.id === me;
    return `<button type="button" class="v6-id${here ? ' is-me' : ''}" data-action="demo-login" data-id="${esc(m.id)}"${here ? ' disabled aria-current="true"' : ''}>${avatar(m)}<span class="v6-id-text"><strong><span>${esc(m.name)}</span>${here ? '<em class="v6-id-now">当前</em>' : ''}</strong><small><span>${esc(m.team || m.username)}</span> · <span>${esc(role)}</span></small></span></button>`;
  }).join('')}</div>`;
}
// Switching language redraws the page: sentences that are built from parts read correctly only when drawn again.
document.addEventListener('i18n:change', () => {if(typeof state !== 'undefined' && state?.user && !document.querySelector('dialog[open]')) render();});

/* ---------- 4. Settings ----------
   Appearance (light, dark, system), colour scheme, look, theme, language, then
   the entries V2 already had (pet, signature, Home layout, local projects).
   The glass slider is gone: surfaces are opaque. */
{
  const syncBefore = syncAppearance;
  syncAppearance = function(){
    syncBefore();
    document.documentElement.dataset.material = 'opaque';
    document.documentElement.style.removeProperty('--glass-alpha');
    document.documentElement.style.removeProperty('--card-alpha');
  };
}
function showSettings(){
  // Round six: version 59's appearance choice (app.js showSettings): three framed options with a radio each.
  const modes = Object.entries(appearanceModes).map(([k, label]) => `<label><input type="radio" name="appearance" value="${k}"${k === appearanceMode ? ' checked' : ''}><span class="theme-swatch ${k}" aria-hidden="true"></span>${label}</label>`).join('');
  const row = (title, note, button) => `<div class="pet-settings-link"><div><strong>${title}</strong><small>${note}</small></div>${button}</div>`;
  openDialog('设置', `<fieldset class="appearance-options"><legend>外观</legend>${modes}</fieldset>${accentPicker()}${typeof funSettings === 'function' ? funSettings() : ''}${window.I18N ? `<div class="pet-settings-link"><div><strong>界面语言</strong><small translate="no">中文 / English</small></div><button type="button" class="button" data-lang-switch></button></div>` : ''}${row('首页布局', '栏目、顺序和显示宽度', btn('编辑首页', 'home-settings', {icon:'settings'}))}${row('个人电子签名', `${esc(state.user.name)} · 用于图纸审签`, btn('设置签名', 'my-signature', {icon:'edit'}))}${row('桌宠设置', '外观、安装与显示大小', btn('我的桌宠', 'pet-library', {icon:'chevron'}))}${window.pywebview ? row('本地项目', '新建项目的默认储存位置', btn('储存位置', 'local-storage', {icon:'folder'})) : row('本地项目', '新建项目的默认储存位置', '<span class="v6-set-off">在 Windows 客户端里设置</span>')}`);
  dialog.querySelector('.appearance-options').onchange = e => {
    if(!Object.hasOwn(appearanceModes, e.target.value)) return;
    appearanceMode = e.target.value; syncAppearance();
    try{localStorage.setItem(appearanceKey, appearanceMode);}catch{showToast('本次外观已切换，此设备不允许保存设置。', true);}
  };
  dialog.classList.add('v60-settings');
  // A window opened from Settings (Home layout, signature, pet, local projects) gets version 59's link back to Settings.
  dialog.dataset.view = 'settings:0';
}

/* ---------- 5. WBS allocation: who holds each row, merged groups and locks ----------
   V2 shows the designer only in the phase header, and only for the rows that are ticked, so the page does not say who
   holds which item until every row has been ticked in turn. Round five: a Designer column names the holder of every
   row (per phase when the two phases differ), marks a phase whose designer cannot change because files were already
   delivered under it, and the last column says in words which rows share one workflow (merged) or one plan, instead
   of V2's "计划 #12 · 流程 #31". The ids stay in the tooltip. */
function wb6PhaseNodes(phase){return (phase === 'preparation' ? prepCards : productionCards).map(([key]) => key).filter(key => key !== 'brief');}
// A phase is locked for a row when it has a designer and a delivered file of that phase is linked to the row: the
// server then refuses a change of designer (V2's "该阶段已有交付文件").
function wb6Locks(p, row){
  if(!row || row.sharedOnly) return [];
  const category = new Map(fileFrames(p.id).flatMap(a => a.files || []).map(f => [f.id, f.category]));
  const linked = (row.files || []).map(id => category.get(id)).filter(Boolean);
  return wbsPhases.filter(([phase]) => wbsPhaseAssignment(row, phase).owner_id && linked.some(c => wb6PhaseNodes(phase).includes(c))).map(([phase]) => phase);
}
// The other rows of the same merged workflow (same flow) and of the same shared plan, in this trade.
function wb6Group(p, row){
  const rows = (p.wbs?.rows || []).filter(r => r.trade === row.trade && r.id !== row.id);
  return {flow: rows.filter(r => r.flow_id === row.flow_id), plan: rows.filter(r => r.plan_id === row.plan_id && r.flow_id !== row.flow_id)};
}
function wb6Codes(rows){return rows.slice(0, 3).map(r => r.code).join(document.documentElement.lang === 'en' ? ', ' : '、') + (rows.length > 3 ? ` +${rows.length - 3}` : '');}
{
  const before = wbsMatrix;
  wbsMatrix = function(p){
    const html = before(p);
    const rows = p?.wbs?.rows;
    if(!rows || !html.includes('wb-matrix')) return html;
    const box = document.createElement('template');
    box.innerHTML = html;
    const table = box.content.querySelector('.wb-matrix');
    const canAssign = canAssignWbs(p);
    table.querySelector('thead .wb-row-head')?.insertAdjacentHTML('afterend', '<th scope="col" rowspan="2" class="wb6-who-h">设计人</th>');
    table.querySelector('colgroup')?.insertAdjacentHTML('afterend', '<colgroup span="1"></colgroup>');
    for(const input of table.querySelectorAll('tbody [data-wb-id]')){
      const th = input.closest('th'), tr = th.parentElement;
      const shared = input.hasAttribute('data-wb-shared');
      const row = shared ? null : rows.find(r => r.id === Number(input.dataset.wbId) && r.trade === wbsUI.trade);
      let who = '';
      if(!row) who = `<span class="wb6-none">${canAssign ? '待分配' : '没有可见分工'}</span>`;
      else{
        const locks = wb6Locks(p, row);
        const parts = wbsPhases.map(([phase, label]) => {
          const a = wbsPhaseAssignment(row, phase);
          return {phase, label: label.replace('设计', ''), owner: a.owner_id || 0, asked: a.request_status === 'pending' ? a.requested_owner : 0, locked: locks.includes(phase)};
        });
        const one = parts.every(x => x.owner === parts[0].owner && x.asked === parts[0].asked);
        // Round five, second pass: the server's rule is "a file of this phase is linked to the row", whatever the
        // file's stage, so the mark says what is true ("有文件"), not "已交付".
        const lock = '<span class="v6-chip wb6-lock" title="这个阶段已关联文件，不能换设计人。要换人，先在项目文件里解除关联。">' + icon('lock') + '<span>有文件</span></span>';
        // On a per-phase line the lock is the icon alone (its tooltip says why), so each phase keeps one line.
        const lockIcon = lock.replace(/<span>有文件<\/span>/, '');
        // Round six: the holder as version 59 shows a person (team-coloured avatar and name); a row nobody holds is an
        // amber tag, the one thing on this page that waits for the viewer; a change waiting for approval is a blue tag.
        const face = id => {const m = member(id); return m ? avatar(m) : '';};
        const say = (x, short) => (x.owner ? `<span class="wb6-name">${face(x.owner)}<span>${esc(memberName(x.owner))}</span></span>` : '<span class="tag gray wb6-open">待分配</span>') + (x.asked ? ` <span class="tag blue wb6-ask" title="换人申请等待审批">审批中 ${esc(memberName(x.asked))}</span>` : '') + (x.locked ? lockIcon : '');
        who = one ? `<span class="wb6-line">${say({...parts[0], locked: parts.some(x => x.locked)})}</span>` : parts.map(x => `<span class="wb6-line"><span class="wb6-ph">${esc(x.label)}</span> ${say(x, true)}</span>`).join('');
        // The plan sheet's suggested designer joins an unassigned row.
        if(one && !parts[0].owner && row.suggested) who += `<span class="wb6-line wb6-sug" title="计划表里写的设计人">建议 ${esc(row.suggested)}</span>`;
        tr.dataset.wb6Flow = row.flow_id;
        if(locks.length) tr.dataset.wb6Lock = locks.join(' ');
        // Last column: the merged workflow or shared plan in words.
        const g = wb6Group(p, row), scope = tr.lastElementChild;
        if(scope){
          scope.classList.add('wb6-scope');
          scope.title = `计划 #${row.plan_id} · 流程 #${row.flow_id}`;
          const with_ = (list, one, many) => list.length > 3 ? many.replace('{}', list.length) : one.replace('{}', esc(wb6Codes(list)));
          scope.innerHTML = g.flow.length ? `<span class="wb6-merged">${icon('layers')}<span>${with_(g.flow, '与 {} 合并', '与另外 {} 项合并')}</span></span>`
            : g.plan.length ? `<span>${with_(g.plan, '与 {} 共用计划', '与另外 {} 项共用计划')}</span>` : '';
          if(g.flow.length) tr.classList.add('wb6-in-merge');
        }
      }
      th.querySelector('.wb-row-suggested')?.remove();
      th.insertAdjacentHTML('afterend', `<td class="wb6-who">${who}</td>`);
      if(shared){const scope = tr.lastElementChild; scope.classList.add('wb6-scope'); scope.innerHTML = '<span class="wb6-none">项目共用，本专业未分工</span>';}
    }
    return box.innerHTML;
  };
}

/* ---------- 6. Plan sheet import: say what the server did not do ----------
   The server now reports dates it dropped because the importer is not the super administrator, and WBS codes
   it kept as written although they look like a range. V2's dialog shows neither, so they are added under its counts. */
{
  const before = api;
  const hold = {preview: null, skipped: 0};
  const note = result => {
    const tokens = (result.rows || []).flatMap(r => (r.notes || []).filter(n => n.kind === 'wbs_literal').map(n => n.token));
    const lines = [];
    if(result.dates_skipped) lines.push(`<p><b>${Number(result.dates_skipped)}</b> <span>个日期不会写入：只有超级管理员可以排期。</span></p>`);
    if(tokens.length) lines.push(`<p><span>按原样保留、未展开为区间的编号：</span><b>${tokens.slice(0, 6).map(esc).join(v6Sep())}</b>${tokens.length > 6 ? ` <span>等</span> <b>${tokens.length}</b> <span>个</span>` : ''}</p>`);
    return lines.join('');
  };
  const place = () => {
    const box = dialog.querySelector('[data-wb-preview]');
    const count = box?.querySelector('.wb-import-count');
    if(!count || !hold.preview || box.querySelector('.wb6-note')) return;
    const html = note(hold.preview);
    if(html) count.insertAdjacentHTML('afterend', `<div class="wb6-note" role="status">${html}</div>`);
  };
  new MutationObserver(place).observe(dialog, {childList: true, subtree: true});
  api = async function(path, options){
    const result = await before(path, options);
    if(path === 'wbs/preview'){hold.preview = result; setTimeout(place);}
    if(path === 'wbs/import') hold.skipped = Number(result?.dates_skipped) || 0;
    return result;
  };
  const toast = showToast;
  showToast = function(text, ...rest){
    if(hold.skipped && typeof text === 'string' && text.startsWith('已导入')){
      text += ` · ${hold.skipped} 个日期未写入，需超级管理员排期`;
      hold.skipped = 0;
    }
    return toast(text, ...rest);
  };
}

/* ---------- 7. Standard drawings: a message when the search service is out of reach ----------
   The page is a frame onto the search service on the office network. Away from that network V2 shows the
   service's raw error text inside the frame. The address is asked first; a failure gives a message and Retry. */
{
  const before = generalPage;
  generalPage = function(){
    const html = before();
    const src = html.match(/<iframe[^>]* src="([^"]+)"/)?.[1];
    if(!src) return html;
    setTimeout(async () => {
      const frame = document.getElementById('generalFrame');
      const panel = frame?.closest('.general-panel');
      if(!panel) return;
      let problem = '';
      try{
        const reply = await fetch(src, {credentials: 'same-origin'});
        if(!reply.ok || (reply.headers.get('content-type') || '').includes('json')){
          problem = (await reply.json().catch(() => null))?.error || `HTTP ${reply.status}`;
        }
      }catch{ problem = '无法连接服务。'; }
      if(!panel.isConnected) return;
      if(!problem){frame.hidden = false; panel.dataset.state = 'ready'; return;}
      panel.dataset.state = 'down';
      panel.innerHTML = empty('连不上通用图检索服务', '通用图检索服务在办公网络内，请连接办公网络后重试。', btn('重试', 'view-general-retry', {icon: 'refresh'})) + `<p class="v60-detail">${esc(problem)}</p>`;
    });
    return html.replace('<iframe ', '<iframe hidden data-v60-probe ');
  };
  // V2 keeps the page function in its tool table, so the table entry is replaced too.
  toolboxTools.get('general').render = generalPage;
}

/* ---------- 8. One meaning per colour in V2's status tables ---------- */
// V2 shows an active project in green and a not-started task in amber. Ours: blue is in progress,
// green is done, grey is not started.
projectStatus.active[1] = 'blue';
taskStatus.pending[1] = 'gray';
// Round six, second pass: green is only for finished work. A request that was approved and handed out is work that
// has started (blue); a role is who a person is, not a state, so every role tag is neutral.
if(typeof dispatchStatus !== 'undefined') dispatchStatus.approved[1] = 'blue';
for(const key of Object.keys(roles)) roles[key][1] = 'gray';

/* ---------- 9. Avatars exactly as version 59 (desk.js section 18): one colour per team, two letters ---------- */
// Round six: version 59's rule restored without change. A Chinese name shows its last two characters (王总, 张三,
// 袁组长 reads 组长); a Latin name shows the first letters of its first and last word. The colour comes from the team
// (data-c, styled in refine.css), the role is a class. Every module draws people through this one function.
// The one adaptation: V2 keeps the discipline beside the team, so a person without a team word takes it from there.
const v6NameTitles = ['组长', '经理', '主管', '主任', '总监', '总工', '部长', '科长', '老师', '员工', '总', '工'];
{
  const teamHue = [['电气',0],['文控',1],['技术',2],['机械',3],['暖通',4]];
  avatar = function(m){
    const hue = teamHue.find(([word]) => String(m.team || m.discipline || '').includes(word))?.[1] ?? 5, name = String(m.name || '').trim();
    const words = name.split(/\s+/).filter(Boolean);
    // Round six, second pass: a name that is a surname and a title (袁组长, 李组长) shows the surname, so two leads do
    // not both read 组长; a two-character name (王总) keeps both characters.
    const chars = [...name], titled = chars.length >= 3 && v6NameTitles.includes(chars.slice(-2).join(''));
    const text = /^[\x00-\u024f]+$/.test(name) && name ? (words.length > 1 ? words[0][0] + words.at(-1)[0] : name.slice(0,2)).toUpperCase() : titled ? chars.slice(0, -2).join('') : chars.slice(-2).join('').toUpperCase();
    return `<span aria-hidden="true" class="avatar ${esc(m.role)}" data-c="${hue}">${esc(text)}</span>`;
  };
}

// Review round. One date format across the product: V2's time() writes 2026/12/11 (the Chinese locale's form),
// our pages write 2026-12-11. V2's dates now follow ours; the <time> element and its datetime stay.
{
  const pad = n => String(n).padStart(2, '0');
  time = function(value, withTime = false){
    if(!value) return '—';
    const d = new Date(value.length === 10 ? `${value}T00:00` : value);
    if(!Number.isFinite(d.getTime())) return '—';
    const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    return `<time datetime="${esc(value)}">${withTime && value.length > 10 ? `${day} ${pad(d.getHours())}:${pad(d.getMinutes())}` : day}</time>`;
  };
}

// Review round. In the English interface a search also matches the English text of a name (the sample and real
// project names are Chinese, shown translated), as version 59 did.
{
  const before = matches;
  matches = function(query, ...values){
    if(before(query, ...values)) return true;
    if(typeof I18N === 'undefined' || I18N.lang?.() === 'zh' || document.documentElement.lang !== 'en') return false;
    return before(query, ...values.map(v => typeof v === 'string' && /[一-鿿]/.test(v) ? I18N.t(v) : v));
  };
}

/* ---------- 10. Routes, history and the way back ----------
   Round four (the owner: "there are no back buttons, all the routes"). Every page, tab and view has its own hash
   (the page modules write theirs); this section makes the browser's history behave around them:
   - each history entry gets an index (history.state.v6i), so the shell knows the route the person came from;
   - an open window, side panel or dialog takes a history entry of its own, so Back closes it before leaving the page;
   - the scroll position of each entry is kept and returned on Back and Forward;
   - an unknown or forbidden address lands on Home with a short notice, never on a blank page;
   - the document title names the page (and follows the language).
   v6BackLink(label, hash) is the one back link for pages below the top level: it names and opens the parent page
   (label and hash), going Back in history when the person came from that parent, so its scroll position returns. */
const v6Hist = {at:0, list:[], ignore:0, layer:false, layerHref:'', scroll:null, notice:''};
try{const saved = JSON.parse(sessionStorage.getItem('v6.hist') || 'null'); if(saved && Array.isArray(saved.list)) v6Hist.list = saved.list;}catch{/* A fresh list. */}
function v6HistSave(){try{sessionStorage.setItem('v6.hist', JSON.stringify({list:v6Hist.list.slice(-60)}));}catch{/* Kept for this page only. */}}
function v6HistState(patch){history.replaceState({...(history.state || {}), ...patch}, '');}
function v6HistStamp(){
  const st = history.state || {};
  if(Number.isInteger(st.v6i)) v6Hist.at = st.v6i;
  else{v6Hist.at = v6Hist.list.length ? v6Hist.at + 1 : 0; v6Hist.list.length = v6Hist.at; v6HistState({v6i:v6Hist.at});}
  v6Hist.list[v6Hist.at] = location.hash || '#overview';
  v6HistSave();
}
v6HistStamp();
// The name of a route, for a back link ("项目", a project's name, "工具箱").
function v6RouteName(hash){
  const [page, kind, id] = String(hash || '').replace(/^#/, '').split('/').map(x => {try{return decodeURIComponent(x);}catch{return x;}});
  if(page === 'projects' && (kind === 'detail' || kind === 'matrix')){
    const p = fromId(state?.projects || [], String(id));
    return kind === 'matrix' ? 'WBS 分配' : p ? p.name : '项目';
  }
  const names = {overview:'首页', tasks:'任务', projects:'项目', members:'成员', toolbox:'工具箱', flows:'工作流'};
  return names[page] || toolboxTools.get(page)?.label || '首页';
}
// The nearest earlier entry that is a different address (an open window repeats the address of its page).
function v6CameFrom(){
  const here = location.hash || '#overview';
  for(let i = v6Hist.at - 1; i >= 0; i--) if(v6Hist.list[i] && v6Hist.list[i] !== here) return {hash:v6Hist.list[i], steps:i - v6Hist.at};
  return null;
}
/* Round five: the link always names the parent page (label), never the page it sits on or an unrelated page the
   person happened to come from. When the entry just before this one is that parent (or one of its tabs), the link
   goes Back in history, so the parent returns at its tab and scroll position; otherwise it opens the parent. */
/* One grip for every side panel that resizes (round five, second pass). Panels add v6Grip() at their left edge;
   v60.css section 16 styles it, and the existing grips of the page modules (pj6, pp6, tk6, sh6, pl6) the same way. */
window.v6Grip = function(label = '拖动调整宽度'){
  return `<span class="v6-grip" role="separator" aria-orientation="vertical" tabindex="0" aria-label="${esc(label)}" title="${esc(label)}，双击恢复"></span>`;
};
window.v6BackLink = function(label, hash){
  const from = v6CameFrom();
  const parent = String(hash || '#overview');
  const isParent = from && (from.hash === parent || from.hash.startsWith(parent + '/') || (parent === '#overview' && from.hash === '#home'));
  const href = isParent ? from.hash : parent;
  return `<nav class="crumb v6-crumb" aria-label="返回"><a class="v6-back" href="${esc(href)}"${isParent ? ` data-v6-steps="${from.steps}"` : ''} title="返回${esc(label)}">${icon('back')}<span>${esc(label)}</span></a></nav>`;
};
document.addEventListener('click', event => {
  const link = event.target.closest?.('a.v6-back[data-v6-steps]');
  if(!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const steps = Number(link.dataset.v6Steps);
  if(steps < 0 && v6Hist.at + steps >= 0 && v6Hist.list[v6Hist.at + steps] === link.getAttribute('href')){event.preventDefault(); history.go(steps);}
});
// Index bookkeeping runs before V2's own hashchange handler (capture), so a page drawn on arrival knows where it came from.
window.addEventListener('hashchange', v6HistStamp, true);
window.addEventListener('popstate', event => {
  const st = event.state || {};
  if(Number.isInteger(st.v6i)) v6Hist.at = st.v6i;
  if(v6Hist.ignore){v6Hist.ignore--; return;}
  v6Hist.scroll = Number.isFinite(st.v6s) ? st.v6s : null;
  // Back while a window or panel is open: close it and stay on the page.
  if(v6Hist.layer && v6LayersOpen()){v6Hist.layer = false; v6CloseTop(); return;}
  v6Hist.layer = false;
});
// After V2 has drawn the page it arrived at, Back and Forward return to the place the person had scrolled to.
window.addEventListener('hashchange', () => {
  const y = v6Hist.scroll;
  v6Hist.scroll = null;
  if(y != null) requestAnimationFrame(() => window.scrollTo({top:y, behavior:'instant'}));
});
{
  let timer = 0;
  window.addEventListener('scroll', () => {clearTimeout(timer); timer = setTimeout(() => {try{v6HistState({v6s:Math.round(scrollY)});}catch{/* Too many calls: skipped. */}}, 160);}, {passive:true});
}
// 11 December 2026 (night), "sao bấm đổi function mà tất cả element nhảy": V2 sends the page to the top on every
// change of address. A change of tab or view inside one page (a project's tabs and plan views, the views of Tasks and
// of Projects) now keeps the page where the person was, as version 59 does. A link from deep in the page to another
// tab lands with that tab's own controls at the top, never in the middle of the new content.
{
  const pageKey = url => {
    const seg = (String(url || '').split('#')[1] || '').split('/');
    return seg[0] === 'projects' && seg[1] === 'detail' ? seg.slice(0, 3).join('/') : seg[0] || '';
  };
  window.v6PageKey = pageKey;
  // V2's handler is registered first and has already redrawn the page and scrolled to the top when this one runs
  // (on window, listeners run in the order they were added, capture or not). The scroll event of that jump has not
  // been sent yet, so the last position seen is still the place the person was reading.
  let lastY = 0;
  window.addEventListener('scroll', () => {lastY = window.scrollY;}, {passive:true});
  // A shorter view would pull the page up under the pointer; until the person scrolls back up, the page keeps the
  // height it needs to stay put.
  const hold = px => {const main = document.querySelector('.main'); if(main) main.style.minHeight = px ? `${px}px` : '';};
  window.addEventListener('scroll', () => {if(held && window.scrollY < held - 40){held = 0; hold(0);}}, {passive:true});
  let held = 0;
  // Called at the click on a tab or view control, before anything is redrawn (the switch itself may shorten the
  // page at once, ahead of the change of address).
  window.v6Stay = {freeze(){
    const main = document.querySelector('.main'), y = window.scrollY;
    if(!main || y < 1) return;
    hold(Math.ceil(y + window.innerHeight - (main.getBoundingClientRect().top + y))); held = y; lastY = y;
  }};
  window.addEventListener('hashchange', event => {
    const y = held || lastY;
    held = 0; hold(0);
    if(!y || !pageKey(event.oldURL) || pageKey(event.oldURL) !== pageKey(event.newURL)) return;
    const seen = el => el && el.getClientRects().length ? el : null;
    const bar = seen(document.querySelector('.design-plan [data-plan-view]')?.parentElement) || seen(document.querySelector('.pp-tabs'));
    const top = document.querySelector('header.lk-top')?.getBoundingClientRect().bottom || 0;
    const cap = bar ? Math.max(0, Math.round(bar.getBoundingClientRect().top + window.scrollY - top - 8)) : y;
    const to = Math.min(y, cap), main = document.querySelector('.main');
    // The new view may still be drawing (and may end shorter), so the height is held whatever its size is now.
    if(main){hold(Math.ceil(to + window.innerHeight - (main.getBoundingClientRect().top + window.scrollY))); held = to;}
    window.scrollTo({top:to, behavior:'instant'});
  });
}
// Windows, side panels and dialogs: the shared dialog, the step panel and any other open <dialog>.
function v6LayersOpen(){return [...document.querySelectorAll('dialog[open]')].filter(d => !d.classList.contains('is-closing')).length;}
function v6CloseTop(){
  if(dialog.open){if(typeof tk6CloseNow === 'function') tk6CloseNow(); else closeDialog(); return;}
  const step = document.getElementById('pp6-panel');
  if(step?.open && typeof pp6CloseStep === 'function'){pp6CloseStep(); return;}
  [...document.querySelectorAll('dialog[open]')].at(-1)?.close();
}
new MutationObserver(() => {
  if(typeof state === 'undefined' || !state?.user) return;
  const open = document.querySelectorAll('dialog[open]').length > 0;
  if(open && !v6Hist.layer){
    v6Hist.layer = true; v6Hist.layerHref = location.href;
    v6Hist.at += 1; v6Hist.list.length = v6Hist.at; v6Hist.list[v6Hist.at] = location.hash || '#overview'; v6HistSave();
    history.pushState({v6i:v6Hist.at, v6layer:1, v6s:Math.round(scrollY)}, '');
  }else if(!open && v6Hist.layer){
    v6Hist.layer = false;
    // Closed in the page (close button, Esc, a saved form): take back the entry it added, unless a link moved on.
    if(location.href === v6Hist.layerHref && history.state?.v6layer){v6Hist.ignore++; history.back();}
  }
}).observe(document.body, {subtree:true, attributes:true, attributeFilter:['open']});

// Unknown or forbidden addresses: V2 quietly shows Home; the person is told why.
{
  const before = navRoute;
  navRoute = function(){
    let raw = location.hash.slice(1);
    try{raw = decodeURIComponent(raw);}catch{/* As written. */}
    const asked = raw.split('/')[0];
    // #home is another name for Home (#overview): the address is corrected quietly, with no notice.
    if(asked === 'home'){
      history.replaceState(history.state, '', '#overview' + raw.slice(4).replace(/^\/?$/, ''));
      if(typeof v6Hist !== 'undefined' && v6Hist.list[v6Hist.at] === '#home') v6Hist.list[v6Hist.at] = '#overview';
      return before();
    }
    const out = before();
    if(asked && out.page !== asked && !v6Hist.notice && typeof state !== 'undefined' && state?.user){
      const tool = toolboxTools.get(asked);
      v6Hist.notice = (asked === 'members' || tool) ? '你没有打开这个页面的权限，已回到首页。' : '找不到这个页面，已回到首页。';
      if(location.hash.slice(1).split('/')[0] === asked) history.replaceState(history.state, '', '#overview');
      setTimeout(() => {const text = v6Hist.notice; v6Hist.notice = ''; if(text) showToast(text, true);});
    }
    return out;
  };
}
// The document title names the page: a project, WBS allocation of a project, a tool, or the section.
function v6Title(){
  const {page, rest} = navRoute();
  const t = v60T;
  const p = page === 'projects' && ['detail', 'matrix'].includes(rest[0]) ? fromId(state.projects, String(rest[1])) : null;
  const names = {overview:'首页', tasks:'任务', projects:'项目', members:'成员', toolbox:'工具箱'};
  // A section is named as its sidebar entry reads (already in the page's language).
  const side = root.querySelector(`.lk-side a.lk-link[href="#${page}"]>span`)?.textContent.trim();
  const label = p ? (rest[0] === 'matrix' ? `${t('WBS 分配')} · ${t(p.name)}` : t(p.name)) : side || t(toolboxTools.get(page)?.label || names[page] || '首页');
  document.title = `${label} · ${t('工程协同台')}`;
}
document.addEventListener('i18n:change', () => {if(typeof state !== 'undefined' && state?.user) v6Title();});

/* Tabs and views of the Tasks and Members pages have their own address, so reload, a shared link, Back and Forward
   return to the same tab and view: #tasks/<all|mine|assigned|dispatch>/<board|check|calendar|table|gantt>,
   #members/<org|disc>. A switch adds a history entry without redrawing the page twice. */
const V6_DIR = {org:'组织架构', disc:'专业分类'};
let v6TabsApplied = '';
function v6TabsFromHash(){
  // Only on arrival at an address: a redraw after a switch in the page must not put the old tab back.
  if(typeof state === 'undefined' || !state?.user || location.hash === v6TabsApplied) return;
  v6TabsApplied = location.hash;
  const {page, rest} = navRoute();
  if(page === 'tasks'){
    if(['all', 'mine', 'assigned', 'dispatch'].includes(rest[0])) filters.tasks.scope = rest[0];
    if(rest[1] && Object.hasOwn(deskTaskViews, rest[1])) sessionTaskViews.set(state.user.id, rest[1]);
  }
  if(page === 'members' && V6_DIR[rest[0]]) directoryView = V6_DIR[rest[0]];
}
function v6TabsHash(){
  const page = navPage();
  if(page === 'tasks' && filters.tasks.scope) return `#tasks/${filters.tasks.scope}${filters.tasks.scope === 'dispatch' ? '' : `/${deskTaskView()}`}`;
  if(page === 'members') return `#members/${directoryView === '组织架构' ? 'org' : 'disc'}`;
  return '';
}
function v6TabsSync(push){
  const want = v6TabsHash();
  if(!want || want === location.hash) return;
  v6TabsApplied = want;
  if(push){v6Hist.at += 1; v6Hist.list.length = v6Hist.at; v6Hist.list[v6Hist.at] = want; v6HistSave(); history.pushState({v6i:v6Hist.at, v6s:0}, '', want);}
  else{history.replaceState(history.state, '', want); v6Hist.list[v6Hist.at] = want; v6HistSave();}
}
// A click on a tab or view control adds an entry; any other redraw only completes the address in place.
let v6TabClick = false;
document.addEventListener('click', event => {
  if(!event.target.closest?.('[data-action="scope"],[data-action="task-view"],[data-action="directory-view"],[data-action="view-tk6-view"]')) return;
  v6TabClick = true;
  setTimeout(() => {if(v6TabClick){v6TabClick = false; v6TabsSync(true);}}, 0);
}, true);
{
  const before = render;
  render = function(){before(); if(typeof state !== 'undefined' && state?.user){v6TabsSync(v6TabClick); v6TabClick = false;}};
}

/* ---------- 11. Empty date fields in V2's plain forms ----------
   V2's forms use the browser's date box, which shows "dd/mm/yyyy" when empty. Every date field outside version 59's
   own date overlays now follows the shared rule: empty and not focused, it reads "未排期" (the browser's text hidden);
   focused, the browser's own field takes over; filled, it shows the date as before. The field is wrapped in place
   (same width), so the form's layout does not change. */
function v6DateFields(scope){
  for(const input of scope.querySelectorAll('input[type=date]:not([data-v6-date])')){
    if(input.closest('.dk-dwrap,.v6-dwrap')) continue;
    input.dataset.v6Date = '1';
    const wrap = document.createElement('span');
    wrap.className = 'v6-dwrap';
    input.before(wrap);
    const pad = parseFloat(getComputedStyle(input).paddingLeft) || 8, border = parseFloat(getComputedStyle(input).borderLeftWidth) || 0;
    wrap.innerHTML = `<span class="dk-dshow is-none" aria-hidden="true" style="padding-left:${pad + border}px">未排期</span>`;
    wrap.append(input);
    wrap.classList.toggle('is-empty', !input.value);
  }
}
{
  let queued = false;
  new MutationObserver(() => {
    if(queued) return;
    queued = true;
    requestAnimationFrame(() => {queued = false; v6DateFields(document);});
  }).observe(document.documentElement, {childList:true, subtree:true});
  const mark = event => {const input = event.target; if(input?.dataset?.v6Date) input.parentElement?.classList.toggle('is-empty', !input.value);};
  document.addEventListener('input', mark, true);
  document.addEventListener('change', mark, true);
}

/* ---------- 11. A notice with one action (version 59's toastAction, project.js) ----------
   The notice at the lower left carries one action, for example Undo after a card was dragged to another column.
   Ctrl+Z or Cmd+Z runs Undo while the notice is shown, as in version 59. */
let v6ToastRun = null;
window.v6ToastAct = function(message, label, run){
  showToast(message);
  v6ToastRun = null;
  if(!label) return;
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'toast-act'; button.textContent = label;
  // Any action runs once (Open task, View, Undo); only Undo also answers Ctrl+Z or Cmd+Z.
  let used = false;
  const go = () => {if(used || !button.isConnected) return; used = true; if(v6ToastRun === go) v6ToastRun = null; toast.hidden = true; run();};
  button.onclick = go;
  v6ToastRun = label === '撤销' ? go : null;
  toast.append(button);
};
document.addEventListener('keydown', event => {
  if(!v6ToastRun || toast.hidden || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'z') return;
  if(event.target.closest?.('input,textarea,select,[contenteditable]')) return;
  event.preventDefault(); v6ToastRun();
});

/* Round five: any text cut by its box shows the whole text as a tooltip when the pointer rests on it,
   unless the element or an ancestor already has a title. */
document.addEventListener('mouseover', event => {
  const el = event.target;
  if(!(el instanceof HTMLElement) || el.closest('[title]') || el.children.length > 3) return;
  // Only a short piece of text that its own box cuts (an ellipsis or a line clamp). A page, a window or a list that
  // merely scrolls is not cut text: it once gave the whole page's text as a tooltip.
  const css = getComputedStyle(el);
  const cut = css.textOverflow === 'ellipsis' || (css.webkitLineClamp && css.webkitLineClamp !== 'none');
  if(!cut || (css.overflowX !== 'hidden' && css.overflowY !== 'hidden' && css.overflowX !== 'clip')) return;
  if(el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1) return;
  const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
  if(text && text.length <= 200) el.title = text;
}, {passive:true});

/* ---------- 12. Round five: the shell's windows and small pages ----------
   The owner: "make everything look better and more user centric". Each window below now opens with what it is about
   (a person, a search, a tool), then where it stands, then what can be done; no field lists, no coloured role tags,
   no bare zeros, no dead ends. Every function V2 offered in these places is kept. */

/* Account window: who is signed in as one identity line (V2 showed name, user name, role and team as four form
   fields), the trial note as one quiet line, the demo identities as the shared list, and V2's footer unchanged. */
showAccount = function(){
  const u = state.user;
  const role = roles[u.role]?.[0] || '';
  const head = `<div class="v6-me">${avatar(u)}<div class="v6-me-text"><strong>${esc(u.name)}</strong><small><span>${esc(role)}</span>${u.team ? ` · <span>${esc(u.team)}</span>` : ''}</small><small><span>用户名</span> <span class="mono">${esc(u.username)}</span></small></div></div>`;
  const note = session.passwordless ? '<p class="v6-quiet">试用期不用密码，选一个身份即可切换；上线前恢复密码登录。</p>' : '';
  const list = session.demo && session.demoUsers?.length ? `<section class="v6-switch"><h3>切换演示身份</h3>${v6IdList()}</section>` : '';
  openDialog('当前账号', head + note + list, {footer:`${session.passwordless ? '' : btn('修改密码', 'change-password', {icon:'edit'})}${btn('退出登录', 'logout', {icon:'logout'})}`});
  dialog.classList.add('v6-account');
};

/* Search ("/" or the box in the top bar). V2's window listed bare names under four headings and showed nothing
   before the first letter. Now: before typing, the projects opened last; while typing, up to six hits per kind with
   the line that tells them apart (code, project, date, state) and "显示全部 N" for the rest; the arrow keys move
   through the hits and Enter opens the first. The kinds, the matching and the actions behind a hit are V2's. */
searchDeskRecords = function(){
  openDialog('搜索', `<label class="search v6-find">${icon('search')}<input id="desk-query" type="search" autocomplete="off" placeholder="项目、任务或图纸" aria-label="搜索项目、任务或图纸"></label><div id="desk-matches" class="v6-finds" aria-live="polite"></div>`);
  dialog.classList.add('v6-search');
  const input = dialog.querySelector('#desk-query'), out = dialog.querySelector('#desk-matches');
  const open = new Set();
  const thumb = p => p ? `<i class="pj-cv sm desk-thumb ${deskCover(p)}" aria-hidden="true"></i>` : '';
  const glyph = name => `<span class="v6-hit-ico" aria-hidden="true">${icon(name)}</span>`;
  const due = t => t.due_at ? v6DueSay(t.due_at, isLate(t)) : '<span>无截止日期</span>';
  // Status as quiet text (the shared rule): finished work grey with a small check, waiting for someone amber,
  // in progress blue, not started grey. No filled tags in a list of hits.
  const waitingStates = ['checking', 'reviewing', 'approving', 'awaiting_stamp', 'returned'];
  const said = (map, key) => {
    const text = map[key]?.[0];
    if(!text) return '';
    const tone = ['done', 'stamped', 'closed'].includes(key) ? 'is-done' : waitingStates.includes(key) ? 'is-wait' : key === 'progress' || key === 'active' ? 'is-run' : 'is-idle';
    return `<span class="v6-st ${tone}">${tone === 'is-done' ? icon('check') : ''}<span>${esc(text)}</span></span>`;
  };
  // The subtitle never repeats the title: a code already at the start of the title is left out.
  const codeOf = d => d.code && !String(d.title || '').startsWith(d.code) ? `<span class="mono">${esc(d.code)}</span> · ` : '';
  // Round five, third pass: a group head is a count with its noun ("6 个任务", "6 tasks"), so English plurals agree.
  const kinds = [
    ['{} 个项目', 'project', () => state.projects, p => [p.name, p.code || ''], p => [thumb(p), `<span class="mono">${esc(p.code || '')}</span>${p.status === 'closed' ? ` · ${said(projectStatus, 'closed')}` : ''}`]],
    ['{} 个任务', 'task', () => state.tasks, t => [t.title, '', t.project_id ? projectName(t.project_id) : ''], t => [glyph('task'), `${t.project_id ? `<span>${esc(projectName(t.project_id))}</span> · ` : ''}${t.status === 'done' ? said(taskStatus, 'done') : `${due(t)} · ${said(taskStatus, t.status)}`}`]],
    ['{} 个图纸包', 'package', () => packages(), s => [s.name, s.code || '', s.project_id ? projectName(s.project_id) : ''], s => [glyph('folder'), `<span>${esc(projectName(s.project_id))}</span>${s.count != null ? ` · <span>${Number(s.count)} 张</span>` : ''}`]],
    ['{} 张图纸', 'drawing', () => state.drawings, d => [d.title, d.code || '', d.project_id ? projectName(d.project_id) : ''], d => [glyph('file'), `${codeOf(d)}<span>${esc(projectName(d.project_id))}</span>${drawingStatus[d.status] ? ` · ${said(drawingStatus, d.status)}` : ''}`]],
  ];
  // A project opens its page (V2 opened its old project window); the other kinds open their windows as in V2.
  const hit = (action, item, lead, line) => {
    const inner = `${lead}<span class="v6-hit-text"><strong>${esc(item.title || item.name)}</strong><small>${line}</small></span>`;
    return action === 'project' ? `<a class="v6-hit" href="${boardLink('detail', item.id)}" data-v6-go>${inner}</a>` : `<button type="button" class="v6-hit" data-action="${action}" data-id="${esc(item.id)}">${inner}</button>`;
  };
  const paint = () => {
    const query = input.value.trim();
    if(!query){
      const recent = v60Recent().map(id => fromId(state.projects, id)).filter(Boolean).slice(0, 5);
      out.innerHTML = recent.length ? `<section><h3>最近打开</h3>${recent.map(p => hit('project', p, thumb(p), `<span class="mono">${esc(p.code || '')}</span>`)).join('')}</section>` : '<p class="v6-quiet v6-find-tip">按名称、编号或项目查找项目、任务、图纸包和图纸。</p>';
      return;
    }
    const html = kinds.map(([name, action, list, fields, look]) => {
      // Open work first; finished work last and quiet (no colour), as everywhere else.
      const hits = (list() || []).filter(item => matches(query, ...fields(item))).sort((x, y) => Number(['done', 'stamped', 'closed'].includes(x.status)) - Number(['done', 'stamped', 'closed'].includes(y.status)));
      if(!hits.length) return '';
      const shown = open.has(action) ? hits : hits.slice(0, 6);
      const more = hits.length > shown.length ? `<button type="button" class="text-button v6-find-more" data-v6-more="${action}">显示全部 ${hits.length}</button>` : '';
      return `<section><h3><span>${name.replace('{}', hits.length)}</span></h3>${shown.map(item => {const [lead, line] = look(item); return hit(action, item, lead, line);}).join('')}${more}</section>`;
    }).join('');
    out.innerHTML = html || `<p class="v6-quiet v6-find-tip">没有找到“${esc(query)}”</p>`;
  };
  input.addEventListener('input', () => {open.clear(); paint();});
  // Escape closes the window at once (a search field would first clear itself, so a second press was needed).
  input.addEventListener('keydown', event => {if(event.key === 'Escape'){event.preventDefault(); event.stopPropagation(); closeDialog();}});
  out.addEventListener('click', event => {
    const more = event.target.closest('[data-v6-more]');
    if(more){open.add(more.dataset.v6More); paint(); out.querySelector(`[data-v6-more="${more.dataset.v6More}"]`)?.focus();}
  });
  dialog.addEventListener('keydown', event => {
    if(!dialog.classList.contains('v6-search') || !['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return;
    const hits = [...out.querySelectorAll('.v6-hit')];
    if(event.key === 'Enter'){
      if(event.target === input && hits[0]){event.preventDefault(); event.stopPropagation(); hits[0].click();}
      return;
    }
    if(!hits.length) return;
    event.preventDefault();
    const at = hits.indexOf(document.activeElement);
    if(event.key === 'ArrowDown') hits[Math.min(hits.length - 1, at + 1)].focus();
    else if(at <= 0) input.focus();
    else hits[at - 1].focus();
  });
  paint();
  input.focus();
};

/* A member's window (Members page, a name anywhere). V2 opened with seven form fields and a task table with a
   dragged-progress column and a "项目任务" tag on every row. Now: the person in one line (role, team, discipline,
   manager, user name; the account state only when it is not the usual one), four figures that match the member
   card, then the unfinished work as a list (due date and state, the overdue first), the projects and the drawings.
   V2's sections, links and footer actions are all kept. */
// Round six: version 59's person window (refine.css: .person-dialog, .pg-stats strip, .pk two columns, .ht-row with a
// due chip and the face, .pg-proj with the cover). A task's state shows only when it has not started.
function v6DueChip(t){
  // Round six, second pass: the shared due chip (v60.css .v6-chip): overdue red, due within 7 days amber, else a
  // plain date.
  if(!t.due_at) return '<span class="v6-chip is-done">无截止日期</span>';
  const d = String(t.due_at).slice(0, 10), today = todayDate(), days = Math.round((Date.parse(d) - Date.parse(today)) / 864e5);
  if(isLate(t)) return `<span class="v6-chip is-late" title="${d}"><span>逾期 ${Math.max(1, -days)} 天</span></span>`;
  const say = days === 0 ? '今天' : days === 1 ? '明天' : d.slice(0, 4) === today.slice(0, 4) ? d.slice(5) : d;
  return `<span class="v6-chip${days <= 7 ? ' is-soon' : ''}" title="${d}"><span>${say}</span></span>`;
}
memberWork = function(tasks = [], personalTasks = [], who = null){
  const items = [...tasks, ...personalTasks].sort((a, b) => Number(isLate(b)) - Number(isLate(a)) || Number(!a.due_at) - Number(!b.due_at) || byDue(a, b));
  const linked = new Set(state.tasks.map(t => t.id));
  const rows = items.map(t => {
    const personal = t.project_id == null;
    const name = personal ? t.title : (typeof window.tk6TaskTitle === 'function' && window.tk6TaskTitle(t) || t.title);
    const where = personal ? '临时任务' : projectName(t.project_id);
    const m = member(t.assignee_id) || who;
    const face = m ? `<span class="pc-face" title="${esc(m.name)}">${avatar(m)}</span>` : '<span></span>';
    const st = t.status === 'pending' ? `${tag(taskStatus, t.status)} ` : '';
    const text = `<span class="ht-text"><span class="ht-title">${esc(name)}</span><span class="ht-sub">${esc(where)}</span></span><span class="ht-due">${st}${v6DueChip(t)}</span>${face}`;
    return `<li>${!personal && linked.has(t.id) ? `<button type="button" class="ht-row" data-action="task" data-id="${t.id}"><i class="ty" aria-hidden="true"></i>${text}</button>` : `<div class="ht-row"><i class="ty" aria-hidden="true"></i>${text}</div>`}</li>`;
  });
  return `<section class="pk-block"><h3><span>未完成任务</span><b>${items.length}</b></h3>${rows.length ? `<ul class="pk-list">${rows.join('')}</ul>` : '<p class="pk-none">没有未完成的任务</p>'}</section>`;
};
renderMember = function({member:m, projects, tasks, personal_tasks, drawings}){
  const footer = canEditMember(m) ? `${btn('关闭', 'close')}${btn('编辑成员', 'edit-member', {id:m.id, icon:'edit'})}${canDeleteMember(m) ? btn('删除成员', 'delete-member', {id:m.id, icon:'close'}) : ''}` : btn('关闭', 'close');
  const field = String(m.discipline || '');
  const parts = [roles[m.role]?.[0] || '', m.team || '', field && !field.startsWith(String(m.team || '').replace(/组$/, '') || '\u0000') ? field : ''].filter(Boolean);
  const stateTag = m.active === 0 ? '<span class="tag gray">已停用</span>' : m.pending ? '<span class="tag yellow">账号待开通</span>' : '';
  const boss = m.manager_id == null ? '' : `<span><span>直属上级</span> ${recordLink('member', m.manager_id)}</span>`;
  const user = `<span><span>用户名</span> <span class="mono">${m.pending ? '待开通' : esc(m.username)}</span></span>`;
  const facts = `<p class="v6-pg-facts">${[boss, user, `<span><span>目录分类</span> <span>${esc(memberCategory(m))}</span></span>`].filter(Boolean).join('<i aria-hidden="true"> · </i>')}</p>`;
  const dress = () => {
    // Version 59's head: face, name, role and team on one line.
    const head = dialog.querySelector('.dialog-head'), h2 = head?.querySelector('h2');
    if(!h2) return;
    h2.insertAdjacentHTML('beforebegin', `<span class="pg-face">${avatar(m)}</span>`);
    h2.insertAdjacentHTML('afterend', `<span class="pg-role">${parts.map(x => `<span>${esc(x)}</span>`).join(' · ')}</span>${stateTag}`);
    dialog.classList.add('v6-member', 'peek', 'person-dialog');
  };
  if(isDeveloper()){openDialog(m.name, facts, {footer}); dress(); return;}
  const all = [...(tasks || []), ...(personal_tasks || [])], late = all.filter(isLate).length;
  // Round six, second pass: one line of facts in the units the Members list uses (open and overdue design steps
  // first, then tasks), instead of a strip of tiles that repeated the counts of the sections below in another unit.
  const flow = typeof mb6Projects === 'function' ? mb6Projects().get(m.id) : null;
  const byProject = new Map([...(flow?.values() || [])].map(r => [r.p.id, r]));
  const steps = [...byProject.values()].reduce((n, r) => n + r.steps, 0), lateSteps = [...byProject.values()].reduce((n, r) => n + r.late, 0);
  // Round six (message 8): labels and values, as the Members list's columns; an overdue count is a red pill.
  const fact = (n, label, red = false) => `<span class="v6-kv"><span class="v6-k">${label}</span>${red ? `<b class="v6-pill is-red">${n}</b>` : `<b>${n}</b>`}</span>`;
  // The counts of tasks, projects and drawings stand on their own sections below, so the line does not repeat them.
  // No bare zero: a person with no open design steps (a lead, a manager) gets no line here.
  const lede = [steps ? fact(steps, '未完成节点') : '', lateSteps ? fact(lateSteps, '逾期节点', true) : '', late ? fact(late, '逾期任务', true) : ''].filter(Boolean).join('');
  const figures = lede ? `<p class="v6-pg-lede">${lede}</p>` : '';
  // The projects of the person's open design steps join the server's list (projects of open tasks and drawings in
  // hand), so the window lists the same projects the Members row counts.
  const listed = new Set((projects || []).map(p => p.id));
  projects = [...(projects || []), ...[...byProject.values()].filter(r => !listed.has(r.p.id)).map(r => ({...r.p, open_tasks:0, open_drawings:0}))];
  const pj = (projects || []).map(p => {
    const open = Number(p.open_tasks) || 0, dw = Number(p.open_drawings) || 0, at = byProject.get(p.id);
    const say = [at?.steps ? `<span>${at.steps} 个未完成节点</span>` : '', at?.late ? `<span class="is-late">${v6LateText(at.late)}</span>` : '', open ? `<span>${open} 个任务</span>` : '', dw ? `<span>${dw} 张图纸</span>` : ''].filter(Boolean).join('<i aria-hidden="true"> · </i>') || '<span>没有未完成的</span>';
    return `<li><a class="pg-proj" href="${boardLink('detail', p.id)}" data-v6-go title="${esc(p.name)}"><span class="cv pj-cv sm ${deskCover(p)}" aria-hidden="true"></span><span class="pl-name"><strong>${esc(p.name)}</strong><span class="v6-pg-sub"><span class="mono">${esc(p.code || '')}</span><i aria-hidden="true"> · </i>${say}</span></span></a></li>`;
  }).join('');
  const projectsBox = `<section class="pk-block"><h3><span>负责项目</span><b>${projects?.length || 0}</b></h3>${pj ? `<ul class="pk-list">${pj}</ul>` : '<p class="pk-none">还没有负责的项目</p>'}</section>`;
  const drawingsBox = `<section class="pk-block"><h3><span>相关图纸</span><b>${drawings?.length || 0}</b></h3>${drawings?.length ? `<div class="v6-pg-dw">${drawingTable(drawings, true)}</div>` : '<p class="pk-none">没有相关图纸</p>'}</section>`;
  openDialog(m.name, `${figures}${facts}<div class="pk pg-body"><div data-member-work="${esc(m.id)}">${memberWork(tasks, personal_tasks, m)}</div><div class="pk-col">${projectsBox}${drawingsBox}</div></div>`, {wide:true, footer});
  dress();
};

/* Toolbox: each tool says in a few words what it is for; a tool that is not switched on says so on its card
   instead of leading to an empty page. The icons are quiet (V2 tinted one green, the colour of done). */
{
  const notes = {general:'按图号、名称或规格查通用图', contracts:'按项目填写，可打印或导出 PDF', bom:'这一版还没有 BOM 模块'};
  toolboxPage = function(){
    const links = [];
    for(const [route, tool] of toolboxTools){
      if(tool.allowed && !tool.allowed()) continue;
      // Round five: Standard drawings has its own sidebar entry, so it is not listed a second time here.
      if(route === 'general' && canSearchGeneral()) continue;
      // Round six, second pass: BOM has no module in this version, so it is not listed (a card that leads nowhere).
      if(route === 'bom') continue;
      const off = false;
      // A tool this version does not have is not a link: no chevron, and its line says so. No one can switch BOM on
      // here (V2 has no switch), so the card no longer sends the super administrator to look for one.
      const inner = `<span class="tool-symbol">${icon(tool.icon)}</span><span class="v6-tool-text"><strong>${esc(tool.label)}</strong><small>${esc(notes[route] || '')}</small></span>`;
      links.push(off ? `<div class="toolbox-link v6-tool is-off" aria-disabled="true">${inner}</div>` : `<a class="toolbox-link v6-tool" href="#${esc(route)}">${inner}${icon('chevron')}</a>`);
    }
    return `${pageHead('工具箱')}<nav class="toolbox-list" aria-label="可用工具">${links.join('')}</nav>`;
  };
  bomPage = function(){
    return `${pageHead('BOM')}<section class="panel v6-off">${empty('这一版还没有 BOM 模块', '各项目的物料清单在项目文件的 BOM 步骤里查看和下载。')}</section>`;
  };
  toolboxTools.get('bom').render = bomPage;
  // Agreements: the project is named once, in the project switch; V2 also ran it into the line under the title.
  const agBefore = agreementsHome;
  agreementsHome = function(){
    return agBefore().replace(/(<header class="page-head"><div><h1>[^<]*<\/h1>)<p>[\s\S]*?<\/p>/, '$1');
  };
  const agPage = agreementsPage;
  agreementsPage = function(){return agPage();};
  toolboxTools.get('contracts').render = agreementsPage;
}

/* Standard drawings (drawn by v60-tasks.js, which loads after this file, so the change waits for the page to load).
   When the service cannot be reached: the panel is as tall as its message, not a 600 px empty frame; the address
   and the server's reply fold into "技术细节" and the second step (an administrator's job) shows only to an
   administrator; "在新窗口打开" and Reload, which would only show the same failure, wait until the service answers. */
document.addEventListener('DOMContentLoaded', () => {
  if(typeof tk6GeneralPage !== 'function') return;
  const before = generalPage;
  generalPage = function(){
    const html = before();
    const box = document.createElement('template');
    box.innerHTML = html;
    // Round five: no subtitle that describes the page; the sidebar entry and the heading say what it is.
    box.content.querySelector('.gl6 .page-head p')?.remove();
    const why = box.content.querySelector('.gl6-why');
    if(why){
      const fold = document.createElement('details');
      fold.className = 'v6-why';
      fold.innerHTML = `<summary>${icon('chevron')}<span>技术细节</span></summary>`;
      why.replaceWith(fold);
      fold.append(why);
      // The name of the host setting is for administrators, and only under the technical details.
      if(isAdmin()) why.insertAdjacentHTML('afterend', '<p class="gl6-why"><span>服务地址设置</span><code>GENERAL_DRAWINGS_URL</code></p>');
      // Retry first, the technical reply last.
      fold.parentElement.append(fold);
    }
    const steps = box.content.querySelector('.gl6-steps');
    if(steps){
      if(isAdmin()) steps.children[1]?.replaceChildren('服务换了电脑或地址时，在主机上改服务地址设置并重启后台。');
      else{
        // One thing left to do: a sentence, not a numbered list of one.
        const line = document.createElement('p');
        line.className = 'gl6-one';
        line.textContent = '连上办公网络后，点「重试」。';
        steps.replaceWith(line);
      }
    }
    return box.innerHTML;
  };
  toolboxTools.get('general').render = generalPage;
});

/* WBS allocation, phase heads and date cells (round five).
   - A phase head reads: the phase name, its dates for the ticked rows (only once rows are ticked; V2 wrote "选取 WBS"
     on a disabled button and again as the designer, which was cut at 1280 px), and a labelled "只派此阶段" box (V2's
     unlabelled check that limits an assignment to that phase). The designer is no longer repeated in the head: the
     Designer column names it for every row.
   - The first head cell carries the key of the date cells (start above, finish below) and says who sets dates.
   - An empty date cell is quiet: no calendar icon in every cell; the icon appears on hover for the person who can
     set the date. A row with no date at all says "未排期" once, in its Designer cell. */
/* Round five, second pass. A phase head has two fixed lines, so ticking a row never changes its height:
   line 1 the phase name and "只派此阶段"; line 2 the phase's dates as plain text (the ticked rows, or every row when
   none is ticked), with the year, so the date cells below can drop it. Only the super administrator, who sets dates,
   also gets V2's date button; it is reserved in place and shown once rows are ticked. */
function v6WbRange(p, phase, rows, full = false){
  const nodes = [`${phase}_total`, ...wb6PhaseNodes(phase), 'brief'];
  let start = '', due = '';
  for(const r of rows){
    if(r.sharedOnly) continue;
    const plan = p.wbs?.plans?.[r.plan_id] || {};
    const total = plan[`${phase}_total`];
    const list = total && (total.start_at || total.due_at) ? [total] : nodes.map(k => plan[k]).filter(Boolean);
    for(const d of list){
      if(d.start_at && (!start || d.start_at < start)) start = d.start_at;
      if(d.due_at && (!due || d.due_at > due)) due = d.due_at;
    }
  }
  if(!start && !due) return '未排期';
  // Round five, final pass: the year only when it is not this year (one date rule, S8), so the range fits the part
  // of the Design production head that shows at 1280 px; the full dates are in the tooltip.
  const year = todayDate().slice(0, 5), day = d => !d ? '未定' : full || !d.startsWith(year) ? d : d.slice(5);
  return `${day(start)} 至 ${day(due)}`;
}
function v6WbHeads(scope){
  const pageBox = scope.querySelector?.('[data-wb-project]') || scope.closest?.('[data-wb-project]') || document.querySelector('[data-wb-project]');
  const p = pageBox ? project(Number(pageBox.dataset.wbProject)) : null;
  const matrix = scope.querySelector?.('.wb-matrix') || (scope.matches?.('.wb-matrix') ? scope : null);
  const visible = matrix ? [...matrix.querySelectorAll('[data-wb-id]')].map(cb => Number(cb.dataset.wbId)) : [];
  const ticked = p ? wbsMatrixTargets(p, [...wbsUI.ids].filter(id => visible.includes(id)), wbsUI.trade) : [];
  const all = p ? wbsMatrixTargets(p, visible, wbsUI.trade) : [];
  for(const head of scope.querySelectorAll('.wb-phase-head')){
    const phase = head.querySelector('[data-wb-phase-owner]')?.dataset.wbPhaseOwner || head.querySelector('[data-wb-dispatch-phase]')?.dataset.wbDispatchPhase || (head.querySelector('.wb-phase-title')?.id || '').replace('wb-head-', '');
    const date = head.querySelector('[data-wbs=phase-date]');
    const owner = head.querySelector('[data-wb-phase-owner]');
    if(owner) owner.hidden = true;
    const check = head.querySelector('.wb-phase-check');
    if(check && !check.querySelector('.wb6-only')) check.insertAdjacentHTML('beforeend', '<span class="wb6-only">只派此阶段</span>');
    const title = head.querySelector('.wb-phase-title');
    if(title) title.textContent = title.textContent.replace(/主时间$/, '');
    if(!p || !phase) continue;
    let line = head.querySelector('.wb6-range');
    if(!line){
      head.querySelector('.wb-phase-bar')?.insertAdjacentHTML('beforeend', '<span class="wb6-range"><span class="wb6-range-t"></span></span>');
      line = head.querySelector('.wb6-range');
    }
    const text = (ticked.length ? '所选 ' : '') + v6WbRange(p, phase, ticked.length ? ticked : all);
    const t = line.querySelector('.wb6-range-t');
    if(t.textContent !== text) t.textContent = text;
    t.title = v6WbRange(p, phase, ticked.length ? ticked : all, true);
    if(date){
      const setter = isOwner() && p.status !== 'closed';
      if(!setter){date.remove(); line.title = '由超级管理员排期';}
      else{
        if(date.parentElement !== line) line.append(date);
        date.hidden = false;
        date.classList.toggle('wb6-date-off', !ticked.length);
        date.setAttribute('aria-label', phase === 'preparation' ? '设置设计准备日期' : '设置设计生产日期');
        const label = date.querySelector('[data-wb-date-label]');
        if(label && label.textContent !== '排期') label.textContent = '排期';
        date.title = ticked.length ? '设置所选 WBS 这个阶段的日期' : '先勾选 WBS';
      }
    }
  }
  if(matrix && p) v6WbLocks(matrix, p);
}
/* A row whose phase holds linked files keeps its designer (the server refuses a change), so it cannot be ticked
   for an assignment that covers that phase; the box says why. With "只派此阶段" on the other phase it can. */
function v6WbLocks(matrix, p){
  const phase = wbsDispatchPhase(), phases = phase === 'both' ? wbsPhases.map(([k]) => k) : [phase];
  for(const tr of matrix.querySelectorAll('tbody tr')){
    const box = tr.querySelector('[data-wb-id]');
    if(!box || box.hasAttribute('data-wb-shared')) continue;
    if(!('v6Base' in box.dataset)) box.dataset.v6Base = box.disabled ? '1' : '';
    if(box.dataset.v6Base) continue;
    const held = (tr.dataset.wb6Lock || '').split(' ').filter(Boolean).filter(x => phases.includes(x));
    // An administrator also ticks rows for the plan and file tools (share plan, merge, link files), so for them the
    // row stays tickable and the Assign window names the held rows; a lead's only use of a tick is Assign.
    const off = held.length > 0 && !isAdmin();
    box.disabled = off;
    tr.classList.toggle('wb6-held', off);
    const label = box.closest('label');
    if(off){
      if(box.checked){box.checked = false; wbsUI.ids.delete(Number(box.dataset.wbId));}
      if(label) label.title = '已关联文件，不能换设计人';
    }else if(label?.title === '已关联文件，不能换设计人') label.removeAttribute('title');
  }
  const head = matrix.querySelector('[data-wb-all]'), open = [...matrix.querySelectorAll('[data-wb-id]:not(:disabled)')];
  if(head && !head.disabled) head.checked = open.length > 0 && open.every(x => x.checked);
  const say = document.querySelector('#wb-selection');
  if(say) say.textContent = wbsSelectionText();
  v6WbTools(matrix);
}
/* Round five, final pass: the toolbar acts on the ticked rows (V2's wbsMatrixScope: the ticked rows, or the only row
   shown), so with none its buttons are off and say why. V2's one exception stays: the administrator may assign the
   whole electrical side with nothing ticked. */
function v6WbTools(matrix){
  const bar = document.querySelector('.wb-actions');
  if(!bar) return;
  const visible = [...matrix.querySelectorAll('[data-wb-id]')].map(cb => Number(cb.dataset.wbId));
  const some = wbsMatrixScope(visible).length > 0;
  const whole = isAdmin() && wbsDispatchPhase() === 'both' && wbsUI.trade === wbsTrades[1];
  for(const b of bar.querySelectorAll('button[data-wbs]')){
    const off = !some && !(b.dataset.wbs === 'assign' && whole);
    b.disabled = off;
    if(off) b.title = '先勾选 WBS';
    else if(b.title === '先勾选 WBS') b.removeAttribute('title');
  }
}
document.addEventListener('change', event => {
  if(!event.target.matches?.('.wb-matrix [data-wb-dispatch-phase]')) return;
  setTimeout(() => {const m = event.target.closest('.wb-matrix'); if(m) v6WbHeads(m);});
});
{
  const before = wbsUpdateMatrixHeader;
  wbsUpdateMatrixHeader = function(matrix){
    const out = before(matrix);
    v6WbHeads(matrix);
    v6WbSticky();
    return out;
  };
  const page = wbsMatrix;
  wbsMatrix = function(p){
    // The page opens on the person's own trade (a mechanical lead lands on 机械设计), the first time a project is opened.
    if(p && wbsUI.matrix !== p.id && wbsTrades.includes(state.user?.discipline)) wbsUI.trade = state.user.discipline;
    const html = page(p);
    if(!html.includes('wb-phase-head')){
      // No WBS item yet: say who adds them and how, and give the administrator the two ways in.
      if(!p || wbsUI.onlyNew || !html.includes('暂无项目 WBS')) return html;
      const how = isAdmin() && p.status !== 'closed' ? empty('这个项目还没有 WBS', '导入计划表会按表里的编号建好 WBS；也可以逐项添加。', `${wbsButton('导入计划表', 'import', '', 'upload', true)}${wbsButton('添加 WBS', 'add', p.id, 'plus')}`)
        : empty('这个项目还没有 WBS', '管理员导入计划表或添加 WBS 后，会列在这里。');
      // Round five, third pass: a project with no WBS item at all has nothing to count or switch between, so the
      // trade switch and the line of zeros are left out; the empty state says what comes next.
      const none = !(p.wbs?.rows || []).length;
      const out = html.replace(/<div class="empty[\s\S]*$/, () => how + '</div>');
      return none ? out.replace(/<div class="wb-tools">[\s\S]*?<\/div><span>[\s\S]*?<\/span><\/div>/, '') : out;
    }
    const box = document.createElement('template');
    box.innerHTML = html;
    v6WbHeads(box.content);
    const owner = isOwner() && p.status !== 'closed';
    // Round five, third pass: the key of the date cells is one line above the grid (it made the first head cell
    // three lines tall), at the end of the selection row, or on its own line for people who cannot assign.
    const more = `<button type="button" class="button compact wb6-more" data-wb6-more hidden title="查看右边的列">右侧还有列${icon('chevron')}</button>`;
    const legend = `<span class="v6-legend"><span><i class="v6-dot is-late"></i>已逾期</span><span><i class="v6-dot is-soon"></i>7 天内到期</span><span><i class="v6-dot is-run"></i>进行中</span><span><i class="v6-dot is-done"></i>已完成</span></span>`;
    const keyLine = `<small class="wb6-key"><span>日期格：上为开始，下为完成</span> · <span>${owner ? '点格子排期' : '由超级管理员排期'}</span>${legend}</small>${more}`;
    const actions = box.content.querySelector('.wb-actions');
    if(actions) actions.insertAdjacentHTML('beforeend', keyLine);
    else box.content.querySelector('.wb-scroll')?.insertAdjacentHTML('beforebegin', `<div class="wb6-keyrow">${keyLine}</div>`);
    // The grid sits in a frame that shows, at its right edge, that more columns follow (v6WbCue).
    const scroller = box.content.querySelector('.wb-scroll');
    if(scroller){
      const frame = document.createElement('div');
      frame.className = 'wb6-frame';
      scroller.replaceWith(frame);
      frame.append(scroller);
    }
    // Date cells: month and day only, in every cell (the years are in the phase head; mixing 12-14 with 2027-01-05
    // in one row read as two formats); the full dates in the tooltip.
    const short = d => /^\d{4}-\d\d-\d\d$/.test(d) ? d.slice(5) : d;
    // Round six, second pass: each date cell says where its step stands, in the colours of the rest of the product:
    // done quiet (a check and the finish date), overdue red, due within 7 days amber, under way blue, not started plain.
    const today = todayDate(), nodes = typeof v6Nodes === 'function' ? v6Nodes(p) : [];
    const rowsById = new Map((p.wbs?.rows || []).map(r => [String(r.id), r]));
    const stateOf = (value, startDay, finishDay) => {
      const [rid, key] = String(value || '').split(':'), row = rowsById.get(rid);
      if(!row || !key) return '';
      const phase = wb6PhaseNodes('preparation').includes(key) || key === 'brief' ? 'preparation' : 'production';
      const owner = wbsPhaseAssignment(row, phase).owner_id;
      const node = nodes.find(n => n.code === row.code && n.key === key && (!owner || n.owner === owner)) || nodes.find(n => n.code === row.code && n.key === key);
      const due = node?.due || finishDay;
      if(node?.complete) return 'done';
      if(!due) return '';
      const days = Math.round((Date.parse(due) - Date.parse(today)) / 864e5);
      if(days < 0) return 'late';
      if(days <= 7) return 'soon';
      return startDay && startDay <= today ? 'run' : 'todo';
    };
    for(const button of box.content.querySelectorAll('tbody [data-wbs=date]')){
      const start = button.querySelector('small'), finish = button.querySelector('strong');
      if(finish){
        const st = stateOf(button.dataset.value, start?.textContent.trim(), finish.textContent.trim());
        if(st) button.classList.add('wb6-st', `is-${st}`);
        button.title = `开始 ${start?.textContent || '未定'} · 完成 ${finish.textContent}${st ? ` · ${{done:'已完成', late:'已逾期', soon:'7 天内到期', run:'进行中', todo:'未开始'}[st]}` : ''}`;
        if(start) start.textContent = short(start.textContent);
        finish.textContent = short(finish.textContent);
        if(st === 'done') finish.insertAdjacentHTML('afterbegin', icon('check'));
        continue;
      }
      button.classList.add('wb6-nodate');
      button.title = owner ? '排期' : '未排期';
    }
    // Round five, final pass: every step head on one line: the short step name (v6Short, the Overview's), the full
    // name in the tooltip. V2's full names wrapped to one, two or three lines.
    const fullNames = {...wbsNames(), longlead:'长周期请购', purchase:'预请购', bom:'BOM', output:'项目输出'};
    const byLabel = new Map(assignmentProgressCategories.flatMap(([key, label]) => [[label, key], [fullNames[key], key]]));
    for(const th of box.content.querySelectorAll('thead tr+tr th')){
      const label = th.textContent.trim(), key = byLabel.get(label);
      if(!key || th.children.length) continue;
      th.title = label;
      th.textContent = v6Short(key);
      th.classList.add('wb6-step-h');
    }
    // A product name takes at most two lines; the whole name is in the tooltip.
    for(const name of box.content.querySelectorAll('tbody th .wb-product, tbody th>small')){
      const text = name.textContent.trim();
      if(text) name.title = text;
    }
    // One count line: the WBS items, and how many still wait for a designer (left out when none do).
    const rowsAll = p.wbs?.rows || [], tradeRows = rowsAll.filter(r => r.trade === wbsUI.trade);
    const items = new Set(rowsAll.map(r => r.item_id)), tradeItems = new Set(tradeRows.map(r => r.item_id));
    const waiting = tradeRows.filter(r => wbsPhases.some(([phase]) => !wbsPhaseAssignment(r, phase).owner_id)).length + [...items].filter(id => !tradeItems.has(id)).length;
    const countLine = box.content.querySelector('.wb-tools>span');
    if(countLine) countLine.innerHTML = `<span>共 ${items.size} 项 WBS</span>${waiting ? ` · <span>待分配设计人 ${waiting} 项</span>` : ''}`;
    for(const tr of box.content.querySelectorAll('tbody tr')){
      const cells = tr.querySelectorAll('[data-wbs=date]');
      if(cells.length && [...cells].every(c => c.classList.contains('wb6-nodate'))) tr.querySelector('.wb6-who')?.insertAdjacentHTML('beforeend', '<span class="wb6-line wb6-none">未排期</span>');
    }
    return box.innerHTML;
  };
}
// The second head row sits under the first however tall the first is (its labels may wrap in English).
function v6WbSticky(){
  for(const table of document.querySelectorAll('.wb-matrix')){
    const first = table.querySelector('thead tr');
    if(first) table.style.setProperty('--wb-phase-header', `${Math.round(first.getBoundingClientRect().height)}px`);
  }
  v6WbCue();
}
/* More columns to the right (Design production at 1280 px): the frame's right edge carries a soft edge and a round
   button that scrolls one view to the right; both go once the last column is in view. */
function v6WbCue(){
  for(const frame of document.querySelectorAll('.wb6-frame')){
    // Round five, final pass: the button sits outside the grid, at the end of the row above it, so it covers no head.
    const scroller = frame.querySelector('.wb-scroll'), more = frame.closest('.wb-page, main, body')?.querySelector('[data-wb6-more]');
    if(!scroller || !more) continue;
    const sync = () => {
      const left = scroller.scrollWidth - scroller.clientWidth - scroller.scrollLeft > 4;
      frame.classList.toggle('is-more', left);
      more.hidden = !left;
    };
    if(!frame.dataset.cue){
      frame.dataset.cue = '1';
      scroller.addEventListener('scroll', sync, {passive:true});
      more.addEventListener('click', () => scroller.scrollBy({left:Math.round(scroller.clientWidth * .7), behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'}));
    }
    sync();
  }
}
window.addEventListener('resize', () => {if(document.querySelector('.wb6-frame')) v6WbCue();});
{
  const before = render;
  render = function(){
    before();
    const m = document.querySelector('.wb-matrix');
    if(m){v6WbTools(m); requestAnimationFrame(v6WbSticky);}
  };
}
/* Ticking one row of a merged workflow ticks the whole workflow: V2 refused the assignment afterwards ("请选中合并
   流程内的全部 WBS"). The rows of a merged workflow are marked in the last column, so the person sees why. */
document.addEventListener('change', event => {
  const input = event.target;
  if(!input.matches?.('.wb-matrix [data-wb-id]')) return;
  const tr = input.closest('tr'), flow = tr?.dataset.wb6Flow;
  if(!flow) return;
  const matrix = input.closest('.wb-matrix');
  const mates = [...matrix.querySelectorAll(`tbody tr[data-wb6-flow="${flow}"] [data-wb-id]:not(:disabled)`)].filter(x => x !== input);
  if(!mates.length) return;
  for(const box of mates){box.checked = input.checked; if(input.checked) wbsUI.ids.add(Number(box.dataset.wbId)); else wbsUI.ids.delete(Number(box.dataset.wbId));}
  const all = [...matrix.querySelectorAll('[data-wb-id]:not(:disabled)')];
  const head = matrix.querySelector('[data-wb-all]');
  if(head) head.checked = all.every(x => x.checked);
  const say = document.querySelector('#wb-selection');
  if(say) say.textContent = wbsSelectionText();
  wbsUpdateMatrixHeader(matrix);
  if(input.checked) showToast(`已一并选中同一合并流程的 ${mates.length} 项`);
});

/* Assign designer (V2's wbsEdit 'assign'). V2's window held a raw list box with a grey highlight, the phase as a bare
   line ("设计准备与设计生产") and "跨组派工抄送 / 沿用主机规则" with no explanation. Round five: version 59's people
   picker (search, team groups, avatar rows, one checked row), the phase as a labelled line, the copy rule in words,
   and, before anything is sent, the rows whose phase is locked by delivered files. The form, its fields and V2's
   submit are unchanged: the list writes the chosen person into V2's own field. */
function v6AssignShape(p, ids){
  const form = dialog.querySelector('.wb-form');
  const select = form?.querySelector('select[name=owner]');
  if(!select || form.querySelector('.v6-pick')) return;
  dialog.classList.add('v6-assign');
  const phase = wbsDispatchPhase();
  const scopeLine = form.querySelector('.wb-dispatch-scope');
  if(scopeLine) scopeLine.innerHTML = `<span class="v6-k">派工阶段</span> <span>${esc(wbsDispatchLabel(phase))}</span>`;
  // Locked rows in the chosen phases: their designer stays as it is.
  const phases = phase === 'both' ? wbsPhases.map(([k]) => k) : [phase];
  const rows = wbsMatrixTargets(p, ids, wbsUI.trade).filter(r => !r.sharedOnly);
  const locked = rows.flatMap(r => wb6Locks(p, r).filter(x => phases.includes(x)).map(x => ({r, phase:x, owner:wbsPhaseAssignment(r, x).owner_id})));
  const keep = new Set(locked.map(x => x.owner));
  if(locked.length){
    const names = [...keep].map(id => esc(memberName(id))).join(v6Sep());
    form.querySelector('.wb-dispatch-scope')?.insertAdjacentHTML('afterend', `<div class="v6-lock-note" title="要换人，先在项目文件里解除关联">${icon('lock')}<p><span class="v6-k">已关联文件</span> ${esc(wb6Codes([...new Set(locked.map(x => x.r))]))}<i aria-hidden="true"> · </i><span class="v6-k">设计人</span> ${names}</p></div>`);
  }
  // The list box becomes a list of people; V2's select stays as the form field (hidden) and its search keeps working.
  const people = state.members.filter(m => m.active && m.discipline === (rows[0]?.trade || wbsUI.trade));
  const picker = form.querySelector('.wb-assignee-picker');
  select.hidden = true; select.required = false;
  picker.querySelector('label[for=wb-assignee-list]')?.remove();
  const search = picker.querySelector('[data-wb-assignee-search]');
  search?.closest('label')?.classList.add('search', 'v6-pick-find');
  if(search){search.placeholder = '按姓名查找'; search.closest('label').insertAdjacentHTML('afterbegin', icon('search')); search.closest('label').childNodes.forEach(n => {if(n.nodeType === 3) n.remove();}); search.setAttribute('aria-label', '查找设计人');}
  const suggested = new Set(rows.map(r => r.suggested).filter(Boolean));
  const current = new Set(rows.flatMap(r => phases.map(x => wbsPhaseAssignment(r, x).owner_id)).filter(Boolean));
  const list = document.createElement('div');
  list.className = 'v6-pick'; list.setAttribute('role', 'radiogroup'); list.setAttribute('aria-label', '设计人');
  select.after(list);
  const status = picker.querySelector('[data-wb-assignee-status]');
  const warn = document.createElement('p');
  warn.className = 'v6-pick-warn'; warn.hidden = true; warn.setAttribute('role', 'alert');
  list.after(warn);
  const submit = form.querySelector('[type=submit]');
  const paint = () => {
    const query = (search?.value || '').normalize('NFKC').trim();
    // Round five, third pass: designers by team, the least loaded first; team leads and administrators in their own
    // group at the end (they can hold a WBS item, but are rarely the person sought). Each row says how much the
    // person already holds, in the unit Home and the Members page use (v6Person: open and overdue steps).
    const groups = new Map(), leads = [];
    const load = m => {const who = v6Person(m.id); return {open:who.open, late:who.late.length};};
    const found = people.filter(m => matches(query, m.name.normalize('NFKC'))).map(m => ({m, ...load(m)}))
      .sort((a, b) => a.late - b.late || a.open - b.open || a.m.name.localeCompare(b.m.name, 'zh-CN'));
    for(const x of found){
      if(x.m.role !== 'member'){leads.push(x); continue;}
      const team = x.m.team?.trim() || '未分组';
      if(!groups.has(team)) groups.set(team, []);
      groups.get(team).push(x);
    }
    if(leads.length) groups.set('组长与管理员', leads);
    const say = x => x.open ? `<span class="v6-pick-load"><span>${x.open} 个未完成节点</span>${x.late ? `<b class="v6-pill is-red">${v6LateText(x.late)}</b>` : ''}</span>` : '';
    list.innerHTML = [...groups].map(([team, members]) => `<div class="v6-pick-group"><span class="v6-pick-team">${esc(team)}</span>${members.map(x => {
      const m = x.m, on = String(select.value) === String(m.id);
      const notes = [current.has(m.id) ? '现在负责' : '', suggested.has(m.name) ? '计划表建议' : ''].filter(Boolean);
      return `<button type="button" class="v6-pick-row" role="radio" aria-checked="${on}" data-v6-pick="${m.id}">${avatar(m)}<span class="v6-pick-name">${esc(m.name)}</span>${notes.map(n => `<small>${n}</small>`).join('')}${say(x)}<span class="v6-pick-tick" aria-hidden="true">${icon('check')}</span></button>`;
    }).join('')}</div>`).join('') || `<p class="v6-quiet">${people.length ? '没有匹配的设计人' : '这个专业还没有在职的设计人'}</p>`;
    check();
  };
  const check = () => {
    const chosen = Number(select.value) || 0;
    const clash = chosen && locked.length && [...keep].some(id => id !== chosen);
    warn.hidden = !clash;
    warn.textContent = clash ? '所选的人和已关联文件的设计人不同，这些 WBS 不能换人。' : '';
    if(submit) submit.disabled = !chosen || Boolean(clash);
  };
  list.addEventListener('click', event => {
    const row = event.target.closest('[data-v6-pick]');
    if(!row) return;
    if(![...select.options].some(o => o.value === row.dataset.v6Pick)) select.add(new Option('', row.dataset.v6Pick));
    select.value = row.dataset.v6Pick;
    list.querySelectorAll('[data-v6-pick]').forEach(b => b.setAttribute('aria-checked', String(b === row)));
    check();
  });
  list.addEventListener('keydown', event => {
    if(!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    const rowsNow = [...list.querySelectorAll('[data-v6-pick]')], at = rowsNow.indexOf(document.activeElement);
    if(at < 0) return;
    event.preventDefault();
    rowsNow[Math.max(0, Math.min(rowsNow.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))].focus();
  });
  search?.addEventListener('input', () => setTimeout(paint));
  if(status) status.hidden = true;
  // A choice is required; V2's list box did this with "required", the list says it in the form's own error line.
  form.addEventListener('submit', event => {
    if(Number(select.value)) return;
    event.preventDefault(); event.stopImmediatePropagation();
    const line = form.querySelector('.wb-error');
    if(line) line.textContent = '请选择设计人。';
  }, true);
  // Remembered for the notice after V2 has saved ("已保存" becomes who was assigned to what).
  form.addEventListener('submit', () => {
    if(Number(select.value)) v6AssignDone = {pid:p.id, owner:Number(select.value), ids:rows.map(r => r.id), codes:wb6Codes(rows), at:Date.now()};
  }, true);
  // The copy rule in words.
  const cc = form.querySelector('select[name=cc_id]');
  if(cc){
    const label = cc.closest('label');
    label.classList.add('v6-cc');
    label.firstChild.textContent = '跨组时抄送';
    if(cc.options[0]) cc.options[0].textContent = '默认管理员';
    label.insertAdjacentHTML('beforeend', '<small>派给其他组的人时，由对方组长批准，并抄送这位管理员。</small>');
  }
  paint();
  if(String(select.value)) list.querySelector(`[data-v6-pick="${select.value}"]`)?.setAttribute('aria-checked', 'true');
  check();
}
/* After an assignment the notice names the person and the WBS items, or says that the other team's lead must approve
   first; the ticked rows are cleared, since the job they were ticked for is done. */
let v6AssignDone = null;
{
  const before = showToast;
  showToast = function(text, ...rest){
    const done = v6AssignDone;
    if(done && text === '已保存' && Date.now() - done.at < 30e3){
      v6AssignDone = null;
      const p = project(done.pid);
      const rows = (p?.wbs?.rows || []).filter(r => done.ids.includes(r.id));
      const asked = rows.some(r => wbsPhases.some(([phase]) => {const a = wbsPhaseAssignment(r, phase); return a.request_status === 'pending' && Number(a.requested_owner) === done.owner;}));
      const name = memberName(done.owner);
      text = asked ? `已请对方组长批准：${name} 负责 ${done.codes}` : `${name} 已分配到 ${done.codes}`;
      wbsUI.ids.clear(); wbsUI.phases.clear();
      setTimeout(() => {if(navPage() === 'projects' && document.querySelector('.wb-matrix')) render();});
    }
    return before(text, ...rest);
  };
}
{
  const before = wbsEdit;
  wbsEdit = function(p, act, ids, node, trade){
    const out = before(p, act, ids, node, trade);
    if(act === 'assign') v6AssignShape(p, ids);
    return out;
  };
}

/* A link in a window that leads to a page (a project from search or a member's window): the window closes first,
   then the page opens, so Back returns to where the window was opened. */
dialog.addEventListener('click', event => {
  const link = event.target.closest?.('a[data-v6-go]');
  if(!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  const href = link.getAttribute('href');
  closeDialog();
  setTimeout(() => {location.hash = href;}, 80);
});

/* ---------- 13. Round five, phase 3: shell windows ---------- */
// The shell's own window classes (search, member, account, settings, signing, assign) are cleared when the shared
// dialog opens for something else, so one window's layout never leaks into the next.
{
  const before = openDialog;
  openDialog = function(...args){
    // Round six: the person window borrows version 59's classes (peek, person-dialog); they are cleared only when that
    // window was the one open, since another module may open a window with "peek" on purpose.
    if(dialog.classList.contains('v6-member')) dialog.classList.remove('peek', 'person-dialog');
    dialog.classList.remove('v6-search', 'v6-member', 'v6-account', 'v60-settings', 'v6-sign', 'v6-assign');
    const out = before(...args);
    v6OneBack(); setTimeout(v6OneBack);
    return out;
  };
}
/* Round five, third pass: a window opened from Settings has one way back, the "设置" link in its head (version 59's
   crumb). V2's footer "返回设置" button goes, and a footer left with only "关闭" goes too (the cross closes). */
function v6OneBack(){
  if(!dialog.open || !dialog.querySelector('.dialog-head .dialog-crumb')) return;
  const foot = dialog.querySelector('.dialog-actions');
  if(!foot) return;
  foot.querySelectorAll('[data-action="settings"]').forEach(b => b.remove());
  if(![...foot.children].some(b => b.dataset.action !== 'close')) foot.remove();
}

/* Drawing signature window (V2's openSigning, signing.js). The window keeps every control and the whole signing
   flow; it is laid out as version 59's form: one line saying what is signed, one toolbar row (page, previous, next,
   zoom, apply to all, and the count of positioned pages at its end), one short hint, the sheets, then the note. */
/* Signing needs the PDF component, which is installed only on the Windows host. When this page is served by the
   Mac it runs on (a loopback address on a Mac), signing cannot work here, and the window says so as it opens.
   The server does not report this; a flag from it would be the exact answer. */
function v6PdfMissingHere(){
  return /Macintosh|Mac OS X/.test(navigator.userAgent) && ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(location.hostname);
}
function v6SignShape(item, pack){
  const form = dialog.querySelector('form');
  const controls = form?.querySelector('.sign-controls');
  if(!controls || dialog.classList.contains('v6-sign')) return;
  dialog.classList.add('v6-sign');
  // Round five, third pass: the title names the act ("审核签名"), not the drawing's state ("待审核 · 电子签名").
  const heading = dialog.querySelector('#dialog-title');
  const act = {checking:'标准化签名', reviewing:'审核签名', approving:'批准签名'}[item?.status];
  if(heading && act && / · 电子签名$/.test(heading.dataset.zh || heading.textContent) ) heading.textContent = act;
  else if(heading && act && /electronic signature$/i.test(heading.textContent)) heading.textContent = act;
  const body = form.querySelector('.dialog-body');
  const ctx = body.querySelector(':scope>p:not(.form-error):not([data-progress]):not(.subline):not(.notice)');
  ctx?.classList.add('v6-sign-ctx');
  for(const label of controls.querySelectorAll('label')) label.classList.add('v6-sign-field');
  controls.querySelector('[data-prev]')?.classList.add('compact');
  controls.querySelector('[data-next]')?.classList.add('compact');
  controls.querySelector('[data-batch]')?.classList.add('compact');
  const select = controls.querySelector('[data-pages]');
  const one = (select?.options.length || 0) <= 1;
  // One page: nothing to choose or move between, so the page list, Previous, Next and "apply to all" stay out.
  if(one){
    select?.closest('label')?.setAttribute('hidden', '');
    for(const key of ['[data-prev]', '[data-next]', '[data-batch]']) controls.querySelector(key)?.setAttribute('hidden', '');
  }
  // The count in words; V2's own line stays (hidden) as the source.
  const progress = body.querySelector('[data-progress]');
  if(progress){
    progress.hidden = true;
    const count = document.createElement('span');
    count.className = 'v6-sign-count'; count.setAttribute('role', 'status');
    controls.append(count);
    const say = () => {
      const [placed = 0, total = 1, failed = 0] = (progress.textContent.match(/\d+/g) || []).map(Number);
      let text = total <= 1 ? (placed ? '签名已放好' : '还没放签名') : `已放 ${placed} / ${total} 页`;
      if(failed) text += ` · ${failed} 页预览载入失败`;
      if(count.dataset.say !== text){count.dataset.say = text; count.textContent = text;}
    };
    say();
    new MutationObserver(say).observe(progress, {childList:true, characterData:true, subtree:true});
  }
  const hint = body.querySelector(':scope>.subline');
  if(hint){hint.classList.add('v6-sign-hint'); hint.textContent = one ? '在图纸上拖出签名框，点一下可移动。' : '拖出签名框，点一下可移动；应用到全部页后可逐页修改。';}
  body.querySelector('.field textarea[name=note]')?.closest('.field')?.classList.add('v6-sign-note');
  if(!v6PdfMissingHere()) return;
  // Not here: say so first, keep the sheets to look at, offer the original file, and turn the signing parts off.
  dialog.classList.add('v6-sign-off');
  const sheets = pack ? (state.drawings || []).filter(d => String(d.set_id) === String(item?.id)) : [item].filter(Boolean);
  const files = sheets.filter(d => Number(d.version) > 0).slice(0, 3).map(d => `<a class="button compact" href="/api/drawings/${encodeURIComponent(d.id)}/versions/${encodeURIComponent(d.version)}/file" download>${icon('download')}<span>${sheets.length > 1 ? esc(d.code || d.title) : '下载原图'}</span></a>`).join('');
  (ctx || controls).insertAdjacentHTML(ctx ? 'afterend' : 'beforebegin', `<div class="v6-nopdf" role="status"><span class="v6-nopdf-i" aria-hidden="true">${icon('alert')}</span><div><strong>这台电脑不能签名</strong><p>签名要用 PDF 组件，只装在 Windows 主机上。可以先看图纸或下载原图，再到主机上签名。</p>${files ? `<div class="v6-nopdf-acts">${files}</div>` : ''}</div></div>`);
  controls.hidden = true;
  hint?.setAttribute('hidden', '');
  const scroll = body.querySelector('.sign-scroll');
  if(scroll){scroll.inert = true; scroll.classList.add('v6-sign-view');}
  const note = body.querySelector('textarea[name=note]');
  if(note) note.disabled = true;
  body.querySelector('.v6-sign-note')?.setAttribute('hidden', '');
  const submit = form.querySelector('[type=submit]');
  if(submit){submit.disabled = true; submit.hidden = true;}
  const cancel = form.querySelector('footer [data-action=close], .dialog-foot [data-action=close]') || [...form.querySelectorAll('footer button, .dialog-actions button')].find(b => b.type !== 'submit');
  if(cancel) cancel.textContent = '关闭';
}
{
  const before = openSigning;
  openSigning = function(...args){
    const out = before.apply(this, args);
    Promise.resolve(out).then(() => v6SignShape(args[0], args[1]), () => {});
    return out;
  };
}
/* A PDF action that this computer cannot do (signing, sealing, merging: the PDF library is only on the Windows host).
   V2 shows the server's Chinese sentence inside the English window, behind a technical prefix. The window shows a
   designed state instead: what cannot be done here, why, and where it can be done. */
new MutationObserver(() => {
  const error = dialog.querySelector('.form-error:not([hidden])');
  if(!error || !/PyMuPDF|PDF 处理库/.test(error.textContent || '')) return;
  error.hidden = true;
  const body = error.closest('.dialog-body');
  if(!body || body.querySelector('.v6-nopdf')) return;
  const signing = dialog.classList.contains('v6-sign');
  const title = signing ? '这台电脑不能签名' : '这台电脑不能处理 PDF';
  error.insertAdjacentHTML('afterend', `<div class="v6-nopdf" role="alert"><span class="v6-nopdf-i" aria-hidden="true">${icon('alert')}</span><div><strong>${title}</strong><p>签名、盖章和合并 PDF 要用 PDF 组件，只装在 Windows 主机上。请在主机上打开这张图纸再操作。</p></div></div>`);
  if(signing){const submit = dialog.querySelector('[type=submit]'); if(submit) submit.disabled = true;}
}).observe(dialog, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['hidden']});

/* ---------- 14. Round six, second pass: WBS allocation for someone who cannot open it ----------
   V2 sends a person who cannot assign WBS items (a member) from a WBS allocation address to the Projects list without
   a word. The page now says why and offers the project, where the person's own steps are. Wrapped after every
   module has loaded, so it stands outside the Projects page's own listPage. */
document.addEventListener('DOMContentLoaded', () => {
  const before = listPage;
  listPage = function(page){
    const {rest} = navRoute();
    if(page !== 'projects' || rest[0] !== 'matrix' || canRootTask()) return before(page);
    const p = fromId(state.projects, String(rest[1]));
    const back = p ? v6BackLink(p.name, boardLink('detail', p.id)) : v6BackLink('项目', '#projects');
    const go = p ? `<a class="button" href="${boardLink('detail', p.id)}">打开项目</a>` : '<a class="button" href="#projects">查看项目</a>';
    return `${back}<header class="page-head"><div><h1>WBS 分配</h1>${p ? `<p><span class="mono">${esc(p.code)}</span></p>` : ''}</div></header>
      <section class="v6-box v6-noaccess"><span class="v6-noaccess-ico">${icon('lock')}</span><strong>只有组长和管理员可以分配 WBS</strong>${go}</section>`;
  };
});
// Sign-in: the identity list loses its lower fade once it is scrolled to the end (or has nothing more below).
{
  const mark = list => list.classList.toggle('is-end', list.scrollTop + list.clientHeight >= list.scrollHeight - 2);
  document.addEventListener('scroll', event => {if(event.target.matches?.('.v6-ids')) mark(event.target);}, true);
  new MutationObserver(() => {const list = document.querySelector('.auth-card .v6-ids'); if(list && !list.dataset.v6End){list.dataset.v6End = '1'; mark(list);}}).observe(document.body || document.documentElement, {childList:true, subtree:true});
}

/* ---------- 15. Round six (message 9): version 59's display menu and fold toggles, shared by every module ----------
   Ported from version 59 (custom.js dpSwitch, homeCalMenu, menuFit and the drop-up listener; project.js closing a menu
   from outside or with Escape). The styles are version 59's own in refine.css (.dp, .dp-rows, .dp-row, .dp-sw, .seg,
   .menu.drop-up); v60.css adds only the fold button and the footer padding inside .dp-rows.

   A module describes its menu once and draws it where its toolbar is:
     const pageMenu = v6DisplayDefine({key:'mb6Display', sections:[{title:'还显示', rows:[
       {type:'switch', pref:'idle', label:'没有未完成工作的人', default:true},
       {type:'seg', pref:'sort', label:'排序', options:[['late','逾期优先'],['name','按姓名']], default:'late'}]}],
       onChange(pref, value, all){render();}});
     pageMenu.menu()    the <details class="menu v6-dm"> markup, open again after a redraw if it was open
     pageMenu.get()     every option with its default filled in, e.g. {idle:true, sort:'late'}
   The choices are saved per account under the key (uiPrefSet), only where they differ from the default. */
function dpSwitch(action, key, label, on){return `<button type="button" class="dp-sw" role="switch" aria-checked="${Boolean(on)}" data-action="${action}" data-id="${key}"><span>${label}</span><i aria-hidden="true"></i></button>`;}
const v6Dm = new Map();
function v6DmRows(spec){return spec.sections.flatMap(s => s.rows || []).filter(r => r.pref);}
function v6Display(key){
  const entry = v6Dm.get(key);
  if(!entry) return {};
  const saved = uiPref(key) || {}, out = {};
  for(const r of v6DmRows(entry.spec)) out[r.pref] = Object.hasOwn(saved, r.pref) ? saved[r.pref] : r.default ?? (r.type === 'switch' ? false : r.options?.[0]?.[0]);
  return out;
}
function v6DisplaySet(key, pref, value){
  const entry = v6Dm.get(key);
  if(!entry) return;
  const row = v6DmRows(entry.spec).find(r => r.pref === pref), next = {...(uiPref(key) || {})};
  const def = row ? row.default ?? (row.type === 'switch' ? false : row.options?.[0]?.[0]) : undefined;
  if(value === def || value == null) delete next[pref]; else next[pref] = value;
  uiPrefSet(key, Object.keys(next).length ? next : null);
}
function v6DisplayMenu(spec){
  if(!v6Dm.has(spec.key)) v6DisplayDefine(spec);
  const entry = v6Dm.get(spec.key);
  entry.spec = spec;
  const now = v6Display(spec.key), key = esc(spec.key);
  const row = r => {
    if(r.type === 'html') return r.html;
    if(r.type === 'switch') return `<button type="button" class="dp-sw" role="switch" aria-checked="${Boolean(now[r.pref])}" data-action="view-v6dm" data-dm="${key}" data-id="${esc(r.pref)}"><span>${esc(r.label)}</span><i aria-hidden="true"></i></button>`;
    return `<div class="dp-row"><span>${esc(r.label)}</span><div class="seg" role="group" aria-label="${esc(r.label)}">${r.options.map(([value, text]) => `<button type="button" data-action="view-v6dm" data-dm="${key}" data-id="${esc(r.pref)}" data-v="${esc(value)}" aria-pressed="${String(now[r.pref]) === String(value)}">${esc(text)}</button>`).join('')}</div></div>`;
  };
  const sections = spec.sections.map(s => `<section>${s.title ? `<h4>${esc(s.title)}</h4>` : ''}${(s.rows || []).map(row).join('')}</section>`).join('');
  const label = spec.label || '显示选项';
  return `<details class="menu v6-dm${spec.cls ? ` ${spec.cls}` : ''}" data-v6dm="${key}"${entry.open ? ' open' : ''}><summary class="button${spec.compact === false ? '' : ' compact'}">${icon('settings')}<span>${esc(label)}</span></summary><div class="menu-list dp dp-rows" role="group" aria-label="${esc(label)}">${sections}<footer><button type="button" class="text-button" data-action="view-v6dm-reset" data-id="${key}">恢复默认</button></footer></div></details>`;
}
function v6DisplayDefine(spec){
  const prev = v6Dm.get(spec.key);
  v6Dm.set(spec.key, {spec, open:prev?.open || false});
  return {key:spec.key, menu:() => v6DisplayMenu(v6Dm.get(spec.key).spec), get:() => v6Display(spec.key), set:(pref, value) => v6DisplaySet(spec.key, pref, value), reset:() => uiPrefSet(spec.key, null)};
}
/* After a choice the module redraws (onChange, render() by default); focus goes back to the same control. */
function v6DmChanged(key, pref, value, focusSel){
  const entry = v6Dm.get(key);
  entry.open = true;
  (entry.spec.onChange || (() => render()))(pref, value, v6Display(key));
  const menu = document.querySelector(`details.v6-dm[data-v6dm="${CSS.escape(key)}"]`);
  if(menu && !menu.open) menu.open = true;
  const again = focusSel && menu?.querySelector(focusSel);
  if(again && (!document.activeElement || document.activeElement === document.body || !document.activeElement.isConnected)) again.focus({preventScroll:true});
}
/* Fold toggles for section heads (version 59's .lk-fold: a chevron that turns). Remembered per account in one
   preference, "v6Fold", keyed by the module's own key (prefix it: "mb6:机械设计").
     v6Fold(key, labelHtml, {def:false})  the button (label is HTML, escape it first); def is the default folded state
     v6Folded(key, def)                   true when the section is folded
     v6FoldAll(keys, folded, def)         fold or unfold many at once (Expand all, Collapse all)
   A click redraws with render(). A module that redraws only a part listens for "v6-fold" on document and calls
   event.preventDefault(); event.detail is {key, folded}. */
function v6Folded(key, def = false){const all = uiPref('v6Fold') || {}; return Object.hasOwn(all, key) ? Boolean(all[key]) : def;}
function v6FoldAll(keys, folded, def = false){
  const all = {...(uiPref('v6Fold') || {})};
  for(const key of keys){if(Boolean(folded) === def) delete all[key]; else all[key] = Boolean(folded);}
  uiPrefSet('v6Fold', Object.keys(all).length ? all : null);
}
function v6Fold(key, label, {def = false, cls = ''} = {}){
  const open = !v6Folded(key, def);
  return `<button type="button" class="v6-fold${cls ? ` ${cls}` : ''}" data-action="view-v6-fold" data-id="${esc(key)}" data-def="${def}" aria-expanded="${open}" title="${open ? '收起' : '展开'}">${icon('chevron')}<span>${label}</span></button>`;
}
{
  const before = v60Action;
  v60Action = function(button, action, id){
    if(action === 'v6dm'){
      const key = button.dataset.dm, entry = v6Dm.get(key);
      const row = entry && v6DmRows(entry.spec).find(r => r.pref === id);
      if(!row) return true;
      let value;
      if(row.type === 'switch'){
        value = !v6Display(key)[id];
        button.setAttribute('aria-checked', String(value));
      }else{
        value = row.options.map(o => o[0]).find(v => String(v) === button.dataset.v);
        button.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === button)));
      }
      v6DisplaySet(key, id, value);
      v6DmChanged(key, id, value, `[data-id="${CSS.escape(id)}"]${row.type === 'switch' ? '' : `[data-v="${CSS.escape(String(value))}"]`}`);
      return true;
    }
    if(action === 'v6dm-reset'){
      if(!v6Dm.has(id)) return true;
      uiPrefSet(id, null);
      v6DmChanged(id, null, null, '[data-action="view-v6dm-reset"]');
      return true;
    }
    if(action === 'v6-fold'){
      const def = button.dataset.def === 'true', folded = !v6Folded(id, def);
      v6FoldAll([id], folded, def);
      button.setAttribute('aria-expanded', String(!folded));
      const event = new CustomEvent('v6-fold', {detail:{key:id, folded}, cancelable:true});
      if(document.dispatchEvent(event)) render();
      const again = document.querySelector(`.v6-fold[data-id="${CSS.escape(id)}"]`);
      if(again && again !== button) again.focus({preventScroll:true});
      return true;
    }
    return before(button, action, id);
  };
}
/* The open state of each display menu survives a redraw; a click outside it or Escape closes it (version 59). */
document.addEventListener('toggle', event => {
  const menu = event.target;
  if(menu.matches?.('details.v6-dm')){const entry = v6Dm.get(menu.dataset.v6dm); if(entry) entry.open = menu.open;}
}, true);
document.addEventListener('click', event => {
  if(!event.target.isConnected) return;
  for(const menu of document.querySelectorAll('details.v6-dm[open]')) if(!menu.contains(event.target)) menu.open = false;
});
document.addEventListener('keydown', event => {
  if(event.key !== 'Escape') return;
  const menu = document.querySelector('details.v6-dm[open]');
  if(menu){menu.open = false; menu.querySelector('summary')?.focus(); event.stopPropagation();}
}, true);
/* Version 59: a panel opens below its button; with no room below (button near the bottom of the window) it opens
   upward. Left and right it is moved back inside the window (menuFit). Applies to every details.menu. */
document.addEventListener('toggle', event => {
  const menu = event.target;
  if(!menu.matches?.('details.menu')) return;
  menu.classList.remove('drop-up');
  if(!menu.open) return;
  const list = menu.querySelector(':scope>.menu-list'), box = menu.querySelector(':scope>summary')?.getBoundingClientRect();
  if(!list || !box) return;
  const need = list.getBoundingClientRect().height + 12, below = innerHeight - box.bottom, above = box.top - 56;
  if(need > below && above > below) menu.classList.add('drop-up');
  menuFit(menu);
}, true);
function menuFit(menu){
  const list = menu.querySelector(':scope>.menu-list');
  if(!list) return;
  list.style.translate = '';
  if(!menu.open) return;
  const r = list.getBoundingClientRect(), edge = document.documentElement.clientWidth, pad = 8;
  const dx = r.right > edge - pad ? Math.max(pad - r.left, edge - pad - r.right) : r.left < pad ? pad - r.left : 0;
  if(dx) list.style.translate = `${Math.round(dx)}px 0`;
}
addEventListener('resize', () => document.querySelectorAll('details.menu[open]').forEach(menuFit));

/* ---------- 16. Round six (message 10): the confirmation box for every approval and return ----------
   One click never approves. Every Approve and Return in the product opens this box first: a large preview of the
   file with its name and version, the signature that will be applied (the person's own, from Settings, as
   signing.js draws it), an optional comment for Approve or a required reason for Return, and Approve or Return
   beside Cancel. Several waiting files are listed with a tick each; the preview follows the chosen row. A PDF that
   this computer cannot draw (the PDF component is only on the Windows host) gets the designed "not available" state
   with Download.

   v6ApproveBox({
     mode: 'approve' | 'return',
     files: [{id, name, version, url, preview, kind, meta, render}],
       url      download address of this version
       preview  inline address (an image, or a PDF the browser can show); defaults to url
       kind     'image' | 'pdf' | 'other' (from the name when left out)
       meta     a short line, or its parts as an array (['张三 提交', '12-11']), under the name
       render   optional function(container, file) that draws the preview itself (for example V2's loadCardPreview)
     sign: true,              approve only: show the viewer's signature (false for a file that is not signed)
     title: '审批文件',        optional
     onConfirm: async ({ids, files, comment, reason, note}) => {...}
       ids are the ticked files; note is the comment (approve) or the reason (return). Throw to keep the box open
       with the message shown; resolve to close it.
   }) returns a Promise: true after onConfirm succeeded, false on Cancel, Esc or close. */
const v6Ab = {el:null, spec:null, done:null, at:0, busy:false, sig:undefined};
function v6AbKind(f){
  if(f.kind) return f.kind;
  const name = String(f.name || '').toLowerCase();
  return /\.(png|jpe?g|gif|webp|bmp|svg)$/.test(name) ? 'image' : /\.pdf$/.test(name) ? 'pdf' : 'other';
}
// meta: one string, or several short parts (each its own text, so each is translated) shown with a dot between.
function v6AbMeta(meta){return [].concat(meta).filter(Boolean).map(x => `<span>${esc(x)}</span>`).join('');}
function v6AbVer(v){const s = String(v ?? '').trim(); return !s ? '' : /^v/i.test(s) ? s : `v${s}`;}
function v6AbNone(f, title, why){
  return `<div class="v6-ab-none" role="status"><span class="v6-ab-none-i" aria-hidden="true">${icon('file')}</span><strong>${title}</strong>${why ? `<p>${why}</p>` : ''}${f.url ? `<a class="button" href="${esc(f.url)}" download="${esc(f.name || '')}">${icon('download')}<span>下载原文件</span></a>` : ''}</div>`;
}
function v6AbStage(f){
  const stage = v6Ab.el.querySelector('.v6-ab-stage');
  stage.className = 'v6-ab-stage';
  if(typeof f.render === 'function'){stage.innerHTML = ''; try{f.render(stage, f);}catch{stage.innerHTML = v6AbNone(f, '预览暂时无法生成', '');} return;}
  const kind = v6AbKind(f), src = f.preview || f.url;
  if(kind === 'image' && src){
    stage.classList.add('is-image');
    stage.innerHTML = `<img alt="${esc(f.name || '')}" src="${esc(src)}">`;
    stage.querySelector('img').onerror = () => {stage.classList.remove('is-image'); stage.innerHTML = v6AbNone(f, '预览暂时无法生成', '');};
    return;
  }
  if(kind === 'pdf' && src && !v6PdfMissingHere()){stage.classList.add('is-pdf'); stage.innerHTML = `<iframe title="${esc(f.name || '')}" src="${esc(src)}#view=FitH&toolbar=0"></iframe>`; return;}
  stage.innerHTML = kind === 'pdf'
    ? v6AbNone(f, '这台电脑无法预览这个文件', '预览要用 PDF 组件，只装在 Windows 主机上。')
    : v6AbNone(f, '这种文件不能在线预览', '下载后用本机的程序打开。');
}
function v6AbShow(i){
  const spec = v6Ab.spec, f = spec.files[i];
  if(!f) return;
  v6Ab.at = i;
  const head = v6Ab.el.querySelector('.v6-ab-vhead');
  head.innerHTML = `<span class="type file" aria-hidden="true">${icon(f.icon || (v6AbKind(f) === 'image' ? 'image' : 'file'))}</span><strong class="v6-ab-fn" title="${esc(f.name || '')}">${esc(f.name || '')}</strong>${f.version != null && f.version !== '' ? `<span class="mono v6-ab-ver">${esc(v6AbVer(f.version))}</span>` : ''}<span class="grow"></span>${f.url ? `<a class="button icon compact" href="${esc(f.url)}" download="${esc(f.name || '')}" aria-label="下载" title="下载">${icon('download')}</a>` : ''}`;
  for(const row of v6Ab.el.querySelectorAll('.v6-ab-file')) row.classList.toggle('is-on', Number(row.dataset.i) === i);
  v6AbStage(f);
}
function v6AbPicked(){
  const spec = v6Ab.spec;
  if(spec.files.length < 2) return spec.files.slice();
  return [...v6Ab.el.querySelectorAll('.v6-ab-file input:checked')].map(x => spec.files[Number(x.closest('.v6-ab-file').dataset.i)]);
}
function v6AbCount(){
  const spec = v6Ab.spec, n = v6AbPicked().length, go = v6Ab.el.querySelector('.v6-ab-go');
  const verb = spec.mode === 'return' ? '退回' : '同意';
  go.querySelector('span').textContent = spec.files.length > 1 ? `${verb} ${n} 个文件` : verb;
  go.disabled = !n || v6Ab.busy;
}
function v6AbSign(){
  const box = v6Ab.el.querySelector('.v6-ab-sig');
  if(!box) return;
  const me = state.user, day = todayDate();
  const who = `<span class="v6-ab-who">${typeof avatar === 'function' && member(me.id) ? avatar(member(me.id)) : ''}<span>${esc(me.name)}</span><span class="v6-ab-day">${day}</span></span>`;
  const paint = sig => {
    if(!box.isConnected) return;
    box.innerHTML = sig?.key && sig.png
      ? `<span class="v6-ab-ink"><img alt="${esc(me.name)}" src="data:image/png;base64,${sig.png}"></span>${who}`
      : `<span class="v6-ab-ink is-none"><span>还没有个人签名</span><button type="button" class="text-button" data-v6ab-setup>设置个人签名</button></span>${who}`;
  };
  if(v6Ab.sig !== undefined && v6Ab.sig?.uid === me.id){paint(v6Ab.sig); return;}
  box.innerHTML = `<span class="v6-ab-ink is-wait"><span class="spinner" aria-hidden="true"></span></span>${who}`;
  api('me/signature').then(sig => {v6Ab.sig = {...sig, uid:me.id}; paint(v6Ab.sig);}).catch(() => paint(null));
}
function v6AbBuild(){
  if(v6Ab.el) return v6Ab.el;
  const el = document.createElement('dialog');
  el.id = 'v6-ab'; el.className = 'v6-ab'; el.setAttribute('aria-labelledby', 'v6-ab-t');
  document.body.append(el);
  el.addEventListener('cancel', event => {event.preventDefault(); if(!v6Ab.busy) v6AbEnd(false);});
  el.addEventListener('close', () => {if(v6Ab.done) v6AbEnd(false);});
  el.addEventListener('click', event => {
    const t = event.target;
    if(t.closest('[data-v6ab-cancel]')){event.preventDefault(); if(!v6Ab.busy) v6AbEnd(false); return;}
    const row = t.closest('.v6-ab-file');
    if(row && !t.closest('input')){event.preventDefault(); v6AbShow(Number(row.dataset.i)); return;}
    if(t.closest('[data-v6ab-setup]')){
      event.preventDefault(); v6AbEnd(false);
      if(typeof editPersonalSignature === 'function') editPersonalSignature(() => {v6Ab.sig = undefined; closeDialog();});
    }
  });
  el.addEventListener('change', event => {if(event.target.closest('.v6-ab-file')) v6AbCount();});
  el.addEventListener('input', event => {if(event.target.matches('textarea')) el.querySelector('.form-error').hidden = true;});
  el.addEventListener('submit', event => {event.preventDefault(); v6AbGo();});
  v6Ab.el = el;
  return el;
}
function v6AbEnd(result){
  const done = v6Ab.done;
  v6Ab.done = null; v6Ab.busy = false;
  if(v6Ab.el?.open) v6Ab.el.close();
  if(v6Ab.el) v6Ab.el.querySelector('.v6-ab-stage')?.replaceChildren();
  done?.(result);
}
async function v6AbGo(){
  const spec = v6Ab.spec, el = v6Ab.el, error = el.querySelector('.form-error');
  const picked = v6AbPicked(), text = el.querySelector('textarea').value.trim();
  error.hidden = true;
  if(!picked.length) return;
  if(spec.mode === 'return' && !text){
    error.textContent = v6AbT('请写明退回原因。'); error.hidden = false;
    el.querySelector('textarea').focus(); return;
  }
  v6Ab.busy = true; v6AbCount();
  const go = el.querySelector('.v6-ab-go');
  go.classList.add('is-busy');
  try{
    await spec.onConfirm?.({ids:picked.map(f => f.id), files:picked, note:text, comment:spec.mode === 'approve' ? text : '', reason:spec.mode === 'return' ? text : ''});
    v6AbEnd(true);
  }catch(e){
    v6Ab.busy = false; go.classList.remove('is-busy'); v6AbCount();
    error.textContent = e?.message || String(e); error.hidden = false;
  }
}
function v6AbT(text){return window.I18N?.t ? I18N.t(text) : text;}
function v6ApproveBox(spec){
  const files = (spec.files || []).filter(Boolean);
  if(!files.length) return Promise.resolve(false);
  if(v6Ab.done) v6AbEnd(false);
  const mode = spec.mode === 'return' ? 'return' : 'approve';
  v6Ab.spec = {...spec, mode, files};
  const el = v6AbBuild(), many = files.length > 1;
  const sign = mode === 'approve' && spec.sign !== false;
  const title = spec.title || (mode === 'return' ? '确认退回' : '确认同意');
  const list = many ? `<section class="v6-ab-sec"><h3><span>等待审批的文件</span><b class="v6-pill">${files.length}</b></h3><ul class="v6-ab-files">${files.map((f, i) => `<li class="v6-ab-file" data-i="${i}"><input type="checkbox" checked aria-label="${esc(f.name || '')}"><button type="button" class="v6-ab-fb"><span class="v6-ab-fn" title="${esc(f.name || '')}">${esc(f.name || '')}</span>${f.version != null && f.version !== '' ? `<span class="mono v6-ab-ver">${esc(v6AbVer(f.version))}</span>` : ''}${f.meta ? `<small>${v6AbMeta(f.meta)}</small>` : ''}</button></li>`).join('')}</ul></section>` : '';
  const one = !many && files[0].meta ? `<p class="v6-ab-meta">${v6AbMeta(files[0].meta)}</p>` : '';
  const sig = sign ? `<section class="v6-ab-sec"><h3><span>签名</span></h3><div class="v6-ab-sig"></div></section>` : '';
  const note = mode === 'return'
    ? `<label class="field v6-ab-note"><span>退回原因 <b class="v6-ab-req" aria-hidden="true">*</b></span><textarea rows="4" maxlength="1000" required placeholder="写明要改什么"></textarea></label>`
    : `<label class="field v6-ab-note"><span>意见（可选）</span><textarea rows="3" maxlength="2000"></textarea></label>`;
  el.classList.toggle('is-return', mode === 'return');
  el.classList.toggle('is-many', many);
  el.innerHTML = `<form novalidate><header class="dialog-head"><h2 id="v6-ab-t" tabindex="-1">${title}</h2><button type="button" class="button icon" data-v6ab-cancel aria-label="关闭" title="关闭">${icon('close')}</button></header>
    <div class="v6-ab-body"><section class="v6-ab-view" aria-label="预览"><div class="v6-ab-vhead"></div><div class="v6-ab-stage"></div></section>
    <aside class="v6-ab-side">${one}${list}${sig}<section class="v6-ab-sec">${note}<p class="form-error" role="alert" hidden></p></section></aside></div>
    <footer class="dialog-actions"><button type="button" class="button" data-v6ab-cancel>取消</button><button type="submit" class="button primary v6-ab-go">${icon(mode === 'return' ? 'back' : 'check')}<span></span></button></footer></form>`;
  v6Ab.busy = false;
  v6AbShow(0); v6AbCount();
  if(sign) v6AbSign();
  if(!el.open) el.showModal();
  if(mode === 'return') el.querySelector('textarea').focus({preventScroll:true});
  else el.querySelector('#v6-ab-t').focus({preventScroll:true});
  if(window.I18N?.apply) try{I18N.apply(el);}catch{/* the observer translates it */}
  return new Promise(resolve => {v6Ab.done = resolve;});
}
