/* Engineering Desk, version 60: the Members page "By discipline" view as version 59's member cards
   (ported from dkMemberCard and the orgTreeView wrapper in version 59's desk.js; styles are desk.css section "dkm").
   V2 drew one row per person with four loose figures. The card answers the same questions at a glance:
   who the person is, how much they hold, what is late, and in which projects. */
let mb6Memo = null;
function mb6Projects(){
  if(mb6Memo && mb6Memo.state === state) return mb6Memo.map;
  const people = new Map(), open = state.projects.filter(p => p.status !== 'closed');
  const place = (mid, p) => {
    if(mid == null) return null;
    if(!people.has(mid)) people.set(mid, new Map());
    const mine = people.get(mid);
    if(!mine.has(p.id)) mine.set(p.id, {p, steps:0, tasks:0, late:0, next:''});
    return mine.get(p.id);
  };
  const due = (r, day) => {if(day && (!r.next || String(day) < r.next)) r.next = String(day).slice(0,10);};
  // Design work in the shared unit (v60-model.js v6Person: one step of one WBS row, a designer's own step without
  // WBS), the figures Home, the Projects page and Team schedule show for the same person.
  const byProject = new Map(open.map(p => [p.id, p]));
  if(typeof v6Flow === 'function') for(const who of v6Flow().people) for(const [pid, at] of who.by){
    const p = byProject.get(pid), r = p ? place(who.id, p) : null;
    if(!r) continue;
    r.steps += at.open; r.late += at.late; due(r, at.next);
  }
  const byId = new Map(open.map(p => [p.id, p]));
  for(const t of state.tasks || []){
    // Every open task counts, the WBS design tasks included, as the person's window and the Tasks page list them
    // (integration, round six: the card said 1 task where the window listed 3).
    if(t.status === 'done' || !byId.has(t.project_id)) continue;
    const r = place(t.assignee_id, byId.get(t.project_id));
    if(!r) continue;
    r.tasks += 1;
    // Round five, second pass: "逾期" counts overdue design steps, the unit Home uses; overdue tasks are in the tip.
    if(isLate(t)) r.lateTasks = (r.lateTasks || 0) + 1;
    due(r, t.due_at);
  }
  // A drawing waiting on the person puts its project on their list, as the person's window does (the server lists the
  // projects of their open tasks and of the drawings in their hands).
  for(const d of state.drawings || []){
    if(d.status === 'stamped' || d.current_assignee_id == null || !byId.has(d.project_id)) continue;
    place(d.current_assignee_id, byId.get(d.project_id));
  }
  mb6Memo = {state, map:people};
  return people;
}
/* One set of figures for a person, used by the cards and by the reporting structure, so that the figures on top add
   up to the project lines below them: open = design steps + tasks in open projects + personal tasks. */
/* Round five, final pass: the headline figure is open design steps, the same unit and the same function (v6Flow) as
   Team schedule and Home, so a person shows one number everywhere; tasks are counted on their own line. */
function mb6Counts(node, projects){
  const list = [...(projects.get(node.id)?.values() || [])].sort((a,b) => b.late - a.late || String(a.next || '9').localeCompare(String(b.next || '9')));
  const steps = list.reduce((n, r) => n + r.steps, 0), tasks = list.reduce((n, r) => n + r.tasks, 0) + (Number(node.open_personal_tasks) || 0);
  const lateTasks = list.reduce((n, r) => n + (r.lateTasks || 0), 0);
  return {list, steps, tasks, open:steps + tasks, late:list.reduce((n, r) => n + r.late, 0), lateTasks, drawings:Number(node.open_drawings) || 0};
}
/* Round five, final pass: people are grouped by what the data says they do. A team lead sits with their own
   discipline (V2 put every lead under 管理员); a team outside the three design disciplines (技术, 文控) is its own
   group instead of 待确认; only the owner, developer and administrator roles make up 管理层. */
function mb6Category(m){
  if(!m) return '待确认';
  const byTeam = disciplines.filter(name => m.team?.includes(name.slice(0, 2)));
  const field = disciplines.includes(m.discipline) ? m.discipline : byTeam.length === 1 ? byTeam[0] : '';
  if(field) return field;
  if(['developer', 'owner', 'admin'].includes(m.role)) return '管理员';
  const v2 = Object.hasOwn(m, 'category') ? m.category : '';
  if(v2 && v2 !== '管理员' && v2 !== '待确认') return v2;
  const team = String(m.team || '').trim();
  return team && team !== '管理' && team !== '未分组' ? team : '待确认';
}
function mb6Categories(hits){
  const extra = [...new Set(hits.map(mb6Category))].filter(c => !memberCategories.includes(c)).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  return [...disciplines, ...extra, '管理员', '待确认'];
}
/* Round six, second pass: V2's row list (one row per person: who, open, overdue, drawings, projects) in Home's
   language: one soft container, a column head once at the top, rows with spacing and no rules, a face in the team's
   colour, figures right-aligned, a red pill only where something is overdue, the projects as their covers. The unit
   is named in the head (open design steps, the unit Home and Team schedule use); tasks have their own column, so the
   person's window shows the same figures. */
