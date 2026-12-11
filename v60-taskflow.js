/* Engineering Desk, version 60: the task mechanism (task E of round four).

   The owner found V2's task confusing ("what even is dragging the task bar to update task status") and asked for
   version 59's task and linking mechanism back: a status control, files with drafts and Submit for approval,
   comments with attachments, a link to the plan node, reference drawings, rich text, one window everywhere.

   What this file does, on top of v60-tasks.js (which keeps the Tasks page, the board, the table and the shell):
   1. One task window (tk6ShowTask and tk6ShowPersonal are replaced). Top to bottom: a status sentence built from the
      data with the one next action for the viewer, the description, the linked plan node and reference drawings,
      files, comments, history; the side column keeps the four stages and the facts. No slider anywhere.
   2. Status through version 59's control. Every change goes to task_extras.py, which calls V2's own functions:
        签收 (acknowledge)      V2 delivery_action 'receive'          POST /api/tasks/:id/receive
        待开始 (Not started)    V2 update_task {status:'pending'}     PATCH /api/tasks/:id
        进行中 (In progress)    V2 update_task {status:'progress'}    (acknowledges first when the assignee starts)
        已完成 (Done)           V2 update_task {status:'done'}        progress becomes 100
        要求重新签收             clears V2's received_at (assigner, owners, administrators)
        cross-team request     V2 dispatch_requests stay as they are (approve, return, cancel in V2's own window)
      Personal tasks use V2's save_personal_task with the same three statuses.
   3. Files (drafts, submit, approve or return by the assigner, versions, preview of pictures and PDF) and comments
      (mentions, attachments inside the comment) stored by task_extras.py.
   4. A link to a node (project, step, designer, WBS flow). window.tk6StepTasks(projectId, stepKey, designerId, flowId)
      lists the linked tasks, window.tk6OpenTask(id) opens one ('p12' for a personal task); the step window gets a
      "关联任务" list until the project page draws its own (an element with data-step-tasks).
   5. The assign form (V2's taskForm, its rules and routing kept) gains the plan node, reference drawings, rich text
      and attachments, applied to every task (and every cross-team request) it creates. */
'use strict';

const tf = {detail:new Map(), sum:{links:[], counts:{}}, sumFor:null, sumText:'', ask:'', busy:new Map(), talk:new Map(),
  linkOpen:'', linkDraft:null, refOpen:'', refQuery:'', editing:'', from:null, pop:null, seq:0, form:null};
const TF_STEPS = ['brief', 'dfmea', 'cost', 'longlead', 'interface', 'purchase', 'drawings', 'bom', 'output'];
const TF_STATUS = {pending:['待开始', 'gray'], progress:['进行中', 'blue'], done:['已完成', 'green']};
const TF_FILE = {draft:['草稿', 'gray'], submitted:['等待审批', 'yellow'], approved:['已通过', 'green'], returned:['已退回', 'red'], attached:['附件', 'gray'], brief:['派发附件', 'gray']};

function tfT(text){return window.I18N ? I18N.t(text) : text;}
function tfRef(view){const at = String(view).indexOf(':'); return {kind:String(view).slice(0, at), id:String(view).slice(at + 1)};}
function tfRow(kind, id){return kind === 'personal' ? tk6Personal(id) : fromId(state.tasks, String(id));}
function tfDay(value){const day = String(value || '').slice(0, 10); return !day ? '' : day.slice(0, 4) === todayDate().slice(0, 4) ? day.slice(5) : day;}
function tfGap(a, b){return Math.round((Date.parse(String(b).slice(0, 10)) - Date.parse(String(a).slice(0, 10))) / 864e5);}
function tfName(id){return memberName(id) || '';}
// A list of names with the separator of the language shown ("、" in Chinese, ", " in English).
function tfList(names){return names.join(window.I18N?.lang?.() === 'en' ? ', ' : '、');}
function tfSymbol(name){return /\.(png|jpe?g|gif|webp|bmp|svg|heic)$/i.test(name) ? 'image' : 'file';}
function tfInline(name){return /\.(png|jpe?g|gif|webp|pdf)$/i.test(name);}
function tfUrl(kind, id, f, version, inline=false){return `/api/taskx/${kind}/${encodeURIComponent(id)}/files/${f.id}/${version || f.version}${inline ? '?inline=1' : ''}`;}

/* ---------- 1. Data ---------- */
async function tfLoad(kind, id, quiet=false){
  const key = `${kind}:${id}`, seq = ++tf.seq;
  try{
    const d = await api(`taskx/${kind}/${encodeURIComponent(id)}`);
    const before = tf.detail.get(key);
    tf.detail.set(key, d);
    if(quiet && before && JSON.stringify(before) === JSON.stringify(d)) return d;
    if(seq === tf.seq || quiet) tfPaint(key);
    return d;
  }catch(error){
    if(!quiet && dialog.open && dialog.dataset.view === key){
      const box = dialog.querySelector('[data-tf-sec="files"]');
      if(box) box.insertAdjacentHTML('afterbegin', `<p class="dk-warn">${icon('alert')}<span>${esc(error.message)}</span></p>`);
    }
    return null;
  }
}
// Links and counts of every task I see, read again whenever V2 sends new data.
async function tfSummary(force=false){
  try{
    const out = await api('taskx/summary'), text = JSON.stringify(out);
    // The counts do not change when a file is submitted or returned: after a file action the files are read again.
    if(text === tf.sumText){if(force) tfFileScan(); return;}
    tf.sumText = text; tf.sum = out;
    tfStepInject();
    document.dispatchEvent(new CustomEvent('tk6-links'));
    tfFileScan();
  }catch{/* an older server: no links yet */}
}
/* Files that ask something of me, for the bell, the board cards and Home (area 1 reads tf.fileNotes and
   tf.fileState). The summary from task_extras.py gives counts only, without the file's state or time, so the detail
   of each task with files that I assigned or was given is read here (a few tasks; read again when the summary
   changes). Notes: a file submitted for my approval, my file returned, my file approved. */
async function tfFileScan(){
  const uid = state.user.id, seq = tf.scanSeq = (tf.scanSeq || 0) + 1;
  const keys = Object.entries(tf.sum.counts || {}).filter(([k, c]) => {
    if(!k.startsWith('task:') || !c.files) return false;
    const t = fromId(state.tasks, k.slice(5));
    return t && (c.waiting || t.assignee_id === uid || t.created_by === uid);
  }).map(([k]) => k).slice(0, 40);
  const got = await Promise.all(keys.map(k => api(`taskx/task/${encodeURIComponent(k.slice(5))}`).then(d => [k, d]).catch(() => null)));
  if(seq !== tf.scanSeq || state?.user?.id !== uid) return;
  const notes = [], map = {};
  for(const hit of got){
    if(!hit) continue;
    const [k, d] = hit, t = fromId(state.tasks, k.slice(5));
    if(!t) continue;
    if(!(dialog.open && dialog.dataset.view === k)) tf.detail.set(k, d);
    const fs = tfFileState(d);
    map[k] = {decide:fs.decide.length, waiting:fs.waiting.length, returned:fs.returned.length, drafts:fs.mine.length};
    for(const f of fs.decide) notes.push({id:`tf-ask-${f.id}-${f.version}`, at:f.submitted_at || f.updated_at, actor:f.created_by, phrase:'提交了文件，等你审批', note:f.name, title:tk6Title(t), pid:t.project_id, open:['task', t.id], symbol:'file', need:true});
    for(const f of fs.returned) if(t.assignee_id === uid || f.created_by === uid) notes.push({id:`tf-back-${f.id}-${f.version}`, at:f.decided_at || f.updated_at, actor:f.decided_by, phrase:'退回了你的文件', note:f.note ? `${f.name}${window.I18N?.lang?.() === 'en' ? ': ' : '：'}${f.note}` : f.name, title:tk6Title(t), pid:t.project_id, open:['task', t.id], symbol:'alert', tone:'bad', need:Boolean(fs.fixes.length)});
    for(const f of tfFiles(d)) if(f.state === 'approved' && f.created_by === uid && f.decided_by !== uid) notes.push({id:`tf-ok-${f.id}-${f.version}`, at:f.decided_at || f.updated_at, actor:f.decided_by, phrase:'通过了你的文件', note:f.name, title:tk6Title(t), pid:t.project_id, open:['task', t.id], symbol:'check', tone:'good'});
  }
  const changed = JSON.stringify(map) !== JSON.stringify(tf.fileState || {});
  tf.fileNotes = notes; tf.fileState = map;
  document.dispatchEvent(new CustomEvent('tk6-links'));
  if(changed && navPage() === 'tasks' && !tk6Lift.cur) tk6Redraw();
}
{
  const renderBefore = render;
  render = function(){
    const out = renderBefore.apply(this, arguments);
    if(state?.user && tf.sumFor !== state){tf.sumFor = state; tfSummary();}
    return out;
  };
}
window.tk6StepTasks = function(projectId, stepKey, designerId, flowId){
  const pid = Number(projectId), who = designerId == null || designerId === '' ? null : Number(designerId), flow = flowId == null || flowId === '' ? null : Number(flowId);
  return tf.sum.links.filter(l => l.project_id === pid && (!stepKey || l.step_key === stepKey)
      && (who == null || l.designer_id == null || l.designer_id === who) && (flow == null || l.flow_id == null || l.flow_id === flow))
    .map(l => {const {kind, id} = tfRef(l.key), row = tfRow(kind, id); return row ? {...row, kind, link:l, ref:kind === 'personal' ? `p${row.id}` : row.id} : null;})
    .filter(Boolean)
    .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || String(tk6Due(a) || '9999').localeCompare(String(tk6Due(b) || '9999')));
};
window.tk6OpenTask = function(id){
  const personal = String(id)[0] === 'p', row = tfRow(personal ? 'personal' : 'task', personal ? String(id).slice(1) : id);
  if(!row){showToast('这条任务已不可见，请刷新后重试。', true); return false;}
  const panel = document.getElementById('pp6-panel');
  tf.from = null;
  if(panel?.open && typeof pp6 !== 'undefined' && pp6.step){
    tf.from = {...pp6.step};
    if(typeof pp6CloseStep === 'function') pp6CloseStep(false, 'swap');
  }
  tf.fromNext = tf.from;
  personal ? tk6ShowPersonal(row) : tk6ShowTask(row);
  return true;
};