const mb6Open = new Set();
{
  const before = v60Action;
  v60Action = function(button, action, id){
    if(action === 'mb6-more'){mb6Open.add(button.dataset.id); render(); return true;}
    return before(button, action, id);
  };
}
function mb6Row(node, projects){
  const c = mb6Counts(node, projects), list = c.list;
  const edit = canEditMember(node) ? `<button type="button" class="mb6-edit" data-action="edit-member" data-id="${node.id}" aria-label="修改资料" title="修改资料">${icon('edit')}</button>` : '<span></span>';
  const off = node.active === 0 ? ' <span class="tag gray">已停用</span>' : '';
  const hit = canViewDirectory() ? `<button type="button" class="mb6-hit" data-action="member" data-id="${node.id}" aria-label="${esc(node.name)}"></button>` : '';
  const sub = [roles[node.role]?.[0] || '', node.team || ''].filter(Boolean).map(esc).join(' · ');
  const n = (value, tip = '', k = '') => `<span class="mb6-n${k}${value ? '' : ' is-zero'}"${tip ? ` title="${esc(tip)}"` : ''}>${value}</span>`;
  const late = c.late ? `<span class="mb6-n"><b class="v6-pill is-red" title="${esc(v6LateText(c.late))}">${c.late}</b></span>` : n(0);
  const tasks = n(c.tasks, c.lateTasks ? `其中逾期任务 ${c.lateTasks} 项` : '', ' is-t');
  const names = list.map(r => r.p.name).join('\n');
  const covers = list.slice(0, 3).map(r => `<i class="pj-cv desk-thumb ${deskCover(r.p)}" aria-hidden="true"></i>`).join('');
  const pjs = list.length ? `<span class="mb6-pjs" title="${esc(names)}"><span class="mb6-cvs">${covers}</span><span>${list.length}</span></span>` : n(0);
  return `<li class="mb6-row${node.active === 0 ? ' is-off' : ''}">${hit}<span class="mb6-who">${avatar(node)}<span class="mb6-id"><strong>${esc(node.name)}</strong><small>${sub}</small></span>${off}</span>${n(c.steps)}${late}${tasks}${n(c.drawings, '', ' is-d')}${pjs}${edit}</li>`;
}
/* Round six (message 9): a Display menu on the Members bar (v60.js v6DisplayDefine) and groups that fold, both
   remembered per account. Sort: most overdue first (V2's order) or by name; people with nothing open can be hidden. */
const mb6Rows = [
  {rows:[{type:'seg', pref:'sort', label:'排序', options:[['late', '逾期优先'], ['name', '按姓名']], default:'late'}]},
  {title:'还显示', rows:[{type:'switch', pref:'idle', label:'没有未完成工作的人', default:true}]}];