/* ---------- 2. The plan node ---------- */
function tfModel(pid){try{return typeof v6Model === 'function' ? v6Model(Number(pid)) : null;}catch{return null;}}
function tfStep(pid, key){
  const m = tfModel(pid);
  for(const ph of m?.phases || []) for(const s of ph.steps) if(s.key === key) return {phase:ph, step:s};
  return null;
}
// The node as one line: step, designer and WBS flow, with the state of the narrowest part.
function tfNode(link){
  if(!link) return null;
  const hit = link.step_key ? tfStep(link.project_id, link.step_key) : null;
  const person = hit && link.designer_id != null ? hit.step.people.find(x => x.id === link.designer_id) : null;
  const flow = person && link.flow_id != null ? person.flows.find(x => x.id === link.flow_id) : null;
  const stateKey = flow?.state || person?.state || hit?.step.state || 'idle';
  const due = flow?.due || person?.due || hit?.step.due || '';
  const parts = [hit ? hit.step.label : link.step_key ? (typeof v6Short === 'function' ? v6Short(link.step_key) : link.step_key) : projectName(link.project_id),
    link.designer_id != null ? tfName(link.designer_id) : '', flow ? flow.code : ''].filter(Boolean);
  return {label:parts.join(' · '), phase:hit?.phase.title || '', state:stateKey, due};
}
function tfNodeChip(link, removable){
  const n = tfNode(link);
  if(!n) return '';
  const open = link.step_key && typeof window.pp6OpenStep === 'function';
  const glyph = typeof v6Glyph === 'function' ? v6Glyph(n.state) : '';
  // The glyph and the word are the state of the narrowest part named (the designer's share, or the WBS flow), so a
  // designer's finished share of a step still in progress reads "Done", not a bare green check beside the step name.
  const word = typeof v6StateName === 'function' ? tfT(v6StateName(n.state)) : '';
  const body = `${glyph}<span class="tq-node-t">${esc(n.label)}</span>${word ? `<small>${esc(word)}</small>` : ''}`;
  return `<span class="tq-node">${open ? `<button type="button" class="tq-node-b" data-action="view-tf-node" data-id="${link.project_id}:${link.designer_id ?? ''}:${esc(link.step_key)}:${link.flow_id ?? ''}" title="${esc([n.phase, tfT('打开步骤')].filter(Boolean).join(' · '))}">${body}</button>` : `<span class="tq-node-b">${body}</span>`}${removable ? `<button type="button" class="cell-edit" data-action="view-tf-link-edit" aria-label="更改关联" title="更改关联">${icon('edit')}</button>` : ''}</span>`;
}
// The picker: project (personal tasks only), step in its phase, designer of that step, WBS flow of that designer.
function tfLinkPicker(view, t, kind){
  const draft = tf.linkDraft || {};
  const pid = Number(draft.project_id || (kind === 'personal' ? '' : t.project_id)) || '';
  const projects = kind === 'personal' ? (state.projects || []).filter(p => p.status !== 'closed' && !p.review_only) : [];
  const projectSel = kind === 'personal' ? `<label class="field tq-f"><span>项目</span><select data-tf-link="project_id"><option value="">选择项目</option>${projects.map(p => option(p.id, p.name, pid)).join('')}</select></label>` : '';
  const m = pid ? tfModel(pid) : null;
  const stepSel = pid ? `<label class="field tq-f"><span>步骤</span><select data-tf-link="step_key"><option value="">只关联项目</option>${(m?.phases || []).map(ph => `<optgroup label="${esc(ph.title)}">${ph.steps.map(s => option(s.key, `${tfT(s.label)} · ${tfT(v6StateName(s.state))}`, draft.step_key || '')).join('')}</optgroup>`).join('')}</select></label>` : '';
  const hit = pid && draft.step_key ? tfStep(pid, draft.step_key) : null;
  const people = hit ? hit.step.people.filter(x => x.id) : [];
  const whoSel = hit && people.length ? `<label class="field tq-f"><span>设计人</span><select data-tf-link="designer_id"><option value="">全部设计人</option>${people.map(x => option(x.id, `${tfName(x.id)} · ${tfT(v6StateName(x.state))}`, draft.designer_id ?? '')).join('')}</select></label>` : '';
  const person = hit && draft.designer_id ? people.find(x => x.id === Number(draft.designer_id)) : null;
  const flowSel = person?.flows?.length ? `<label class="field tq-f"><span>WBS 流程</span><select data-tf-link="flow_id"><option value="">不指定</option>${person.flows.map(f => option(f.id, [f.code, f.name].filter(Boolean).join(' · '), draft.flow_id ?? '')).join('')}</select></label>` : '';
  const note = pid && !m?.phases?.length ? '<p class="tq-note">这个项目还没有设计步骤。</p>' : '';
  return `<div class="tq-pick" data-tf-pick="${view}"><div class="tq-pick-f">${projectSel}${stepSel}${whoSel}${flowSel}</div>${note}<div class="tq-pick-a"><button type="button" class="button primary compact" data-action="view-tf-link-save" data-id="${view}"${pid ? '' : ' disabled'}>保存</button><button type="button" class="button compact" data-action="view-tf-link-cancel">取消</button>${(tf.detail.get(view) || {}).link ? `<span class="grow"></span><button type="button" class="text-button tq-unlink" data-action="view-tf-unlink" data-id="${view}">取消关联</button>` : ''}</div></div>`;
}
// Reference drawings: the project's file cards and drawings, searched by name.
function tfRefSource(pid){
  const out = [], seen = new Set();
  for(const frame of state.file_boards?.[pid] || []) for(const f of frame.files || []){
    if(seen.has(f.id) || f.stage === 'draft') continue;
    seen.add(f.id);
    out.push({ref_kind:'card', ref_id:f.id, version:f.version, label:f.name || f.filename || '', sub:[f.group_name, tfName(frame.owner)].filter(Boolean).join(' · ')});
  }
  for(const d of state.drawings || []) if(d.project_id === pid && d.status !== 'draft') out.push({ref_kind:'drawing', ref_id:d.id, version:d.version, label:[d.code, d.title].filter(Boolean).join(' '), sub:'图纸'});
  return out;
}
function tfRefPicker(view, pid, have){
  const q = tf.refQuery.trim().toLowerCase(), taken = new Set(have.map(r => `${r.ref_kind}:${r.ref_id}`));
  const all = tfRefSource(pid).filter(r => !taken.has(`${r.ref_kind}:${r.ref_id}`));
  const list = all.filter(r => !q || r.label.toLowerCase().includes(q) || r.sub.toLowerCase().includes(q)).slice(0, 30);
  const rows = list.map(r => `<li><button type="button" class="tq-ref-o" data-action="view-tf-ref-add" data-id="${view}" data-ref="${r.ref_kind}:${r.ref_id}:${r.version || ''}"><span class="type file">${icon(tfSymbol(r.label))}</span><span class="tq-ref-n" title="${esc(r.label)}">${esc(r.label)}</span><small>${esc(r.sub)}</small>${icon('plus')}</button></li>`).join('');
  const search = all.length ? `<label class="search">${icon('search')}<input type="search" data-tf-refq="${view}" value="${esc(tf.refQuery)}" placeholder="搜索文件名" aria-label="搜索文件名" autocomplete="off"></label>` : '';
  return `<div class="tq-refpick">${search}${rows ? `<ul>${rows}</ul>` : `<p class="tq-note">${all.length ? '没有匹配的文件。' : '这个项目还没有文件。项目文件页上传的文件和图纸会列在这里。'}</p>`}<div class="tq-pick-a"><button type="button" class="button compact" data-action="view-tf-ref-close">关闭</button></div></div>`;
}

/* ---------- 3. What the window says first: the state as tags and the one next action ----------
   Round six (message 8): no sentences built from the data. The head holds the status button, the viewer's one
   action or the person who acts next, and short tags: a file state, the due chip (red when late), the current step. */
function tfFiles(d){return d?.files?.filter(f => f.state !== 'attached') || [];}
// The files of a task by what they ask of the viewer.
function tfFileState(d){
  const files = tfFiles(d), me = state.user.id;
  return {files, decide:files.filter(f => f.can_decide), waiting:files.filter(f => f.state === 'submitted'), returned:files.filter(f => f.state === 'returned'),
    fixes:files.filter(f => f.state === 'returned' && f.can_submit), drafts:files.filter(f => f.state === 'draft'), mine:files.filter(f => f.state === 'draft' && f.can_submit && f.created_by === me)};
}
// The file state as one tag (files first: they are the work). The reason for a return is on the file's row.
function tfLead(t, kind, d){
  if(kind !== 'task' || !d) return null;
  const fs = tfFileState(d);
  if(fs.decide.length) return {tone:'wait', text:`${fs.decide.length} 个文件待你审批`};
  if(fs.returned.length) return {tone:'wait', text:'文件被退回'};
  if(fs.waiting.length) return {tone:'wait', text:'文件审批中'};
  return null;
}
function tfSentence(t, kind, d){
  const out = [];
  // Done: the stepper carries the finish; nothing more in the head.
  if(t.status === 'done') return out;
  // The shared due chip, only when it signals: red with the days when late, amber within 7 days. A later date is in
  // the facts (Due date) and is not said twice.
  const day = tk6Due(t), left = day ? tk6DaysLeft(String(day).slice(0, 10)) : null;
  if(day && (tk6Late(t) || left <= 7)) out.push(tk6DueLabel(t));
  // A WBS design task is the designer's share of the plan: the step open now, with its state glyph.
  if(kind === 'task' && tk6IsWbs(t) && typeof v6ModelPerson === 'function'){
    const cur = v6ModelPerson(t.project_id, t.assignee_id)?.current?.step;
    if(cur) out.push(`<span class="tq-cur" title="${esc(tfT(v6StateName(cur.state)))}">${typeof v6Glyph === 'function' ? v6Glyph(cur.state) : ''}<span>当前步骤</span><b>${esc(tfT(cur.label))}</b></span>`);
  }
  return out;
}
function tfNext(t, kind, d){
  if(kind === 'personal') return t.status === 'pending' ? ['progress', '开始任务', 'arrow'] : t.status === 'progress' ? ['done', '完成任务', 'check'] : null;
  const me = state.user.id, mine = t.assignee_id === me, fs = tfFileState(d);
  if(t.status === 'done' && !fs.fixes.length && !fs.decide.length) return null;
  if(mine && !t.received_at && t.status !== 'done') return ['receive', '签收任务', 'check'];
  // The approver: approve in the head (one file) or go to the files (several).
  if(fs.decide.length === 1) return ['approve', '同意', 'check', fs.decide[0]];
  if(fs.decide.length) return ['review', `审批 ${fs.decide.length} 个文件`, 'file'];
  // A returned file: the next version keeps the file's name, so it becomes its v2.
  if(fs.fixes.length) return ['newver', '传新版本', 'upload', fs.fixes.length === 1 ? fs.fixes[0] : null];
  if(fs.mine.length) return ['submit', '提交审批', 'send'];
  // A file is with the approver: nothing for me to do until it comes back.
  if(fs.waiting.length) return null;
  // A WBS design task is finished through its design steps: the next action opens the current step.
  if(tk6IsWbs(t)){
    const cur = typeof v6ModelPerson === 'function' ? v6ModelPerson(t.project_id, t.assignee_id)?.current?.step : null;
    return cur && typeof window.pp6OpenStep === 'function' && (mine || t.can_update) ? ['step', '打开当前步骤', 'gantt', cur.key] : null;
  }
  if(t.can_update && t.status === 'pending' && mine) return ['progress', '开始任务', 'arrow'];
  if(t.can_update && t.status === 'progress' && mine) return ['done', '完成任务', 'check'];
  return null;
}
// Who acts next when it is not me: a label, the face and the action.
function tfWaitLine(t, kind, d){
  if(kind === 'personal' || t.status === 'done' && !tfFileState(d).returned.length) return '';
  const fs = tfFileState(d), me = state.user.id;
  if(fs.decide.length || fs.fixes.length) return '';
  let who = null, verb = '';
  if(fs.returned.length){who = t.assignee_id; verb = '传新版本';}
  else if(fs.waiting.length){who = t.created_by; verb = '审批文件';}
  else if(t.assignee_id !== me){who = t.assignee_id; verb = !t.received_at ? '签收任务' : t.status === 'pending' ? '开始任务' : '完成任务';}
  if(who == null || who === me) return '';
  return `<span class="tk-next"><span>下一步</span>${tk6Who(who)}<b>${verb}</b></span>`;
}
// Version 59's status control (refine.css .st-btn): the button carries the state's colour, grey for Not started,
// blue for In progress, green for Done. A task not yet acknowledged says so on the grey button.
function tfStatusFace(t, kind){
  let text = TF_STATUS[t.status]?.[0] || '';
  if(kind === 'task' && !t.received_at && t.status !== 'done') text = '待签收';
  // Not acknowledged yet: the work has not begun, so the pill is neutral as the Not started column.
  const waiting = kind === 'task' && !t.received_at && t.status !== 'done';
  return {text, mark:'', tone:waiting ? '' : {progress:' blue', done:' green'}[t.status] || ''};
}
function tfStatusMenu(t, kind, d){
  const view = `${kind}:${t.id}`, me = state.user.id, face = tfStatusFace(t, kind);
  const can = kind === 'personal' || t.can_update;
  const items = [];
  if(kind === 'task' && !t.received_at && t.status !== 'done' && t.assignee_id === me) items.push(['receive', '签收任务']);
  if(can) for(const s of ['pending', 'progress', 'done']) if(s !== t.status) items.push([s, TF_STATUS[s][0]]);
  if(!items.length) return `<span class="st-btn tq-st${face.tone} is-fixed" title="${esc(`只有负责人 ${tfName(t.assignee_id)} 或管理员可以更改`)}">${face.mark}<span>${face.text}</span></span>`;
  return `<details class="menu st-menu"><summary class="st-btn tq-st${face.tone}" title="更改状态">${face.mark}<span>${face.text}</span>${icon('down')}</summary><div class="menu-list" role="menu">${items.map(([s, label]) => `<button type="button" class="menu-item" role="menuitem" data-action="view-tf-status" data-id="${view}" data-step="${s}"><span>${label}</span>${TF_STATUS[s] ? `<span class="st-to">${icon('arrow')}${tk6StatusTag(s)}</span>` : ''}</button>`).join('')}</div></details>`;
}
function tfMore(t, kind, d){
  const view = `${kind}:${t.id}`, items = [];
  if(d?.can_edit) items.push(['edit', '编辑任务', 'edit']);
  if(kind === 'task' && t.received_at && t.status !== 'done' && project(t.project_id)?.status !== 'closed' && (t.created_by === state.user.id || isAdmin())) items.push(['reack', '要求重新签收', 'repeat']);
  if(!items.length) return '';
  return `<details class="menu tq-more"><summary class="button icon compact" aria-label="更多操作" title="更多操作">${icon('more')}</summary><div class="menu-list" role="menu">${items.map(([a, label, ic]) => `<button type="button" class="menu-item" role="menuitem" data-action="view-tf-${a}" data-id="${view}">${icon(ic)}<span>${label}</span></button>`).join('')}</div></details>`;
}
function tfPrimary(view, next){
  if(!next) return '';
  const [step, label, symbol, file] = next;
  // Round six (message 10): Approve and Return open the confirmation box (v6ApproveBox); one click never decides.
  if(step === 'approve') return `<button type="button" class="button primary" data-action="view-tf-decide" data-id="${view}" data-file="${file.id}" data-step="approve">${icon(symbol)}<span>${label}</span></button><button type="button" class="button" data-action="view-tf-decide" data-id="${view}" data-file="${file.id}" data-step="return">退回</button>`;
  if(step === 'review') return `<button type="button" class="button primary" data-action="view-tf-decide" data-id="${view}" data-step="approve">${icon(symbol)}<span>${label}</span></button><button type="button" class="button" data-action="view-tf-decide" data-id="${view}" data-step="return">退回</button>`;
  if(step === 'newver' && file) return `<label class="button primary tq-up-v" title="${esc(file.name)}">${icon(symbol)}<span>${label}</span><input type="file" data-tf-upload="${view}" data-name="${esc(file.name)}"></label>`;
  if(step === 'step') return `<button type="button" class="button primary" data-action="view-tf-next" data-id="${view}" data-step="step" data-key="${esc(file)}">${icon(symbol)}<span>${label}</span></button>`;
  return `<button type="button" class="button primary" data-action="view-tf-next" data-id="${view}" data-step="${step}">${icon(symbol)}<span>${label}</span></button>`;
}
function tfTop(t, kind, d){
  const view = `${kind}:${t.id}`, next = tfNext(t, kind, d);
  // Round six (message 10): the head holds the status control, the one primary action (with Return beside Approve)
  // or who acts next, and no tags. The files waiting are said by the Approve button and the Files group head; the
  // lateness is in the Due date row.
  return `<div class="dk-top tq-top" data-tf-sec="top"><div class="dk-top-a">${tfStatusMenu(t, kind, d)}${tfPrimary(view, next)}${next ? '' : tfWaitLine(t, kind, d)}<span class="grow"></span>${tfMore(t, kind, d)}</div></div>`;
}

/* ---------- 4. Sections ---------- */
const TF_RICH = {B:'strong', STRONG:'strong', I:'em', EM:'em', U:'u', S:'s', STRIKE:'s', DEL:'s', P:'p', DIV:'p', BR:'br', UL:'ul', OL:'ol', LI:'li', A:'a', CODE:'code', BLOCKQUOTE:'blockquote', H3:'h3', H4:'h3'};
// The server cleans the description; it is rebuilt here from the same list so no stored HTML goes in as it is.
function tfRich(html){
  const doc = new DOMParser().parseFromString(`<body>${html || ''}</body>`, 'text/html');
  const walk = node => [...node.childNodes].map(n => {
    if(n.nodeType === 3) return esc(n.nodeValue);
    if(n.nodeType !== 1 || /^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|TEMPLATE|SVG|MATH)$/i.test(n.tagName)) return '';
    const tag = TF_RICH[n.tagName.toUpperCase()], inner = walk(n);
    if(!tag) return inner;
    if(tag === 'br') return '<br>';
    if(tag === 'a'){const href = n.getAttribute('href') || ''; return /^(https?:\/\/|mailto:)/i.test(href) ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : inner;}
    return `<${tag}>${inner}</${tag}>`;
  }).join('');
  return walk(doc.body);
}
const TF_ED = [['bold', '粗体', 'B'], ['italic', '斜体', 'I'], ['underline', '下划线', 'U'], ['insertUnorderedList', '项目符号', 'list'], ['insertOrderedList', '编号', 'ol'], ['link', '链接', 'link']];
function tfEditor(html, label, name=''){
  const glyph = g => g === 'list' ? icon('list') : g === 'link' ? icon('link') : g === 'ol' ? '<b class="tq-ed-g">1.</b>' : `<b class="tq-ed-g tq-ed-${g}">${g}</b>`;
  return `<div class="xt-ed tq-ed" data-tf-ed="${esc(name)}"><div class="xt-ed-bar" role="toolbar" aria-label="格式">${TF_ED.map(([cmd, l, g]) => `<button type="button" data-tf-cmd="${cmd}" aria-label="${l}" title="${l}">${glyph(g)}</button>`).join('')}</div><div class="xt-ed-body" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${esc(label)}" data-ph="${esc(tfT('写清楚要交什么、按什么做、参考什么。'))}">${tfRich(html)}</div></div>`;
}
function tfDescSection(t, kind, d){
  const view = `${kind}:${t.id}`;
  if(tf.editing === view){
    const due = String(kind === 'personal' ? t.due_at || '' : t.due_at || '').slice(0, 10);
    const html = d?.description_html || esc(t.description || '').replace(/\n/g, '<br>');
    return `<section class="detail-section tq-sec tq-edit" data-tf-sec="desc"><h3><span>编辑任务</span></h3><form class="tq-edit-f" data-tf-edit="${view}" novalidate><label class="field"><span>任务名称</span><input type="text" name="title" maxlength="${kind === 'personal' ? 120 : 160}" value="${esc(t.title)}" required></label><div class="field tq-f-due"><label for="tq-edit-due">截止日期</label>${tk6DateHtml(`id="tq-edit-due" name="due_at"${kind === 'personal' ? '' : ' required'}`, due)}</div><div class="field"><span class="tq-lbl">任务说明</span>${tfEditor(html, '任务说明')}</div><p class="sub-error" role="alert" hidden></p><div class="tq-pick-a"><button type="submit" class="button primary compact">保存</button><button type="button" class="button compact" data-action="view-tf-edit-cancel">取消</button></div></form></section>`;
  }
  if(kind === 'task' && tk6IsWbs(t)) return tk6StepsSection(t);
  // As in version 59, the description reads straight on from the status, without a heading; editing is in the More menu.
  const html = d?.description_html ? tfRich(d.description_html) : '';
  if(html) return `<div class="description xt-rich tq-desc" data-tf-sec="desc">${html}</div>`;
  if(t.description) return `<div class="description tq-desc" data-tf-sec="desc"><p>${esc(t.description)}</p></div>`;
  return d?.can_edit ? `<div class="description tq-desc is-empty" data-tf-sec="desc"><button type="button" class="text-button" data-action="view-tf-edit" data-id="${view}">${icon('edit')}<span>添加说明</span></button></div>` : '<span data-tf-sec="desc" hidden></span>';
}
// The plan node and the reference drawings are facts of the task (side column); a picker opens here, in the reading flow.
function tfLinkSection(t, kind, d){
  const view = `${kind}:${t.id}`, pid = d?.link?.project_id || (kind === 'personal' ? null : t.project_id);
  if(d && tf.linkOpen === view) return `<section class="detail-section tq-sec" data-tf-sec="link"><h3><span>${d.link ? '更改关联' : '关联到计划节点'}</span></h3>${tfLinkPicker(view, t, kind)}</section>`;
  if(d && tf.refOpen === view && pid) return `<section class="detail-section tq-sec" data-tf-sec="link"><h3><span>添加参考文件</span></h3>${tfRefPicker(view, pid, d.refs)}</section>`;
  return '<span data-tf-sec="link" hidden></span>';
}
function tfNodeFact(t, kind, d){
  const view = `${kind}:${t.id}`;
  if(!d) return null;
  const can = d.can_arrange;
  if(d.link) return ['计划节点', tfNodeChip(d.link, can)];
  return can ? ['计划节点', `<button type="button" class="text-button tq-fact-add" data-action="view-tf-link-edit" data-id="${view}">${icon('link')}<span>关联到计划节点</span></button>`] : null;
}
function tfRefFact(t, kind, d){
  const view = `${kind}:${t.id}`;
  if(!d) return null;
  const can = d.can_arrange, pid = d.link?.project_id || (kind === 'personal' ? null : t.project_id);
  const refs = d.refs.map(r => `<span class="chip tq-ref">${r.ref_kind === 'drawing' ? `<button type="button" class="tq-ref-b" data-action="drawing" data-id="${r.ref_id}" title="${esc(r.label)}">` : `<button type="button" class="tq-ref-b" data-file-open="${r.ref_id}" data-pid="${r.project_id}" data-version="${r.version || ''}" title="${esc(r.label)}">`}${icon(tfSymbol(r.label))}<span>${esc(r.label)}</span></button>${can ? `<button type="button" class="tq-ref-x" data-action="view-tf-ref-drop" data-id="${view}" data-ref="${r.id}" aria-label="移除参考" title="移除参考">${icon('close')}</button>` : ''}</span>`).join('');
  const add = can && pid ? `<button type="button" class="text-button tq-fact-add" data-action="view-tf-ref-open" data-id="${view}">${icon('plus')}<span>添加</span></button>` : '';
  return refs || add ? ['参考文件', `<div class="tq-chips">${refs}${add}</div>`] : null;
}
function tfFileRow(view, f, d){
  const {kind, id} = tfRef(view);
  const v = f.versions?.[0];
  if(tf.ask === `return:${f.id}`) return `<li class="dx tq-file is-ask"><form class="tq-return" data-tf-return="${view}" data-file="${f.id}" novalidate><label class="field"><span>退回原因（${esc(f.name)}）</span><textarea name="note" rows="2" maxlength="1000" required placeholder="写明要改什么"></textarea></label><p class="sub-error" role="alert" hidden></p><div class="tq-pick-a"><button type="submit" class="button primary compact">退回</button><button type="button" class="button compact" data-action="view-tf-ask" data-id="">取消</button></div></form></li>`;
  if(tf.ask === `delete:${f.id}`) return `<li class="dx tq-file is-ask"><span class="sub-ask">${icon('alert')}<span>删除「${esc(f.name)}」？删除后不能恢复。</span></span><button type="button" class="button compact danger" data-action="view-tf-file" data-id="${view}" data-file="${f.id}" data-step="delete">删除</button><button type="button" class="button compact" data-action="view-tf-ask" data-id="">取消</button></li>`;
  // With one file to decide or to replace, the head carries its action and the reason; the row does not repeat them.
  const fs = tfFileState(d), inHead = f.can_decide ? fs.decide.length === 1 : f.state === 'returned' && f.can_submit ? fs.fixes.length === 1 : false;
  const act = inHead ? '' : f.can_decide ? `<button type="button" class="button compact tq-ok" data-action="view-tf-decide" data-id="${view}" data-file="${f.id}" data-step="approve">${icon('check')}<span>同意</span></button><button type="button" class="button compact" data-action="view-tf-decide" data-id="${view}" data-file="${f.id}" data-step="return">退回</button>`
    : f.can_submit && f.state === 'returned' ? `<label class="button compact tq-up-v" title="上传修改后的新版本">${icon('upload')}<span>传新版本</span><input type="file" data-tf-upload="${view}" data-name="${esc(f.name)}"></label>`
    : '';
  const del = f.can_delete ? `<button type="button" class="cell-edit" data-action="view-tf-ask" data-id="delete:${f.id}" aria-label="删除文件" title="删除文件">${icon('trash')}</button>` : '';
  const preview = tfInline(f.name) ? `<a class="cell-edit" href="${tfUrl(kind, id, f, f.version, true)}" target="_blank" rel="noopener" aria-label="预览" title="预览">${icon('expand')}</a>` : '';
  const older = (f.versions || []).length > 1 ? `<details class="tq-vers"><summary><span>${f.versions.length} 个版本</span>${icon('chevron')}</summary><ol>${f.versions.map(x => `<li><a href="${tfUrl(kind, id, f, x.version)}" download="${esc(x.filename)}">v${x.version}</a><span>${esc(tfName(x.uploader_id))}</span>${tk6Ago(x.uploaded_at)}</li>`).join('')}</ol></details>` : '';
  const why = f.state === 'returned' && f.note ? `<p class="fp-returned">${icon('alert')}<span><span>${esc(tfName(f.decided_by))} 退回：</span><span>${esc(f.note)}</span></span></p>` : '';
  const who = f.state === 'approved' ? `${tfName(f.decided_by)} 通过` : f.state === 'submitted' ? `${tfName(v?.uploader_id ?? f.created_by)} 提交` : tfName(v?.uploader_id ?? f.created_by);
  // The time belongs to the current version: its approval or return, its submission, or its upload. A new version
  // of a returned file shows its own upload time, not the time the earlier version was returned.
  const at = ['approved', 'returned'].includes(f.state) ? f.decided_at || f.updated_at : f.state === 'submitted' ? f.submitted_at || v?.uploaded_at || f.updated_at : v?.uploaded_at || f.updated_at;
  return `<li class="dx tq-file" data-tf-file="${f.id}"><div class="dx-head"><span class="type file">${icon(tfSymbol(f.name))}</span><a class="doc-title tq-fn" href="${tfUrl(kind, id, f, f.version)}" download="${esc(f.name)}" title="${esc(`${f.name} · ${size(v?.size || 0)}`)}">${esc(f.name)}</a><span class="mono doc-key">v${f.version}</span><span class="tq-meta"><span>${esc(who)}</span>${tk6Ago(at)}</span><span class="tq-acts">${act}${preview}<a class="cell-edit" href="${tfUrl(kind, id, f, f.version)}" download="${esc(f.name)}" aria-label="下载" title="下载">${icon('download')}</a>${del}</span></div>${why}${older}</li>`;
}
function tfFilesSection(t, kind, d){
  const view = `${kind}:${t.id}`;
  if(!d) return `<section class="detail-section dx-section dk-files tq-sec" data-tf-sec="files"><h3><span>文件</span></h3><p class="tq-none">正在加载…</p></section>`;
  const busy = tf.busy.get(view) || [];
  const files = kind === 'personal' ? d.files.filter(f => f.comment_id == null) : tfFiles(d);
  const can = d.can_write;
  const input = `<input type="file" multiple data-tf-upload="${view}">`;
  const groups = kind === 'personal' ? [['', files]] : [
    ['派发附件', files.filter(f => f.state === 'brief')],
    ['等你审批', files.filter(f => f.can_decide)],
    ['草稿', files.filter(f => f.state === 'draft')],
    ['已退回', files.filter(f => f.state === 'returned')],
    ['等待审批', files.filter(f => f.state === 'submitted' && !f.can_decide)],
    ['审批通过', files.filter(f => f.state === 'approved')]];
  const mine = files.filter(f => f.state === 'draft' && f.can_submit);
  const list = groups.filter(([, l]) => l.length).map(([label, l]) => `${label ? `<h4 class="tq-gh"><span>${label}</span><b class="th-n">${l.length}</b></h4>` : ''}<ul class="dx-list tq-list">${l.map(f => tfFileRow(view, f, d)).join('')}</ul>`).join('');
  const sending = busy.length ? `<ul class="dx-list tq-list">${busy.map(b => `<li class="dx tq-file is-busy"><div class="dx-head"><span class="type file">${icon(tfSymbol(b.name))}</span><span class="doc-title">${esc(b.name)}</span><span class="tq-meta">${b.error ? `<span class="late">${esc(b.error)}</span>` : `<span>上传中 ${b.done}%</span>`}</span></div></li>`).join('')}</ul>` : '';
  // The head carries Submit for approval when it is the viewer's next step; it is not repeated here.
  const headSubmit = tfNext(t, kind, d)?.[0] === 'submit';
  // The Drafts group head counts them; the button alone sends them.
  const submit = mine.length && !headSubmit ? `<div class="dk-submit tq-submit-only"><button type="button" class="button compact" data-action="view-tf-submit" data-id="${view}">${icon('send')}<span>提交审批</span></button></div>` : '';
  const empty = !files.length && !busy.length;
  const hint = '任何格式，单个不超过 50 MB';
  const drop = empty ? (can ? `<label class="dk-drop">${input}<span class="dk-drop-i">${icon('upload')}</span><span class="dk-drop-t"><b>把文件拖到这里，或者选择文件</b><small>${hint}</small></span><span class="button dk-drop-b">${icon('upload')}<span>选择文件</span></span></label>` : '<p class="dx-none">没有文件。</p>') : '';
  const upload = !empty && can ? `<label class="button compact dk-up">${icon('upload')}<span>上传</span>${input}</label>` : '';
  const count = files.length ? `<b class="th-n">${files.length}</b>` : '';
  return `<section class="detail-section dx-section dk-files tq-sec" data-tf-sec="files" data-tf-drop="${view}"><h3><span>文件</span>${count}${upload}</h3>${drop}${list}${sending}${submit}</section>`;
}
function tfCommentHtml(view, c, d){
  const m = member(c.author_id), {kind, id} = tfRef(view);
  if(tf.ask === `comment:${c.id}`) return `<li class="th-item is-confirm"><span class="sub-ask">${icon('alert')}<span>删除这条评论？</span></span><button type="button" class="button compact danger" data-action="view-tf-cdel" data-id="${view}" data-comment="${c.id}">删除</button><button type="button" class="button compact" data-action="view-tf-ask" data-id="">取消</button></li>`;
  let body = esc(c.body);
  const names = c.mentions.map(mid => member(mid)).filter(Boolean).sort((a, b) => b.name.length - a.name.length);
  for(const p of names) body = body.split(`@${esc(p.name)}`).join(`<span class="mention">@${esc(p.name)}</span>`);
  const files = c.files.map(fid => d.files.find(f => f.id === fid)).filter(Boolean);
  const att = files.length ? `<ul class="tq-att">${files.map(f => `<li>${tfInline(f.name) && /\.(png|jpe?g|gif|webp)$/i.test(f.name) ? `<a class="tq-thumb" href="${tfUrl(kind, id, f, f.version, true)}" target="_blank" rel="noopener" title="${esc(f.name)}"><img src="${tfUrl(kind, id, f, f.version, true)}" alt="${esc(f.name)}" loading="lazy"></a>` : `<a class="chip tq-att-f" href="${tfUrl(kind, id, f, f.version)}" download="${esc(f.name)}" title="${esc(f.name)}">${icon(tfSymbol(f.name))}<span>${esc(f.name)}</span><small>${size(f.versions?.[0]?.size || 0)}</small></a>`}</li>`).join('')}</ul>` : '';
  return `<li class="th-item" data-comment="${c.id}"><span class="th-face">${m ? avatar(m) : '<span class="avatar" aria-hidden="true">?</span>'}</span><div class="th-main"><p class="th-head"><strong>${esc(tfName(c.author_id))}</strong>${tk6Ago(c.created_at)}${c.can_delete ? `<button type="button" class="cell-edit" data-action="view-tf-ask" data-id="comment:${c.id}" aria-label="删除评论" title="删除评论">${icon('trash')}</button>` : ''}</p>${c.body ? `<p class="th-text">${body.replace(/\n/g, '<br>')}</p>` : ''}${att}</div></li>`;
}
function tfTalkBody(view, d){
  if(!d) return '<p class="th-none">正在加载…</p>';
  if(!d.comments.length) return `<p class="th-none">${d.can_write ? '没有评论' : '没有评论'}</p>`;
  return `<ol class="th-list">${d.comments.map(c => tfCommentHtml(view, c, d)).join('')}</ol>`;
}
function tfPending(view, d){
  const pend = (d?.files || []).filter(f => f.state === 'attached' && f.comment_id == null && f.created_by === state.user.id);
  const busy = (tf.busy.get(`c:${view}`) || []);
  return pend.map(f => `<span class="chip tq-pend">${icon(tfSymbol(f.name))}<span title="${esc(f.name)}">${esc(f.name)}</span><button type="button" class="tq-ref-x" data-action="view-tf-file" data-id="${view}" data-file="${f.id}" data-step="drop" aria-label="移除附件" title="移除附件">${icon('close')}</button></span>`).join('')
    + busy.map(b => `<span class="chip tq-pend is-busy">${icon('clip')}<span>${esc(b.name)}</span><small>${b.error ? esc(b.error) : `${b.done}%`}</small></span>`).join('');
}
function tfTalkSection(t, kind, d){
  if(kind === 'personal') return '';
  const view = `${kind}:${t.id}`, draft = tf.talk.get(view) || '';
  const form = !d || d.can_write ? `<form class="th-form tq-form" data-tf-form="${view}" novalidate><div class="th-box"><textarea name="body" rows="2" maxlength="2000" placeholder="写评论，输入 @ 提到某人" aria-label="评论">${esc(draft)}</textarea><div class="tq-pends" data-tf-pends>${tfPending(view, d)}</div><div class="th-bar"><span class="th-tip"><kbd>Ctrl</kbd><kbd>Enter</kbd><span>发送</span></span><label class="button compact th-add" title="附件放进这条评论，单个不超过 50 MB">${icon('clip')}<span>附件</span><input type="file" multiple data-tf-attach="${view}"></label><button type="submit" class="button primary compact">发送</button></div><p class="sub-error" role="alert" hidden></p></div></form>` : '';
  const n = d?.comments.length ? `<b class="th-n">${d.comments.length}</b>` : '';
  return `<section class="detail-section th-sec th-talk tq-sec" data-tf-sec="talk" data-tf-drop-talk="${view}"><h3><span>评论</span>${n}</h3><div class="th-talk-body">${tfTalkBody(view, d)}</div>${form}</section>`;
}
const TF_EVENT = {status:'状态：{}', receive:'签收任务', reack:'要求重新签收', link:'关联计划节点', unlink:'取消关联计划节点', ref:'添加参考图纸 {}', unref:'移除参考图纸 {}',
  upload:'上传 {}', version:'上传新版本 {}', submit:'提交审批 {}', approved:'通过 {}', returned:'退回 {}', delete:'删除 {}', edit:'修改了 {}'};