const mb6Menu = v6DisplayDefine({key:'mb6Display', cls:'mb6-dm', sections:mb6Rows});
function mb6Idle(c){return !c.open && !c.late && !c.drawings && !c.list.length;}
function mb6Keep(hits){
  if(mb6Menu.get().idle) return hits;
  const projects = mb6Projects();
  return hits.filter(n => !mb6Idle(mb6Counts(n, projects)));
}
function mb6MenuHtml(){
  // Fold all and unfold all act on the discipline groups; the pressed one says which is true now.
  const keys = mb6FoldKeys(), folded = keys.filter(k => v6Folded(k)).length;
  const groups = directoryView === '专业分类' && keys.length ? `<div class="dp-row"><span>各组</span><div class="seg" role="group" aria-label="各组"><button type="button" data-action="view-mb6-fold" data-id="0" aria-pressed="${!folded}">全部展开</button><button type="button" data-action="view-mb6-fold" data-id="1" aria-pressed="${folded === keys.length}">全部收起</button></div></div>` : '';
  return v6DisplayMenu({key:'mb6Display', cls:'mb6-dm', sections:[...mb6Rows, ...(groups ? [{rows:[{type:'html', html:groups}]}] : [])]});
}
function mb6FoldKeys(){return mb6Categories(state.members || []).map(c => `mb6:${c}`);}
{
  const before = searchBar;
  searchBar = function(page, ...rest){
    const html = before(page, ...rest);
    return page === 'members' ? html.replace(/<\/div>$/, `${mb6MenuHtml()}</div>`) : html;
  };
  const act = v60Action;
  v60Action = function(button, action, id){
    if(action === 'mb6-fold'){
      v6FoldAll(mb6FoldKeys(), id === '1');
      v6Dm.get('mb6Display').open = true;
      render();
      document.querySelector(`.mb6-dm [data-action="view-mb6-fold"][data-id="${id}"]`)?.focus({preventScroll:true});
      return true;
    }
    return act(button, action, id);
  };
}
{
  const before = orgTreeView;
  orgTreeView = function(nodes, allHits){
    const hits = mb6Keep(allHits);
    if(directoryView !== '专业分类' || !nodes.length || !hits.length) return before(nodes, hits);
    const projects = mb6Projects(), filtered = filters.members.q.trim() || filters.members.status;
    const byName = mb6Menu.get().sort === 'name';
    const count = new Map(hits.map(n => [n.id, mb6Counts(n, projects)]));
    const groups = mb6Categories(hits).map(category => {
      const group = hits.filter(n => mb6Category(n) === category).sort((a,b) => (a.active === 0) - (b.active === 0) || (byName ? 0 : count.get(b.id).late - count.get(a.id).late) || a.name.localeCompare(b.name, 'zh-CN'));
      // An empty discipline is shown only to people who can add members to it.
      if(!group.length && (filtered || category === '待确认' || !managesDirectory())) return '';
      const late = group.reduce((s,n) => s + count.get(n.id).late, 0);
      // A long group shows its first six (the most overdue first); the rest unfold in place. A search shows all.
      const fold = !filtered && group.length > 8 && !mb6Open.has(category), shown = fold ? group.slice(0, 6) : group;
      const more = fold ? `<button type="button" class="mb6-more" data-action="view-mb6-more" data-id="${esc(category)}">另外 ${group.length - 6} 人</button>` : '';
      // The group head folds the group (remembered per account); a folded group keeps its count and overdue pill.
      const key = `mb6:${category}`, shut = v6Folded(key);
      return `<section class="mb6-group${shut ? ' is-folded' : ''}"><header><h2>${v6Fold(key, esc(category === '管理员' ? '管理层' : category))}</h2><span class="mb6-gn">${group.length} 人</span>${late ? `<b class="v6-pill is-red">${v6LateText(late)}</b>` : ''}</header>${shut ? '' : group.length ? `<ul class="mb6-rows">${shown.map(n => mb6Row(n, projects)).join('')}</ul>${more}` : '<p class="mb6-none">还没有成员</p>'}</section>`;
    }).join('');
    return `<div class="mb6-list"><div class="mb6-row mb6-head" aria-hidden="true"><span>成员</span><span>未完成节点</span><span>逾期节点</span><span class="is-t">任务数</span><span class="is-d">在办图纸</span><span>参与项目</span><span></span></div>${groups}</div>`;
  };
}

/* Reporting structure: V2's tree of managers and their people, with the same figures as the cards. A row is one line
   of identity (name; team and role, cut with an ellipsis) and one line of four figures, so every tile in a group has
   the same height. The discipline is left out where it only repeats the team. */
{
  const before = orgTreeView;
  orgTreeView = function(nodes, allHits){
    const hits = directoryView === '专业分类' ? allHits : mb6Keep(allHits);
    if(directoryView === '专业分类' || !nodes.length || !hits.length) return before(nodes, hits);
    const projects = mb6Projects(), byId = new Map(nodes.map(n => [n.id, n])), matching = new Set(hits.map(n => n.id)), visible = new Set();
    for(let node of hits){
      while(node && !visible.has(node.id)){visible.add(node.id); node = byId.get(node.manager_id);}
    }
    const row = node => {
      const c = mb6Counts(node, projects), team = String(node.team || '未分组'), field = String(node.discipline || memberCategory(node) || '');
      const parts = [team, roles[node.role]?.[0] || '', field && !field.startsWith(team.replace(/组$/, '')) ? field : ''].filter(Boolean);
      // A zero figure is left out (no bare zeros), the open steps of a lead or manager included.
      const fig = (n, label, tone = '', tip = '', keep = false) => n || keep ? `<span class="${n ? tone : 'v6-zero'}"${tip ? ` title="${esc(tip)}"` : ''}>${n} ${label}</span>` : '';
      // Round five: a person with nothing open gets one quiet line instead of four zeros.
      const figs = c.open || c.late || c.drawings || c.list.length ? `${fig(c.steps, '个未完成节点')}${fig(c.late, '个逾期节点', c.late ? 'late' : '')}${fig(c.tasks, '个任务', '', '分配给此人的未完成任务和临时任务')}${fig(c.drawings, '张在办图纸', '', '正在设计或等其审签的图纸')}${fig(c.list.length, '个项目')}` : '<span class="v6-zero">没有未完成的工作</span>';
      return `<div class="org-row mb6-org${matching.has(node.id) ? '' : ' org-context'}${node.active === 0 ? ' is-off' : ''}">${avatar(node)}<div class="org-id"><strong>${orgName(node)}</strong><small title="${esc(parts.join(' · '))}">${parts.map(esc).join(' · ')}${node.active === 0 ? ' · 已停用' : ''}</small></div><div class="mb6-figs">${figs}</div></div>`;
    };
    return `<div class="directory-branches mb6-tree">${reportingTree(nodes.filter(n => visible.has(n.id)), row)}</div>`;
  };
}