function tfHistory(t, kind, d){
  const rows = [];
  if(kind === 'task'){
    rows.push({at:t.created_at, who:t.created_by, text:`派发给 ${tfName(t.assignee_id)}`});
    const req = (state.dispatch_requests || []).find(r => r.task_id === t.id);
    if(req){rows.push({at:req.created_at, who:req.requester_id, text:'提交跨组派发申请'}); if(req.decided_at) rows.push({at:req.decided_at, who:req.approver_id, text:'同意跨组派发'});}
    if(t.received_at && !(d?.events || []).some(e => e.what === 'receive')) rows.push({at:t.received_at, who:t.assignee_id, text:'签收任务'});
  }
  for(const e of d?.events || []){
    const text = TF_EVENT[e.what] || e.what;
    // Status and link: the parts are separate words so each one is translated.
    if(e.what === 'status'){const to = String(e.detail).split(' ').pop(); rows.push({at:e.created_at, who:e.actor_id, html:`<span>状态改为</span> <b>${esc(to)}</b>`}); continue;}
    if(e.what === 'link' && e.detail){const n = tfNode({project_id:d.link?.project_id ?? t.project_id, step_key:e.detail}); rows.push({at:e.created_at, who:e.actor_id, html:`<span>关联到</span> <b>${esc(n?.label || e.detail)}</b>`}); continue;}
    if(e.what === 'edit'){rows.push({at:e.created_at, who:e.actor_id, text:'修改了任务'}); continue;}
    rows.push({at:e.created_at, who:e.actor_id, text:text.includes('{}') ? text.replace('{}', e.detail) : text});
  }
  rows.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  if(!rows.length) return '<span data-tf-sec="hist" hidden></span>';
  const open = tf.histOpen === `${kind}:${t.id}`;
  return `<details class="detail-section dk-hist tq-sec" data-tf-sec="hist"${open ? ' open' : ''}><summary><span>记录</span><b class="th-n">${rows.length}</b>${icon('chevron')}</summary><ol class="fp-events">${rows.map(r => `<li><span class="fp-ev-d">${time(r.at)}</span><span class="fp-ev-w">${esc(tfName(r.who))}</span><span class="fp-ev-t">${r.html || esc(r.text)}</span></li>`).join('')}</ol></details>`;
}
// The last thing that happened to the task: its own change, a status, a file, a comment.
function tfUpdated(t, d){
  const all = [t.updated_at, ...(d?.events || []).map(e => e.created_at), ...(d?.comments || []).map(c => c.created_at), ...(d?.files || []).map(f => f.updated_at)].filter(Boolean).map(String);
  return all.sort().at(-1) || t.updated_at;
}
// Beside the date in the Due date row: how late, in red; or, within 7 days, the countdown on the soft amber chip.
function tfDueNote(t){
  const due = tk6Due(t);
  if(!due || t.status === 'done') return '';
  const left = tk6DaysLeft(String(due).slice(0, 10));
  if(tk6Late(t)) return `<span class="tq-late">逾期 ${-left} 天</span>`;
  return left >= 0 && left <= 7 ? `<span class="v6-chip is-soon">${left === 0 ? '今天' : left === 1 ? '明天' : `${left} 天后`}</span>` : '';
}
// The facts: where, who, the due date (as version 59), the plan node and references.
function tfFacts(t, kind, d){
  const when = tk6Ago(tfUpdated(t, d));
  const due = tk6Due(t), dueFact = ['截止日期', due ? `<span class="tq-due"><span>${esc(String(due).slice(0, 10))}</span>${tfDueNote(t)}</span>` : '<span class="tk6-none">没有截止日期</span>'];
  /* The main facts stay in view: project, assignee, due date, and the plan node or references once they are set.
     Who assigned it, the empty "link" and "add" rows, a cross-team approval and the update time fold under
     "More details" (the owner, 11 December 2026: "all those petty info here when we just need the main stuff"). */
  const node = tfNodeFact(t, kind, d), refs = tfRefFact(t, kind, d);
  const nodeSet = Boolean(d?.link), refsSet = Boolean(d?.refs?.length);
  const fold = rows => {
    const list = rows.filter(Boolean);
    return list.length ? `<details class="tq-more"><summary>${icon('chevron')}<span>更多信息</span></summary>${tk6Fields(list)}</details>` : '';
  };
  if(kind === 'personal') return tk6Fields([dueFact, nodeSet ? node : null]) + fold([nodeSet ? null : node, ['更新时间', when]]);
  const req = (state.dispatch_requests || []).find(r => r.task_id === t.id);
  return tk6Fields([
    ['所属项目', tk6Link('project', t.project_id)],
    ['负责人', tk6Link('member', t.assignee_id)],
    dueFact,
    nodeSet ? node : null,
    refsSet ? refs : null
  ]) + fold([
    ['派发人', tk6Link('member', t.created_by)],
    nodeSet ? null : node,
    refsSet ? null : refs,
    req ? ['跨组审批', `<span class="tq-kv">${tk6Link('member', req.approver_id)}${req.decided_at ? `<span class="tk6-none">${esc(tfDay(req.decided_at))}</span>` : ''}</span>`] : null,
    ['更新时间', when]
  ]);
}
function tfTrack(t, kind){
  if(kind === 'task') return tk6Track(t, []);
  const done = t.status === 'done';
  const steps = [['待开始', true, ''], ['进行中', t.status !== 'pending', ''], ['已完成', done, done ? `<span>${esc(tk6ShortDay(t.updated_at))}</span>` : '']];
  const now = t.status === 'pending' ? 0 : t.status === 'progress' ? 1 : -1;
  return `<ol class="tk-steps is-side" aria-label="任务进度">${steps.map(([label, , sub], i) => {const ok = now < 0 || i < now; return `<li class="${ok ? 'is-done' : i === now ? 'is-now' : ''}"><i aria-hidden="true">${ok ? icon('check') : ''}</i><b>${label}</b><small>${sub}</small></li>`;}).join('')}</ol>`;
}
function tfMain(t, kind, d){return `${tfTop(t, kind, d)}${tfDescSection(t, kind, d)}${tfLinkSection(t, kind, d)}${tfFilesSection(t, kind, d)}${tfTalkSection(t, kind, d)}${tfHistory(t, kind, d)}`;}
// The status chain shows in the full window only; the side panel hides it (CSS), where the status button already says it
// (the owner, 11 December 2026: not needed on the side window, "i dont mean remove it everywhere").
function tfSide(t, kind, d){return `<div data-tf-sec="side">${tfTrack(t, kind)}${tfFacts(t, kind, d)}</div>`;}

/* ---------- 5. The window ---------- */
function tfShow(t, kind){
  if(!t) return;
  const view = `${kind}:${t.id}`, d = tf.detail.get(view), again = dialog.open && dialog.dataset.view === view;
  if(!again){tf.ask = ''; tf.linkOpen = ''; tf.refOpen = ''; tf.editing = ''; tf.refQuery = ''; tf.from = tf.fromNext || null;}
  tf.fromNext = null;
  openDialog(kind === 'task' ? tk6Title(t) : t.title, `<div class="dl tq-dl"><div class="dl-main">${tfMain(t, kind, d)}</div><aside class="dl-side" aria-label="详情">${tfSide(t, kind, d)}</aside></div>`, {wide:true});
  tk6Dress(t, kind);
  dialog.classList.add('tq-dialog');
  queueMicrotask(tfCrumb);   // after v60-tasks.js has drawn its own crumb
  tfLoad(kind, t.id);
}
// Opened from a step window: a crumb in the head goes back to that step.
function tfCrumb(){
  const from = tf.from, head = dialog.querySelector('.dialog-head');
  if(!from || !head || head.querySelector('.dialog-crumb')) return;
  const hit = tfStep(from.pid, from.key);
  head.insertAdjacentHTML('afterbegin', `<button type="button" class="dialog-crumb" data-action="view-tf-back" title="返回步骤" aria-label="返回步骤">${icon('back')}<span>${esc(hit?.step.label || '步骤')}</span></button>`);
}
tk6ShowTask = function(t){tfShow(t, 'task');};
tk6ShowPersonal = function(t){tfShow(t, 'personal');};
// Repaint the sections of the open window from the stored data; the comment being written stays as it is.
function tfPaint(view, force=false){
  if(!dialog.open || dialog.dataset.view !== view) return;
  const {kind, id} = tfRef(view), t = tfRow(kind, id), d = tf.detail.get(view);
  if(!t) return;
  const swap = (name, html) => {
    const el = dialog.querySelector(`[data-tf-sec="${name}"]`);
    if(!el) return;
    const tmp = document.createElement('div'); tmp.innerHTML = html;
    const next = tmp.firstElementChild;
    if(next) el.replaceWith(next); else el.remove();
  };
  swap('top', tfTop(t, kind, d));
  if(!dialog.querySelector('[data-tf-sec="desc"] form')) swap('desc', tfDescSection(t, kind, d) || '<span data-tf-sec="desc" hidden></span>');
  // A picker someone is using stays as it is when data arrives in the background.
  if(force || !((tf.linkOpen === view || tf.refOpen === view) && dialog.querySelector('[data-tf-sec="link"] :is(.tq-pick, .tq-refpick)'))) swap('link', tfLinkSection(t, kind, d));
  swap('files', tfFilesSection(t, kind, d));
  const talk = dialog.querySelector('[data-tf-sec="talk"]');
  if(talk && d){
    talk.querySelector('.th-talk-body').innerHTML = tfTalkBody(view, d);
    const pends = talk.querySelector('[data-tf-pends]'); if(pends) pends.innerHTML = tfPending(view, d);
    const head = talk.querySelector(':scope>h3');
    head.querySelector('.th-n')?.remove();
    if(d.comments.length) head.querySelector('span').insertAdjacentHTML('afterend', `<b class="th-n">${d.comments.length}</b>`);
  }
  swap('hist', tfHistory(t, kind, d));
  swap('side', tfSide(t, kind, d));
  if(window.I18N?.apply) try{I18N.apply(dialog);}catch{/* the observer translates it */}
}
// Every redraw of the window (new data from V2, a status change) keeps the place and reloads the extras.
async function tfReload(view){
  const {kind, id} = tfRef(view);
  await tk6Reload();
  await tfLoad(kind, id);
  tf.sumFor = null; tfSummary(true);
}
window.setInterval(() => {
  const view = dialog.open ? dialog.dataset.view || '' : '';
  if(/^(task|personal):/.test(view) && document.visibilityState === 'visible' && !tf.ask){const {kind, id} = tfRef(view); tfLoad(kind, id, true);}
}, 20000);

/* ---------- 6. Doing things ---------- */
async function tfStatus(view, status, button){
  const {kind, id} = tfRef(view);
  if(button) button.disabled = true;
  try{
    await api(`taskx/${kind}/${encodeURIComponent(id)}/status`, {method:'POST', body:{status}});
    todoBaseline = todoMap(state);
    await tfReload(view);
    showToast({receive:'已签收。', pending:'任务已改回待开始。', progress:'任务已开始。', done:'任务已完成。'}[status] || '任务状态已更新。');
  }catch(error){
    if(button?.isConnected) button.disabled = false;
    showToast(error.message, true);
  }
}
// The board, the table, the tick and Home change a status here too, so the history records it.
{
  deskSetTaskStatus = async function(kind, id, status){
    const personal = kind === 'personal', row = fromId(personal ? myPersonalTasks() : state.tasks, id);
    if(!row || row.status === status || !(personal || row.can_update)) return;
    const uid = state.user.id;
    await api(`taskx/${personal ? 'personal' : 'task'}/${encodeURIComponent(id)}/status`, {method:'POST', body:{status}});
    const next = await api('state');
    if(next.user.id !== uid || state?.user.id !== uid) return;
    state = next; render(); showToast('任务状态已更新。');
  };
  tk6Step = async function(ref, step, button){
    const {personal, id} = tk6Ref(ref);
    const status = {receive:'receive', start:'progress', reopen:'progress', finish:'done', back:'pending'}[step];
    if(status) return tfStatus(`${personal ? 'personal' : 'task'}:${id}`, status, button);
  };
}
async function tfUpload(view, list, {attach=false, key=view, version=false}={}){
  const {kind, id} = tfRef(view), d = tf.detail.get(view), limit = d?.file_limit || 50 * 1048576;
  const queue = [...list].map(file => ({file, name:file.name, done:0, error:file.size > limit ? `超过 ${Math.round(limit / 1048576)} MB` : file.size ? '' : '空文件'}));
  if(!queue.length) return;
  tf.busy.set(key, queue); tfPaint(view);
  let sent = 0;
  for(const item of queue){
    if(item.error) continue;
    try{
      await uploadRaw(`taskx/${kind}/${encodeURIComponent(id)}/files`, item.file, {query:attach ? 'attach=1' : '', onProgress:(loaded, total) => {item.done = Math.round(loaded / total * 100); tfPaint(view);}});
      item.done = 100; sent += 1;
    }catch(problem){item.error = problem.message;}
  }
  const failed = queue.filter(item => item.error);
  tf.busy.set(key, failed);
  await tfLoad(kind, id);
  if(failed.length) setTimeout(() => {tf.busy.delete(key); tfPaint(view);}, 6000); else tf.busy.delete(key);
  tfPaint(view);
  const fresh = version && sent ? tfFiles(tf.detail.get(view)).find(f => f.name === queue[0].name) : null;
  if(fresh) showToast(`已传 ${fresh.name} v${fresh.version}。提交以后 ${tfName(tfRow(kind, id)?.created_by)} 才看得到。`);
  else if(!attach && sent) showToast(failed.length ? `已上传 ${sent} 个文件。${failed.length} 个没有传上去。` : kind === 'personal' ? `已上传 ${sent} 个文件。` : `已上传 ${sent} 个文件。准备好以后提交审批。`, Boolean(failed.length));
  else if(failed.length) showToast(`${failed[0].name}：${failed[0].error}`, true);
  tf.sumFor = null; tfSummary(true);
}
async function tfFileStep(view, fid, step, button, note=''){
  const {kind, id} = tfRef(view);
  if(button) button.disabled = true;
  try{
    if(step === 'delete' || step === 'drop') await api(`taskx/${kind}/${encodeURIComponent(id)}/files/${fid}`, {method:'DELETE', body:{}});
    else await api(`taskx/${kind}/${encodeURIComponent(id)}/files/${fid}/${step}`, {method:'POST', body:{note}});
    tf.ask = '';
    // A returned file reopens a finished task: the work is not done while its file is being corrected.
    const t = tfRow(kind, id);
    let reopened = false;
    if(step === 'return' && kind === 'task' && t?.status === 'done' && t.can_update){
      try{await api(`taskx/task/${encodeURIComponent(id)}/status`, {method:'POST', body:{status:'progress'}}); reopened = true; await tk6Reload();}catch{/* the head still says the file was returned */}
    }
    await tfLoad(kind, id); tfPaint(view);
    if(step !== 'drop') showToast({submit:'已提交审批。', approve:'文件已通过。', return:reopened ? '文件已退回。任务改回进行中。' : '文件已退回。', delete:'文件已删除。'}[step]);
    tf.sumFor = null; tfSummary(true);
  }catch(error){
    if(button?.isConnected) button.disabled = false;
    showToast(error.message, true);
  }
}
/* Round six (message 10): approve or return through the shared confirmation box (v60.js v6ApproveBox). The box lists
   the file (or every file waiting for the viewer when the head's button covers several), previews it, shows the
   signature, takes the comment or the required reason; the files change state only when it is confirmed. */
function tfDecideBox(view, step, fid){
  const {kind, id} = tfRef(view), d = tf.detail.get(view);
  const waiting = tfFileState(d).decide;
  const list = fid == null ? waiting : waiting.filter(f => f.id === fid);
  if(!list.length){showToast('这个文件已经处理过了。', true); tfReload(view); return;}
  const files = list.map(f => {
    const v = f.versions?.[0];
    return {id:f.id, name:f.name, version:f.version, url:tfUrl(kind, id, f, f.version), preview:tfInline(f.name) ? tfUrl(kind, id, f, f.version, true) : '',
      meta:[`${tfName(v?.uploader_id ?? f.created_by)} 提交`, tfDay(f.submitted_at || v?.uploaded_at || f.updated_at)]};
  });
  return v6ApproveBox({mode:step === 'return' ? 'return' : 'approve', files, onConfirm:({ids, note}) => tfDecide(view, ids, step === 'return' ? 'return' : 'approve', note)});
}
async function tfDecide(view, ids, step, note){
  const {kind, id} = tfRef(view);
  let done = 0;
  try{
    for(const fid of ids){await api(`taskx/${kind}/${encodeURIComponent(id)}/files/${fid}/${step}`, {method:'POST', body:{note}}); done++;}
  }catch(error){
    // Some went through: show the window as it is now, keep the box open with the message.
    if(done){await tfLoad(kind, id); tfPaint(view);}
    throw error;
  }
  tf.ask = '';
  const t = tfRow(kind, id);
  let reopened = false;
  if(step === 'return' && kind === 'task' && t?.status === 'done' && t.can_update){
    try{await api(`taskx/task/${encodeURIComponent(id)}/status`, {method:'POST', body:{status:'progress'}}); reopened = true; await tk6Reload();}catch{/* the head still says the file was returned */}
  }
  await tfLoad(kind, id); tfPaint(view);
  const n = ids.length;
  showToast(step === 'return' ? (reopened ? (n > 1 ? `已退回 ${n} 个文件。任务改回进行中。` : '文件已退回。任务改回进行中。') : n > 1 ? `已退回 ${n} 个文件。` : '文件已退回。')
    : n > 1 ? `已通过 ${n} 个文件。` : '文件已通过。');
  tf.sumFor = null; tfSummary(true);
}
async function tfSubmitAll(view, button){
  const {kind, id} = tfRef(view), d = tf.detail.get(view);
  const mine = tfFiles(d).filter(f => f.state === 'draft' && f.can_submit);
  if(!mine.length) return;
  if(button) button.disabled = true;
  try{
    for(const f of mine) await api(`taskx/${kind}/${encodeURIComponent(id)}/files/${f.id}/submit`, {method:'POST', body:{note:''}});
    await tfLoad(kind, id); tfPaint(view);
    showToast(`已把 ${mine.length} 个文件交给 ${tfName(tfRow(kind, id)?.created_by)} 审批。`);
    tf.sumFor = null; tfSummary(true);
  }catch(error){
    if(button?.isConnected) button.disabled = false;
    showToast(error.message, true);
  }
}
async function tfLinkSave(view, clear=false){
  const {kind, id} = tfRef(view), t = tfRow(kind, id), draft = tf.linkDraft || {};
  const body = clear ? {} : {project_id:Number(draft.project_id || (kind === 'personal' ? 0 : t.project_id)) || null, step_key:draft.step_key || '', designer_id:draft.designer_id ? Number(draft.designer_id) : null, flow_id:draft.flow_id ? Number(draft.flow_id) : null};
  try{
    await api(`taskx/${kind}/${encodeURIComponent(id)}/link`, {method:'POST', body});
    tf.linkOpen = ''; tf.linkDraft = null;
    await tfLoad(kind, id); tfPaint(view, true);
    showToast(clear ? '已取消关联。' : '已关联到计划节点。');
    tf.sumFor = null; tfSummary(true);
  }catch(error){showToast(error.message, true);}
}
async function tfCommentSend(form){
  const view = form.dataset.tfForm, {kind, id} = tfRef(view), area = form.elements.body, error = form.querySelector('.sub-error');
  const body = area.value.trim(), d = tf.detail.get(view);
  const files = (d?.files || []).filter(f => f.state === 'attached' && f.comment_id == null && f.created_by === state.user.id).map(f => f.id);
  if(!body && !files.length){error.textContent = tfT('请先写点内容。'); error.hidden = false; area.focus(); return;}
  error.hidden = true;
  const people = (d?.people || []).map(mid => member(mid)).filter(Boolean);
  const mentions = people.filter(m => body.includes(`@${m.name}`)).map(m => m.id);
  const submit = form.querySelector('[type=submit]');
  submit.disabled = true;
  try{
    const out = await api(`taskx/${kind}/${encodeURIComponent(id)}/comments`, {method:'POST', body:{body, mentions, files}});
    tf.talk.delete(view); area.value = ''; tfGrow(area);
    await tfLoad(kind, id); tfPaint(view);
    dialog.querySelector(`[data-comment="${out.id}"]`)?.classList.add('is-new');
    dialog.querySelector(`[data-comment="${out.id}"]`)?.scrollIntoView({block:'nearest', behavior:'smooth'});
    showToast(out.mentions.length ? `评论已发送。已通知 ${tfList(out.mentions.map(tfName))}。` : '评论已发送。');
    tf.sumFor = null; tfSummary(true);
  }catch(problem){error.textContent = problem.message; error.hidden = false;}
  finally{if(submit.isConnected) submit.disabled = false;}
}
function tfGrow(area){area.style.height = 'auto'; area.style.height = `${Math.min(220, Math.max(56, area.scrollHeight + 2))}px`;}
async function tfEditSave(form){
  const view = form.dataset.tfEdit, {kind, id} = tfRef(view), error = form.querySelector('.sub-error');
  const title = form.elements.title.value.trim(), due = form.elements.due_at.value;
  const ed = form.querySelector('.xt-ed-body'), html = ed.innerHTML;
  if(!title){error.textContent = tfT('请填写任务名称。'); error.hidden = false; form.elements.title.focus(); return;}
  if(kind !== 'personal' && !due){error.textContent = tfT('请选择截止日期。'); error.hidden = false; form.elements.due_at.focus(); return;}
  const submit = form.querySelector('[type=submit]'); submit.disabled = true;
  try{
    await api(`taskx/${kind}/${encodeURIComponent(id)}`, {method:'PATCH', body:{title, due_at:due, description_html:html}});
    tf.editing = '';
    await tfReload(view);
    showToast('任务已保存。');
  }catch(problem){error.textContent = problem.message; error.hidden = false; submit.disabled = false;}
}

/* ---------- 7. Mentions (thread.js) ---------- */
function tfMentionClose(){tf.pop?.remove(); tf.pop = null;}
function tfMentionToken(area){const head = area.value.slice(0, area.selectionStart), hit = head.match(/@([^\s@]{0,20})$/); return hit ? {start:head.length - hit[0].length, query:hit[1]} : null;}
function tfMentionOpen(area){
  const view = area.closest('form').dataset.tfForm, d = tf.detail.get(view), token = tfMentionToken(area);
  if(!d || !token) return tfMentionClose();
  const people = d.people.map(mid => member(mid)).filter(m => m && m.id !== state.user.id && (!token.query || matches(token.query, m.name, m.team || ''))).slice(0, 8);
  if(!people.length) return tfMentionClose();
  tfMentionClose();
  const pop = document.createElement('div');
  pop.className = 'combo-pop th-pop';
  pop.innerHTML = `<p class="th-pop-head">提到谁</p><ul role="listbox">${people.map((m, i) => `<li role="option" data-mention="${m.id}"${i ? '' : ' class="active"'}>${avatar(m)}<span>${esc(m.name)}</span><small>${esc(m.team || roles[m.role]?.[0] || '')}</small></li>`).join('')}</ul>`;
  dialog.append(pop);
  const box = area.getBoundingClientRect(), up = box.bottom + pop.offsetHeight + 8 > innerHeight;
  pop.style.position = 'fixed';
  pop.style.left = `${Math.round(Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, box.left)))}px`;
  pop.style.top = `${Math.round(up ? box.top - pop.offsetHeight - 4 : box.bottom + 4)}px`;
  tf.pop = pop; pop.area = area;
}
function tfMentionPick(item){
  const area = tf.pop?.area, m = member(Number(item?.dataset.mention));
  if(!area || !m) return tfMentionClose();
  const token = tfMentionToken(area);
  if(token){
    const tail = area.value.slice(area.selectionStart), text = `@${m.name} `;
    area.value = area.value.slice(0, token.start) + text + tail;
    const caret = token.start + text.length;
    area.setSelectionRange(caret, caret);
    tf.talk.set(area.closest('form').dataset.tfForm, area.value);
  }
  tfMentionClose(); area.focus();
}
document.addEventListener('input', event => {
  const area = event.target.closest?.('.tq-form textarea');
  if(area){tf.talk.set(area.closest('form').dataset.tfForm, area.value); tfGrow(area); tfMentionOpen(area); return;}
  const q = event.target.closest?.('[data-tf-refq]');
  if(q){
    tf.refQuery = q.value;
    const view = q.dataset.tfRefq, {kind, id} = tfRef(view), t = tfRow(kind, id), d = tf.detail.get(view);
    const box = q.closest('.tq-refpick'), pid = d?.link?.project_id || t?.project_id;
    if(box && pid){const tmp = document.createElement('div'); tmp.innerHTML = tfRefPicker(view, pid, d.refs); box.querySelector('ul, .tq-note')?.replaceWith(tmp.firstElementChild.querySelector('ul, .tq-note'));}
  }
});
document.addEventListener('keydown', event => {
  const area = event.target.closest?.('.tq-form textarea');
  if(!area) return;
  if(tf.pop){
    const items = [...tf.pop.querySelectorAll('li')], at = items.findIndex(li => li.classList.contains('active'));
    if(event.key === 'ArrowDown' || event.key === 'ArrowUp'){event.preventDefault(); items[at]?.classList.remove('active'); items[(at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].classList.add('active'); return;}
    if(event.key === 'Enter' || event.key === 'Tab'){event.preventDefault(); event.stopPropagation(); return tfMentionPick(items[Math.max(0, at)]);}
    if(event.key === 'Escape'){event.preventDefault(); event.stopPropagation(); return tfMentionClose();}
  }
  if(event.key === 'Enter' && (event.metaKey || event.ctrlKey)){event.preventDefault(); area.closest('form').requestSubmit();}
}, true);
document.addEventListener('mousedown', event => {
  const item = event.target.closest?.('.th-pop li[data-mention]');
  if(item && tf.pop){event.preventDefault(); return tfMentionPick(item);}
  if(tf.pop && !event.target.closest?.('.tq-form textarea')) tfMentionClose();
}, true);

/* ---------- 8. Events ---------- */
document.addEventListener('submit', event => {
  const form = event.target;
  if(form.matches?.('.tq-form')){event.preventDefault(); event.stopImmediatePropagation(); tfCommentSend(form); return;}
  if(form.matches?.('.tq-edit-f')){event.preventDefault(); event.stopImmediatePropagation(); tfEditSave(form); return;}
  if(form.matches?.('.tq-return')){
    event.preventDefault(); event.stopImmediatePropagation();
    const note = form.elements.note.value.trim(), error = form.querySelector('.sub-error');
    if(!note){error.textContent = tfT('请写明退回原因。'); error.hidden = false; form.elements.note.focus(); return;}
    tfFileStep(form.dataset.tfReturn, Number(form.dataset.file), 'return', form.querySelector('[type=submit]'), note);
  }
}, true);
document.addEventListener('change', event => {
  const up = event.target.closest?.('[data-tf-upload]');
  if(up){
    // A new version of a returned file keeps that file's name, so the server files it as its next version.
    const name = up.dataset.name, files = [...up.files].map(f => name ? new File([f], name, {type:f.type, lastModified:f.lastModified}) : f);
    up.value = ''; tfUpload(up.dataset.tfUpload, name ? files.slice(0, 1) : files, {version:Boolean(name)}); return;
  }
  const att = event.target.closest?.('[data-tf-attach]');
  if(att){const files = [...att.files]; att.value = ''; tfUpload(att.dataset.tfAttach, files, {attach:true, key:`c:${att.dataset.tfAttach}`}); return;}
  const pick = event.target.closest?.('[data-tf-link]');
  if(pick){
    const field = pick.dataset.tfLink, draft = tf.linkDraft || (tf.linkDraft = {});
    draft[field] = pick.value;
    if(field === 'project_id'){draft.step_key = ''; draft.designer_id = ''; draft.flow_id = '';}
    if(field === 'step_key'){draft.designer_id = ''; draft.flow_id = '';}
    if(field === 'designer_id') draft.flow_id = '';
    const box = pick.closest('.tq-pick'), view = box.dataset.tfPick, {kind, id} = tfRef(view);
    const tmp = document.createElement('div'); tmp.innerHTML = tfLinkPicker(view, tfRow(kind, id), kind);
    box.replaceWith(tmp.firstElementChild);
    dialog.querySelector(`[data-tf-link="${field}"]`)?.focus();
  }
});
const tfDropBox = el => el?.closest?.('[data-tf-drop], [data-tf-drop-talk]');
document.addEventListener('dragover', event => {
  const box = tfDropBox(event.target);
  if(!box || !event.dataTransfer?.types?.includes('Files') || !box.querySelector('input[type=file]')) return;
  event.preventDefault(); box.classList.add('is-drop');
});
document.addEventListener('dragleave', event => {const box = tfDropBox(event.target); if(box && !box.contains(event.relatedTarget)) box.classList.remove('is-drop');});
document.addEventListener('drop', event => {
  const box = tfDropBox(event.target);
  if(!box || !event.dataTransfer?.files?.length || !box.querySelector('input[type=file]')) return;
  event.preventDefault(); box.classList.remove('is-drop');
  if(box.dataset.tfDrop) tfUpload(box.dataset.tfDrop, event.dataTransfer.files);
  else tfUpload(box.dataset.tfDropTalk, event.dataTransfer.files, {attach:true, key:`c:${box.dataset.tfDropTalk}`});
});
document.addEventListener('toggle', event => {
  const hist = event.target.closest?.('[data-tf-sec="hist"]');
  if(hist) tf.histOpen = hist.open ? dialog.dataset.view : '';
}, true);
// Rich text commands: the selection stays in the editor.
document.addEventListener('mousedown', event => {
  const b = event.target.closest?.('[data-tf-cmd]');
  if(!b) return;
  event.preventDefault();
  const cmd = b.dataset.tfCmd, body = b.closest('.xt-ed').querySelector('.xt-ed-body');
  body.focus();
  if(cmd === 'link'){
    const url = window.prompt(tfT('链接地址'), 'https://');
    if(url && /^(https?:\/\/|mailto:)/i.test(url.trim())) document.execCommand('createLink', false, url.trim());
  }else document.execCommand(cmd, false, null);
  body.dispatchEvent(new Event('input', {bubbles:true}));
});
{
  const before = v60Action;
  v60Action = function(button, action, id){
    if(!action.startsWith('tf-')) return before(button, action, id);
    const name = action.slice(3), view = id;
    const close = () => button.closest('details')?.removeAttribute('open');
    switch(name){
      case 'status': close(); tfStatus(view, button.dataset.step, button); return true;
      case 'next': {
        const step = button.dataset.step;
        if(step === 'submit') tfSubmitAll(view, button);
        else if(step === 'step'){
          const {kind, id: rid} = tfRef(view), t = tfRow(kind, rid);
          tk6CloseNow();
          if(t && typeof window.pp6OpenStep === 'function') window.pp6OpenStep(t.project_id, t.assignee_id, button.dataset.key, null);
        }
        else if(step === 'review' || step === 'newver') dialog.querySelector('[data-tf-sec="files"]')?.scrollIntoView({block:'start', behavior:'smooth'});
        else tfStatus(view, step, button);
        return true;
      }
      case 'reack': close(); (async () => {
        const {kind, id: rid} = tfRef(view);
        try{await api(`taskx/${kind}/${encodeURIComponent(rid)}/reack`, {method:'POST', body:{}}); await tfReload(view); showToast(`已请 ${tfName(tfRow(kind, rid)?.assignee_id)} 重新签收`);}
        catch(error){showToast(error.message, true);}
      })(); return true;
      case 'edit': close(); tf.editing = view || dialog.dataset.view; tfPaint(tf.editing); dialog.querySelector('.tq-edit-f input[name=title]')?.focus(); return true;
      case 'edit-cancel': tf.editing = ''; tfPaint(dialog.dataset.view); return true;
      case 'link-edit': {
        const v = dialog.dataset.view, d = tf.detail.get(v);
        tf.linkOpen = v; tf.linkDraft = d?.link ? {project_id:String(d.link.project_id), step_key:d.link.step_key, designer_id:d.link.designer_id == null ? '' : String(d.link.designer_id), flow_id:d.link.flow_id == null ? '' : String(d.link.flow_id)} : {};
        const {kind, id: rid} = tfRef(v), t = tfRow(kind, rid);
        if(kind === 'task' && !d?.link){
          // A new link starts from the assignee's current step.
          const cur = typeof v6ModelPerson === 'function' ? v6ModelPerson(t.project_id, t.assignee_id)?.current?.step : null;
          if(cur){tf.linkDraft.step_key = cur.key; if(cur.people?.some(x => x.id === t.assignee_id)) tf.linkDraft.designer_id = String(t.assignee_id);}
        }
        const el = dialog.querySelector('[data-tf-sec="link"]');
        if(el){const tmp = document.createElement('div'); tmp.innerHTML = tfLinkSection(t, kind, d); el.replaceWith(tmp.firstElementChild);}
        dialog.querySelector('.tq-pick select')?.focus();
        return true;
      }
      case 'link-cancel': tf.linkOpen = ''; tf.linkDraft = null; tfPaint(dialog.dataset.view, true); return true;
      case 'link-save': tfLinkSave(view); return true;
      case 'unlink': tfLinkSave(view, true); return true;
      case 'node': {
        const [pid, who, key, flow] = String(id).split(':');
        tk6CloseNow();
        if(typeof window.pp6OpenStep === 'function') window.pp6OpenStep(Number(pid), who === '' ? null : Number(who), key, flow === '' ? null : Number(flow));
        return true;
      }
      case 'back': {
        const from = tf.from; tf.from = null;
        tk6CloseNow();
        if(from && typeof window.pp6OpenStep === 'function') window.pp6OpenStep(from.pid, from.owner, from.key, from.flow);
        return true;
      }
      case 'ref-open': tf.refOpen = view; tf.refQuery = ''; tfPaint(view, true); dialog.querySelector('[data-tf-refq]')?.focus(); return true;
      case 'ref-close': tf.refOpen = ''; tfPaint(dialog.dataset.view, true); return true;
      case 'ref-add': {
        const [refKind, refId, version] = button.dataset.ref.split(':'), {kind, id: rid} = tfRef(view), t = tfRow(kind, rid), d = tf.detail.get(view);
        const pid = d?.link?.project_id || t.project_id;
        button.disabled = true;
        api(`taskx/${kind}/${encodeURIComponent(rid)}/refs`, {method:'POST', body:{ref_kind:refKind, ref_id:Number(refId), version:version ? Number(version) : null, project_id:pid}})
          .then(() => tfLoad(kind, rid)).then(() => {tfPaint(view, true); dialog.querySelector('[data-tf-refq]')?.focus();}).catch(error => {button.disabled = false; showToast(error.message, true);});
        return true;
      }
      case 'ref-drop': {
        const {kind, id: rid} = tfRef(view);
        api(`taskx/${kind}/${encodeURIComponent(rid)}/refs/${button.dataset.ref}`, {method:'DELETE', body:{}}).then(() => tfLoad(kind, rid)).then(() => tfPaint(view, true)).catch(error => showToast(error.message, true));
        return true;
      }
      case 'ask': {
        tf.ask = id || ''; tfPaint(dialog.dataset.view);
        const form = dialog.querySelector('.tq-return');
        if(form){form.scrollIntoView({block:'center', behavior:tk6Reduced() ? 'auto' : 'smooth'}); form.querySelector('textarea')?.focus({preventScroll:true});}
        return true;
      }
      case 'file': tfFileStep(view, Number(button.dataset.file), button.dataset.step, button); return true;
      case 'decide': tfDecideBox(view, button.dataset.step, button.dataset.file ? Number(button.dataset.file) : null); return true;
      case 'submit': tfSubmitAll(view, button); return true;
      case 'cdel': {
        const {kind, id: rid} = tfRef(view);
        api(`taskx/${kind}/${encodeURIComponent(rid)}/comments/${button.dataset.comment}`, {method:'DELETE', body:{}}).then(() => {tf.ask = ''; return tfLoad(kind, rid);}).then(() => {tfPaint(view); showToast('评论已删除。');}).catch(error => showToast(error.message, true));
        return true;
      }
      case 'open': window.tk6OpenTask(id); return true;
      default: return false;
    }
  };
}

/* ---------- 9. The step window lists its linked tasks (until the project page draws its own) ---------- */
function tfStepTasksHtml(pid, owner, key, flow){
  const list = window.tk6StepTasks(pid, key, owner, flow);
  if(!list.length) return '';
  const glyph = t => v6Glyph(t.status === 'done' ? 'done' : tk6Late(t) ? 'late' : t.status === 'progress' ? 'progress' : 'idle');
  const row = t => `<li class="tq-st${t.status === 'done' ? ' is-done' : ''}">${glyph(t)}<button type="button" class="tq-st-n" data-action="view-tf-open" data-id="${t.ref}" title="${esc(tk6Title(t))}">${esc(tk6Title(t))}</button><span class="tq-st-w">${t.kind === 'personal' ? '<span class="tq-st-own">临时任务</span>' : tk6Who(t.assignee_id)}</span><span class="tq-st-d">${t.status === 'done' ? '<span class="tq-st-own">已完成</span>' : tk6DueLabel(t)}</span></li>`;
  return `<section class="detail-section tq-steptasks" data-tf-steptasks><h3><span>关联任务</span><b class="th-n">${list.length}</b></h3><ul class="tq-st-list">${list.map(row).join('')}</ul></section>`;
}
function tfStepInject(){
  const panel = document.getElementById('pp6-panel');
  if(!panel?.open || typeof pp6 === 'undefined' || !pp6.step || panel.querySelector('[data-step-tasks]')) return;
  const s = pp6.step, html = tfStepTasksHtml(s.pid, s.owner, s.key, s.flow);
  panel.querySelector('[data-tf-steptasks]')?.remove();
  if(!html) return;
  const main = panel.querySelector('.dl-main') || panel.querySelector('.dialog-body');
  const anchor = main?.querySelector('.fp-notes-sec, .th-talk, .dk-hist, [class*="notes"]');
  if(anchor) anchor.insertAdjacentHTML('beforebegin', html); else main?.insertAdjacentHTML('beforeend', html);
}
if(typeof pp6Paint === 'function'){
  const paintBefore = pp6Paint;
  pp6Paint = function(){const out = paintBefore.apply(this, arguments); try{tfStepInject();}catch{/* the step window is the project page's */} return out;};
}
document.addEventListener('click', event => {
  const b = event.target.closest?.('#pp6-panel [data-action="view-tf-open"]');
  if(!b) return;
  event.preventDefault(); event.stopPropagation();
  window.tk6OpenTask(b.dataset.id);
}, true);

/* ---------- 10. The assign form: plan node, reference drawings, rich text, attachments ---------- */
function tfFormNode(pid){
  const m = pid ? tfModel(pid) : null;
  if(!m?.phases?.length) return `<p class="tq-note">${pid ? '这个项目还没有设计步骤。' : '先选项目。'}</p>`;
  return `<div class="tq-pick-f"><label class="field tq-f"><span>关联步骤</span><select data-tff="step"><option value="">不关联</option>${m.phases.map(ph => `<optgroup label="${esc(ph.title)}">${ph.steps.map(s => option(s.key, `${tfT(s.label)} · ${tfT(v6StateName(s.state))}`, '')).join('')}</optgroup>`).join('')}</select></label><label class="field tq-f"><span>谁的步骤</span><select data-tff="who"><option value="auto">负责人本人的</option><option value="">不指定</option></select></label></div>`;
}
function tfFormBuild(form){
  if(form.dataset.tfx) return;
  form.dataset.tfx = '1';
  tf.form = form; tf.formFiles = []; tf.formRefs = [];
  const pid = () => Number(form.elements.project_id?.value || form.dataset.project || 0);
  const layout = form.querySelector('.dispatch-detail') || form.querySelector('.dialog-body');
  const grid = form.querySelector('.form-grid');
  // What and when come first, then the plan node, then the people. The name and date typed here fill every
  // task the form creates (V2's own fields per person and for a shared task); a field changed by hand keeps its value.
  /* Version 59's assign form: one name, one due date and one description for everyone chosen (V2's per-person
     fields are filled from them); "为每位负责人单独填写名称和截止日期" shows one compact row per person (name, title,
     date) for the exceptions. V2's choice between separate tasks and one shared task is not shown: both create one
     task per person, and the per-person rows cover the difference. The start status is a small choice at the foot. */
  const max = form.querySelector('input[name^="due_at"]')?.getAttribute('max') || '';
  const today = tk6DayOf(todayDate()), toFriday = (5 - today.getDay() + 7) % 7;
  const quick = [['明天', 1], ['本周五', toFriday || 7], ['一周后', 7], ['两周后', 14]].filter(([, n], i, list) => list.findIndex(([, m]) => m === n) === i)
    .map(([label, n]) => {const value = tk6DayKey(tk6AddDays(today, n)); return `<button type="button" data-tff-quick="${value}"${max && value > max ? ' disabled' : ''}>${label}</button>`;}).join('');
  const what = `<div class="tq-what"><label class="field tq-what-t"><span>任务名称 <b class="tq-req" aria-hidden="true">*</b></span><input type="text" data-tff-title maxlength="160" autocomplete="off" required placeholder="要交什么，比如：屋顶图核对物料清单"></label><div class="field tq-what-d"><label for="tq-due">截止日期 <b class="tq-req" aria-hidden="true">*</b></label>${tk6DateHtml('id="tq-due" data-tff-due required', '', max)}<div class="due-quick" role="group" aria-label="快速选择">${quick}</div></div><div class="field tq-what-x"><span class="tq-lbl">任务说明</span><textarea data-tff-desc hidden></textarea></div></div>`;
  grid?.insertAdjacentHTML('afterend', `${what}<fieldset class="field tq-ffield" data-tff-node><legend>计划节点</legend><div data-tff-nodebox>${tfFormNode(pid())}</div></fieldset>`);
  form.classList.add('tq-form6');
  // Round six: each person in the picker carries the shared team-coloured avatar, as everywhere a person appears.
  for(const label of form.querySelectorAll('label.report-person')){
    const m = member(Number(label.querySelector('input')?.value));
    if(m && !label.querySelector('.avatar')) label.querySelector('input')?.insertAdjacentHTML('afterend', avatar(m));
  }
  // V2's start status as version 59's small two-way choice at the foot; the select stays the field that is sent.
  const statusSel = form.elements.status;
  statusSel?.closest('.field')?.classList.add('tq-v2-status');
  // V2's mode radio stays on "分别派发" (one task each); per-person rows open with the split box.
  const individual = form.querySelector('input[name="dispatch_mode"][value="individual"]');
  if(individual && !individual.checked){individual.checked = true; individual.dispatchEvent(new Event('change', {bubbles:true}));}
  form.querySelector('[data-personal]')?.insertAdjacentHTML('beforebegin', `<label class="tf-split tq-split"><input type="checkbox" data-tff-split><span>为每位负责人单独填写名称和截止日期</span></label>`);
  // Dates read 2026-12-18 whatever the computer's locale (version 59's dk-dwrap: the text over the date input).
  // Every date of the form, the per-person rows included, is version 59's typed date with its calendar button.
  const showDate = () => {
    for(const input of form.querySelectorAll('[data-person] input[type=date]:not([data-tk6-pick])')){tk6DateBox(input); input.placeholder = '年-月-日';}
  };
  const fill = () => {
    const title = form.querySelector('[data-tff-title]').value, due = form.querySelector('[data-tff-due]').value;
    for(const [sel, value] of [['input[name^="title"]', title], ['input[name^="due_at"]', due]]) for(const el of form.querySelectorAll(sel)){
      if(el.closest('.tq-what') || el.value && el.dataset.tffSynced !== '1') continue;
      el.value = value; el.dataset.tffSynced = '1';
    }
    const text = form.querySelector('[data-tff-desc]').value;
    for(const el of form.querySelectorAll('textarea[name^="description"]')) el.value = text;
    showDate();
  };
  form.addEventListener('input', event => {
    if(event.target.matches('[data-tff-title],[data-tff-due],[data-tff-desc]')) return fill();
    if(event.target.matches('input[name^="title"],input[name^="due_at"]')){delete event.target.dataset.tffSynced; showDate();}
  });
  form.addEventListener('change', event => {
    if(event.target.matches('[data-tff-due]')) fill();
    if(event.target.matches('[data-tff-split]')) form.classList.toggle('is-split', event.target.checked);
    if(event.target.matches('[data-tff-start]') && statusSel){statusSel.value = event.target.value; statusSel.dispatchEvent(new Event('change', {bubbles:true}));}
  });
  form.addEventListener('click', event => {
    const q = event.target.closest('[data-tff-quick]');
    if(q){const input = form.querySelector('[data-tff-due]'); input.value = q.dataset.tffQuick; input.dispatchEvent(new Event('input', {bubbles:true})); input.dispatchEvent(new Event('change', {bubbles:true}));}
  });
  form.querySelector('[data-tff-title]').addEventListener('keydown', event => {if(event.key === 'Enter') event.preventDefault();});
  const start = statusSel ? `<fieldset class="field pick2 tq-start"><legend>派发后</legend><div class="pick2-row">${[['progress', '立即开始'], ['pending', '稍后开始']].map(([value, label]) => `<label><input type="radio" name="tq_start" data-tff-start value="${value}"${statusSel.value === value ? ' checked' : ''}><span>${label}</span></label>`).join('')}</div></fieldset>` : '';
  layout?.insertAdjacentHTML('beforeend', `<div class="tq-fextra">${start}<fieldset class="field xt-refs tq-ffield"><legend>参考图纸</legend><div class="tq-chips" data-tff-refs></div><div data-tff-refpick></div></fieldset><fieldset class="field xt-files tq-ffield"><legend>附件</legend><label class="xt-drop">${icon('upload')}<span class="xt-drop-t"><b>把文件拖到这里，或点击选择</b><small>任何格式，单个不超过 50 MB。派发以后附在每一条任务上。</small></span><input type="file" multiple data-tff-file aria-label="选择附件"></label><ul class="xt-file-list" data-tff-filelist hidden></ul></fieldset></div>`);
  const paintRefs = () => {
    const box = form.querySelector('[data-tff-refs]'), pick = form.querySelector('[data-tff-refpick]'), p = pid();
    box.innerHTML = tf.formRefs.map((r, i) => `<span class="chip tq-ref"><span class="tq-ref-b">${icon(tfSymbol(r.label))}<span>${esc(r.label)}</span></span><button type="button" class="tq-ref-x" data-tff-refx="${i}" aria-label="移除参考" title="移除参考">${icon('close')}</button></span>`).join('');
    const source = p ? tfRefSource(p).filter(r => !tf.formRefs.some(x => x.ref_kind === r.ref_kind && x.ref_id === r.ref_id)) : [];
    const q = (form.querySelector('[data-tff-refq]')?.value || '').trim().toLowerCase();
    const list = source.filter(r => !q || r.label.toLowerCase().includes(q)).slice(0, 12);
    const toggle = p && source.length && !form.dataset.refOpen ? `<button type="button" class="button compact tq-add" data-tff-refopen>${icon('plus')}<span>选图纸</span></button>` : '';
    box.insertAdjacentHTML('beforeend', toggle);
    // Before a project is chosen the plan node already says "choose a project first"; the references wait unseen.
    box.closest('fieldset').hidden = !p;
    pick.innerHTML = !p ? '' : !source.length && !tf.formRefs.length ? '<p class="tq-note">这个项目还没有可以参考的文件。</p>'
      : !form.dataset.refOpen ? ''
      : `<div class="tq-refpick"><label class="search">${icon('search')}<input type="search" data-tff-refq value="${esc(q)}" placeholder="搜索文件名" aria-label="搜索文件名" autocomplete="off"></label>${list.length ? `<ul>${list.map(r => `<li><button type="button" class="tq-ref-o" data-tff-ref="${r.ref_kind}:${r.ref_id}:${r.version || ''}"><span class="type file">${icon(tfSymbol(r.label))}</span><span class="tq-ref-n" title="${esc(r.label)}">${esc(r.label)}</span><small>${esc(r.sub)}</small>${icon('plus')}</button></li>`).join('')}</ul>` : '<p class="tq-note">没有匹配的文件。</p>'}<div class="tq-pick-a"><button type="button" class="button compact" data-tff-refdone>关闭</button></div></div>`;
    if(q){const input = pick.querySelector('[data-tff-refq]'); input.focus(); input.setSelectionRange(q.length, q.length);}
  };
  const paintFiles = () => {
    const list = form.querySelector('[data-tff-filelist]');
    list.hidden = !tf.formFiles.length;
    list.innerHTML = tf.formFiles.map((f, i) => `<li><span class="type file">${icon(tfSymbol(f.name))}</span><span class="tq-ref-n" title="${esc(f.name)}">${esc(f.name)}</span><small>${size(f.size)}</small><button type="button" class="cell-edit" data-tff-filex="${i}" aria-label="移除" title="移除">${icon('close')}</button></li>`).join('');
  };
  const paintWho = () => {
    const sel = form.querySelector('[data-tff="who"]'), step = form.querySelector('[data-tff="step"]')?.value, hit = step ? tfStep(pid(), step) : null;
    if(!sel) return;
    const keep = sel.value;
    sel.innerHTML = `<option value="auto">负责人本人的</option><option value="">不指定</option>${(hit?.step.people || []).filter(x => x.id).map(x => option(x.id, tfName(x.id), '')).join('')}`;
    sel.value = [...sel.options].some(o => o.value === keep) ? keep : 'auto';
    sel.disabled = !step;
  };
  paintRefs(); paintWho();
  form.addEventListener('change', event => {
    if(event.target.name === 'project_id'){form.querySelector('[data-tff-nodebox]').innerHTML = tfFormNode(pid()); tf.formRefs = []; delete form.dataset.refOpen; paintRefs(); paintWho();}
    if(event.target.matches('[data-tff="step"]')) paintWho();
    if(event.target.matches('[data-tff-file]')){tf.formFiles.push(...event.target.files); event.target.value = ''; paintFiles();}
  });
  form.addEventListener('input', event => {if(event.target.matches('[data-tff-refq]')) paintRefs();});
  form.addEventListener('click', event => {
    if(event.target.closest('[data-tff-refopen]')){form.dataset.refOpen = '1'; paintRefs(); form.querySelector('[data-tff-refq]')?.focus(); return;}
    if(event.target.closest('[data-tff-refdone]')){delete form.dataset.refOpen; paintRefs(); return;}
    const add = event.target.closest('[data-tff-ref]');
    if(add){const [k, i, v] = add.dataset.tffRef.split(':'), r = tfRefSource(pid()).find(x => x.ref_kind === k && x.ref_id === Number(i)); if(r) tf.formRefs.push({...r, version:v ? Number(v) : null}); paintRefs(); return;}
    const rx = event.target.closest('[data-tff-refx]');
    if(rx){tf.formRefs.splice(Number(rx.dataset.tffRefx), 1); paintRefs(); return;}
    const fx = event.target.closest('[data-tff-filex]');
    if(fx){tf.formFiles.splice(Number(fx.dataset.tffFilex), 1); paintFiles();}
  });
  const drop = form.querySelector('.xt-drop');
  drop.addEventListener('dragover', event => {if(event.dataTransfer?.types?.includes('Files')){event.preventDefault(); drop.classList.add('is-drop');}});
  drop.addEventListener('dragleave', () => drop.classList.remove('is-drop'));
  drop.addEventListener('drop', event => {event.preventDefault(); drop.classList.remove('is-drop'); tf.formFiles.push(...event.dataTransfer.files); paintFiles();});
  // Rich text for every description field, the per-person ones included (they appear as people are ticked).
  const enrich = () => {
    for(const area of form.querySelectorAll('textarea[data-tff-desc]:not([data-tfx])')){
      area.dataset.tfx = '1';
      const holder = document.createElement('div');
      holder.innerHTML = tfEditor(area.value ? esc(area.value).replace(/\n/g, '<br>') : '', '任务说明', 'shared');
      const ed = holder.firstElementChild;
      area.hidden = true;
      area.removeAttribute('maxlength');
      area.before(ed);
      ed.querySelector('.xt-ed-body').addEventListener('input', event => {area.value = event.currentTarget.innerText.trim().slice(0, 4000); area.dispatchEvent(new Event('input', {bubbles:true}));});
    }
  };
  // A disabled Assign button says why, beside it in the footer (V2 enables it once someone is chosen).
  const submit = form.querySelector('footer [type=submit], .dialog-actions [type=submit]');
  const why = () => {
    if(!submit) return;
    let note = submit.parentElement.querySelector('.tq-why');
    if(!note){note = document.createElement('span'); note.className = 'tq-why'; note.setAttribute('aria-live', 'polite'); submit.parentElement.prepend(note);}
    const text = submit.disabled ? (pid() ? '至少选一位负责人，才能派发' : '先选项目和负责人，才能派发') : '';
    if(note.textContent !== text) note.textContent = text;
  };
  if(submit) new MutationObserver(why).observe(submit, {attributes:true, attributeFilter:['disabled']});
  form.addEventListener('change', why);
  enrich(); fill(); why();
  new MutationObserver(() => {enrich(); fill();}).observe(form, {childList:true, subtree:true});
  queueMicrotask(() => form.querySelector('[data-tff-title]')?.focus({preventScroll:true}));
}
function tfFormExtras(form){
  const html = {};
  for(const ed of form.querySelectorAll('[data-tf-ed]')){const body = ed.querySelector('.xt-ed-body'); if(body && body.innerText.trim()) html[ed.dataset.tfEd] = body.innerHTML;}
  return {step:form.querySelector('[data-tff="step"]')?.value || '', who:form.querySelector('[data-tff="who"]')?.value ?? 'auto', html, refs:[...(tf.formRefs || [])], files:[...(tf.formFiles || [])]};
}
async function tfApplyExtras(extras, body, out){
  const pid = Number(body.project_id), routes = state.dispatch_routes || {};
  const ids = [...(out.ids || [])], reqs = [...(out.request_ids || [])];
  const people = body.assignments ? body.assignments.map(a => Number(a.assignee_id)) : (body.assignee_ids || []).map(Number);
  const targets = people.map(person => {
    const cross = routes[person]?.cross;
    const id = cross ? reqs.shift() : ids.shift();
    return id == null ? null : {kind:cross ? 'request' : 'task', id, person};
  }).filter(Boolean);
  const hit = extras.step ? tfStep(pid, extras.step) : null;
  const failed = [];
  for(const t of targets){
    const base = `taskx/${t.kind}/${t.id}`;
    try{
      if(extras.step){
        const designer = extras.who === 'auto' ? (hit?.step.people.some(x => x.id === t.person) ? t.person : null) : extras.who ? Number(extras.who) : null;
        await api(`${base}/link`, {method:'POST', body:{project_id:pid, step_key:extras.step, designer_id:designer, flow_id:null}});
      }
      const html = extras.html.shared || (body.assignments ? extras.html[`description_${t.person}`] : extras.html.description);
      if(html) await api(base, {method:'PATCH', body:{description_html:html}});
      for(const r of extras.refs) await api(`${base}/refs`, {method:'POST', body:{ref_kind:r.ref_kind, ref_id:r.ref_id, version:r.version, project_id:pid}});
      for(const f of extras.files) await uploadRaw(`${base}/files`, f);
    }catch(error){failed.push(error.message);}
  }
  if(failed.length) showToast(`任务已派发，但有 ${failed.length} 项附加内容没有保存：${failed[0]}`, true);
  tf.sumFor = null;
}
/* After assigning: one notice instead of V2's result window, with "打开任务"; requests waiting for cross-team approval
   are named only when there are some. The board then shows the new task: "我负责" switches to "我派发". */
taskDispatchResult = function(ids, requestIds=[]){
  const tasks = ids.map(id => fromId(state.tasks, String(id))).filter(Boolean);
  const requests = requestIds.map(id => fromId(state.dispatch_requests || [], String(id))).filter(Boolean);
  closeDialog();
  if(!tasks.length && !requests.length) return;
  const who = [...new Set([...tasks, ...requests].map(x => tfName(x.assignee_id)))];
  const names = who.length > 3 ? tfT(`${tfList(who.slice(0, 3))}，另 ${who.length - 3} 人`) : tfList(who);
  const text = tasks.length && requests.length ? `已派发 ${tasks.length} 项给 ${names}。${requests.length} 项等跨组审批。`
    : tasks.length ? `已派给 ${names}。` : `跨组派发已提交。等 ${tfName(requests[0].approver_id)} 审批。`;
  if(navPage() === 'tasks' && filters.tasks.scope === 'mine' && tasks.some(t => t.assignee_id !== state.user.id)){filters.tasks.scope = 'assigned'; render();}
  const first = tasks[0], req = requests[0];
  tfToastAct(text, first ? '打开任务' : '查看申请', () => first ? window.tk6OpenTask(first.id) : showDispatch(String(req.id)));
  requestAnimationFrame(() => {
    const cards = tasks.map(t => document.querySelector(`.tk6-work [data-action="task"][data-id="${t.id}"]`)).filter(Boolean);
    for(const card of cards) card.classList.add('tk6-new');
    cards[0]?.scrollIntoView({block:'center', behavior:tk6Reduced() ? 'auto' : 'smooth'});
  });
};
// A notice with one action button (v6ToastAct in v60.js runs only its Undo button).
function tfToastAct(text, label, run){
  showToast(text);
  if(typeof toast === 'undefined' || !toast) return;
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'toast-act'; button.textContent = tfT(label);
  button.onclick = () => {toast.hidden = true; run();};
  toast.append(button);
}
{
  const formBefore = taskForm;
  taskForm = function(...args){
    const out = formBefore.apply(this, args);
    const form = dialog.querySelector('form[data-form="task"]');
    if(form) tfFormBuild(form);
    return out;
  };
  const apiBefore = api;
  api = async function(path, options={}){
    const form = tf.form;
    const extras = path === 'tasks' && options?.method === 'POST' && form?.isConnected ? tfFormExtras(form) : null;
    const out = await apiBefore(path, options);
    if(extras && out){tf.form = null; await tfApplyExtras(extras, options.body || {}, out);}
    return out;
  };
}
