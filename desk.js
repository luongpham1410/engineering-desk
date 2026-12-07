/* 第五十八版：一个步骤一个窗口，流程图重画，图纸先存草稿再提交，文案和层次重新整理。写在 work.js 之后，覆盖前面的同名函数。 */
const dk = {busy:new Map(),checker:new Map(),phase:new Map(),branch:null};
function dkT(text){return typeof planT==='function' ? planT(text) : text;}
/* 同一个 <dialog> 轮流装各种内容。原来只清一部分样式类：开过「上传文件」再开「新建项目」，窗口还带着上传窗口的宽度。
   这里在每次换内容之前把这些类都清掉，谁需要谁再加。 */
{
  const open0 = openDialog;
  openDialog = function(...args){
    dialog.classList.remove('dk-dialog','dk-up-dialog','tk-dialog','wz-dialog','sn-dialog');
    return open0(...args);
  };
}

/* ---------- 1. 侧栏：去掉「技术协议」一项；「流程库」默认排在「项目」上面 ----------
   「通用图纸库」在第五十八版拿掉过，第四轮（v58d）按要求放回侧栏。
   技术协议页面还在（搜索和旧链接照样能到），只是不在侧栏里占地方，「自定义侧栏」里也不再列出。自己排过顺序的人按自己排的来。 */
{
  const available = sideAvailable, order = sideOrder, sideNav = sideNavHtml;
  const drop = list => list.filter(key=>key!=='contracts');
  sideAvailable = function(){return drop(available());};
  sideOrder = function(list=sideAvailable()){
    const out = order(drop(list));
    out.order = drop(out.order);
    if(out.order.includes('flows') && !(sidePrefs().order || []).includes('flows')){
      out.order = out.order.filter(key=>key!=='flows');
      const at = out.order.indexOf('projects');
      out.order.splice(at >= 0 ? at : out.order.length,0,'flows');
    }
    return out;
  };
  sideNavHtml = function(link,list){return sideNav(link,drop(list));};
}

/* ---------- 2. 任务编号前面不带方框 ---------- */
function taskKeyHtml(t){return `<span class="jc-key"><span>${taskKey(t)}</span></span>`;}

/* ---------- 3. 改日期不再弹出「改期原因」----------
   甘特图上拖、表格里改、步骤窗口里改，都直接保存。完成日期往后改时，「后面的步骤一起顺延」开着就一起顺延（项目负责人才有这个开关）。 */
function dkShiftOn(){return uiPref('ganttShift')!==false;}
async function dkSaveDates(c,start,due,quietly=false){
  const body = {};
  if(start!==c.start_at) body.start_at = start;
  if(due!==c.due_at) body.due_at = due;
  if(!Object.keys(body).length) return null;
  if(c.can_lead && c.due_at && due > c.due_at && dkShiftOn() && planLaterTodo(c).length) body.shift = true;
  const saved = await api(`plan/${encodeURIComponent(c.id)}`,{method:'PATCH',body});
  await planReload();
  if(!quietly) showToast(saved?.shifted ? dkT(`已保存，后面 ${saved.shifted} 个步骤一起顺延了`) : dkT('已保存'));
  return saved;
}
async function wkGanttCommit(id,start,due){
  const c = planOf(id);
  if(!c || (start===c.start_at && due===c.due_at)) return;
  try{await dkSaveDates(c,start,due);}catch(error){showToast(error.message,true);}
  render();
}

/* ---------- 4. 计划上面一排：去掉「计划设置」----------
   它底下只有两件事（按交底日期排期、编辑流程），都挪到项目名称右边的「更多」菜单里，和编辑项目排在一起。
   「后面的步骤一起顺延」从甘特图挪到这一排：表格里改日期也按它办。 */
function wkPlanTools(p){
  const f = wkF(p.id), view = wkView(), open = p.status!=='closed', manager = wkManager(p.id);
  const seg = `<div class="seg" role="group" aria-label="显示方式">${WK_VIEWS.map(([key,label,symbol])=>`<button type="button" data-action="view-wx-view" data-id="${key}" aria-pressed="${view===key}">${icon(symbol)}<span>${label}</span></button>`).join('')}</div>`;
  const owners = [...new Set(planCards(p.id).map(c=>c.owner_id).filter(id=>id!=null))].map(member).filter(Boolean).sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'));
  const hasNone = planCards(p.id).some(c=>c.owner_id==null && !planGrouped(c));
  const whoPick = `<select class="xs-f" data-wx-f="who" aria-label="负责人">${option('','全部负责人',f.who)}${owners.map(m=>option(m.id,m.name,f.who)).join('')}${hasNone ? option('none','未指定负责人',f.who) : ''}</select>`;
  const months = wkMonths(p.id);
  const monthPick = months.length > 1 ? `<select class="xs-f" data-wx-f="month" aria-label="月份">${option('','全部月份',f.month)}${months.map(m=>option(m,wkMonthName(m),f.month)).join('')}</select>` : '';
  const openTog = `<label class="xs-tog"><input type="checkbox" data-wx-f="open"${f.open ? ' checked' : ''}><span>只看没做完的</span></label>`;
  const shift = manager && open && view!=='flow' ? `<label class="xs-tog dk-shift" title="把一个步骤的完成日期往后改时，它后面还没开始的步骤一起往后挪同样的天数"><input type="checkbox" data-wx-shift${dkShiftOn() ? ' checked' : ''}><span>改期时后面的步骤一起顺延</span></label>` : '';
  const custom = planCustom(p.id) ? '<span class="fp-custom" title="这个项目的流程和部门的标准流程不一样">自定义流程</span>' : '';
  return `<div class="fp-tools xs-tools dk-tools">${seg}${whoPick}${monthPick}${openTog}${custom}<span class="grow"></span>${shift}</div>`;
}
{
  const menu0 = projectMenu;
  projectMenu = function(p){
    const html = menu0(p);
    if(typeof planHas!=='function' || !planHas(p.id) || p.status==='closed' || !wkManager(p.id)) return html;
    const item = (label,action,symbol,title,id=p.id) => `<button type="button" class="menu-item" role="menuitem" data-action="view-wx-${action}" data-id="${id}" data-project="${p.id}" title="${title}">${icon(symbol)}<span>${label}</span></button>`;
    const extra = `${item('添加里程碑','mile','flag','交付、到货、客户评审这类要盯住的日子','')}${item('按交底日期排期','layout','calendar','按流程里的标准工期，从交底日期往后排每个步骤的日期')}${item('编辑流程','editflow','layers','增删这个项目的步骤，调整顺序')}<hr class="menu-sep">`;
    return html.replace('<div class="menu-list" role="menu">',found=>found+extra);
  };
}
Object.assign(icons,{
  flag:'<path d="M5 21V4"/><path d="M5 4.5h12l-2.5 4 2.5 4H5"/>',
  branch:'<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="12" r="2"/><path d="M6 7v10"/><path d="M6 12h10"/>',
  send:'<path d="M20.5 3.5 10 14"/><path d="M20.5 3.5 14 20.5l-4-6.5-6.5-4z"/>',
  diamond:'<path d="M12 3.5 20.5 12 12 20.5 3.5 12z"/>'
});

/* ---------- 5. 一个步骤只有一个窗口 ----------
   以前同一个步骤有三种打开的样子：计划里的「详情」、概览里弹出的小窗、任务页上那条跟随计划的任务。
   现在都是这一个：左边按做事的顺序排——现在该做什么（一个主按钮加一句话）、要做的事、分支或图纸和文件、留言、记录；
   右边是进度（指派、开始、审批、完成）和负责人、日期，能改的直接在这里改。
   概览的圆点、流程图的方框、甘特图的条、表格的一行、任务页上的那条任务，点开都是它。 */
const DK_SHEET = /\.(dwg|dxf|pdf|step|stp|sldprt|sldasm|slddrw)$/i;
function dkTaskOf(c){return state.tasks.find(t=>t.auto && t.plan_card_id===c.id) || null;}
function dkDocs(c){return planSheetCard(c) ? planDocs(c).sort(byWait) : [];}
function dkMyDrafts(docs){return docs.filter(e=>e.pack && e.status==='draft' && e.author_id===state.user.id && e.count > 0);}
function dkCanFile(c){
  const p = project(c.project_id);
  return planSheetCard(c) && canDraw() && p?.status!=='closed' && ['todo','active'].includes(c.status) && c.can_update;
}
function dkRouteReady(p){return Boolean(p && p.reviewer_id && p.approver_id && p.stamper_id);}
// 审签的四个岗位不能是同一个人：自己是这个项目的审核、批准或盖章人，就传不了要审签的图纸。
function dkRouteSelf(p){return p ? [['reviewer_id','审核'],['approver_id','批准'],['stamper_id','盖章']].find(([k])=>p[k]===state.user.id)?.[1] || '' : '';}
/* 窗口最上面：一个主按钮，旁边一句话说清现在的情况和接下来会发生什么。按钮跟着情况换：
   没开始是「开始」；有草稿图纸是「提交审批」；要审批的步骤是「提交审批」；都没有才是「完成」。 */
function dkStepActions(c,d){
  if(!planProjectOpen(c)) return {buttons:'',line:'项目已归档，计划只能查看。',tone:''};
  const grouped = planGrouped(c), docs = dkDocs(c), drafts = dkMyDrafts(docs), left = planSheetsLeft(c);
  const button = (label,action,symbol,primary,attrs='') => `<button type="button" class="button${primary ? ' primary' : ''}" data-action="${action}" data-id="${c.id}"${attrs}>${icon(symbol)}<span>${label}</span></button>`;
  const out = [];let line = '', tone = '';
  if(c.can_decide){
    out.push(button(c.status==='check' ? '校对通过' : '审核通过','view-plan-pass','check',true),`<button type="button" class="button" data-action="view-plan-return" data-id="${c.id}">退回修改</button>`);
    line = '看过下面的文件再决定。退回的时候写明要改什么。';
  }else if(c.status==='skipped') line = '这一步已标为本项目不需要，按完成计入进度。';
  else if(c.status==='done') line = c.actual_end ? `已在 ${planDay(c.actual_end)} 完成。` : '这一步已经完成。';
  else if(grouped) line = '这一步分成了几个分支。分支全部完成，这一步自动完成。';
  else if(c.status==='check' || c.status==='review'){
    const m = member(c.holder_id);
    line = m ? `已提交，正在等${m.name}${c.status==='check' ? '校对' : '审核'}。` : '已提交，正在审批。';
  }else if(!c.can_update) line = c.owner_id!=null ? `这一步由${memberName(c.owner_id)}负责。` : '这一步还没有指定负责人。';
  else if(c.mode==='approval'){
    const has = Boolean(c.files || d?.files?.length);
    out.push(button('提交审批','view-plan-submit','send',true,has ? '' : ' disabled'));
    line = has ? '文件齐了就提交：先由组长校对，再由审核人审核，通过以后这一步完成。' : '先在下面上传要审批的文件，再提交审批。';
  }else if(drafts.length){
    out.push(button('提交审批','view-wx-dksubmit','send',true));
    line = '下面的图纸还是草稿，只有你看得到进度。提交以后依次送标准化、审核、批准和盖章。';tone = 'draft';
  }else if(left) line = `还有 ${left} 张图纸在审签。全部盖章以后，这一步自动完成。`;
  else if(c.status==='todo'){
    if(c.owner_id==null && c.can_manage){line = '还没有人负责这一步。先选负责人和计划日期。';}
    else{out.push(button('开始','view-plan-start','clock',true));line = dkCanFile(c) ? '开始以后在下面上传图纸或文件。直接上传也算开始。' : '点开始，记下实际开始的日期。';}
  }else{
    out.push(button('完成','view-plan-done','check',true));
    line = dkCanFile(c) ? '有图纸要审签就在下面上传；没有的话，做完直接点完成。' : '做完以后点完成，记下实际完成的日期。';
  }
  return {buttons:out.join(''),line,tone};
}
/* 右边最上面的进度：和任务窗口是同一种样子（指派、开始、审批、完成），一眼看出走到哪一步、卡在谁手里。 */
function dkTrack(c){
  // 日期中间的短横不让断行：窄的一格里「计划 12-06」只在空格处换行
  const day = d => String(planDay(d)).replace(/-/g,'\u2060-\u2060');
  const grouped = planGrouped(c), kids = grouped ? planKids(c.id) : [], docs = dkDocs(c), sealed = docs.filter(e=>e.status==='stamped').length;
  const started = c.status!=='todo' && c.status!=='skipped', done = planClosed(c), span = planSpan(c);
  const owner = grouped ? `${[...new Set(kids.map(k=>k.owner_id).filter(id=>id!=null))].length} 人` : c.owner_id!=null ? esc(memberName(c.owner_id)) : '还没有指定';
  const rows = [['指派',grouped ? kids.some(k=>k.owner_id!=null) : c.owner_id!=null,`<span>${owner}</span>`],
    ['开始',started || done,c.actual_start ? `<span>${day(c.actual_start)}</span>` : span.start && !done ? `<span>计划 ${day(span.start)}</span>` : '']];
  if(grouped) rows.push(['分支',done,`<span>已完成 ${kids.filter(planClosed).length}/${kids.length}</span>`]);
  else if(c.mode==='approval') rows.push(['校对',['review','done'].includes(c.status),c.checker_id!=null && member(c.checker_id) ? `<span>${esc(memberName(c.checker_id))}</span>` : ''],['审核',c.status==='done',c.reviewer_id!=null && member(c.reviewer_id) ? `<span>${esc(memberName(c.reviewer_id))}</span>` : '']);
  else if(docs.length) rows.push(['审签',done || sealed===docs.length,`<span>已盖章 ${sealed}/${docs.length}</span>`]);
  rows.push(['完成',done,c.status==='skipped' ? '<span>不需要</span>' : c.actual_end ? `<span>${day(c.actual_end)}</span>` : span.due ? `<span class="${planLate(c) ? 'late' : ''}">计划 ${day(span.due)}</span>` : '']);
  const at = rows.findIndex(r=>!r[1]);
  return `<ol class="tk-steps is-side dk-track" aria-label="进度">${rows.map(([label,ok,sub],i)=>`<li class="${ok ? 'is-done' : i===at ? 'is-now' : ''}"><i aria-hidden="true">${ok ? icon('check') : ''}</i><b>${label}</b><small>${sub}</small></li>`).join('')}</ol>`;
}
function dkEditable(c){return planProjectOpen(c) && c.can_update && !planGrouped(c) && !['check','review','skipped'].includes(c.status);}
function dkSideRows(c){
  const parent = c.parent_id!=null ? planOf(c.parent_id) : null, grouped = planGrouped(c), span = planSpan(c), can = dkEditable(c), task = dkTaskOf(c);
  const m = c.owner_id==null ? null : member(c.owner_id);
  const owner = grouped ? planFaces(planKids(c.id))
    : can && c.can_manage ? `<span class="combo xs-who dk-who${m ? '' : ' is-none'}" data-keep="1"><button type="button" class="combo-btn xs-who-b" aria-haspopup="listbox" aria-label="负责人">${m ? `${avatar(m)}<span>${esc(m.name)}</span>` : `<span class="avatar" aria-hidden="true">?</span><span>选负责人</span>`}</button><select class="combo-native" data-combo="1" tabindex="-1" aria-hidden="true" data-dk="owner_id" data-id="${c.id}">${wkPeopleOptions(c.owner_id ?? '','未指定',wkCardDisc(c),true)}</select></span>`
    : m ? recordLink('member',c.owner_id) : '<span class="fp-none">未指定</span>';
  const date = (name,label) => grouped || !can ? `<span>${span[name==='start_at' ? 'start' : 'due'] ? planDay(span[name==='start_at' ? 'start' : 'due']) : '<span class="fp-none">未定</span>'}</span>`
    : `<span class="dk-dwrap dk-dside"><span class="dk-dshow${c[name] ? '' : ' is-none'}" aria-hidden="true">${c[name] ? planDay(c[name]) : '未排期'}</span><input type="date" class="xs-date dk-date" value="${esc(c[name] || '')}" data-dk="${name}" data-id="${c.id}" aria-label="${label}"></span>`;
  const actual = c.actual_start && c.actual_end ? `<span class="fp-range"><span>${planDay(c.actual_start)}</span><i aria-hidden="true">–</i><span>${planDay(c.actual_end)}</span></span>`
    : c.actual_end ? `<span>完成于 ${planDay(c.actual_end)}</span>` : c.actual_start ? `<span>开始于 ${planDay(c.actual_start)}</span>` : '';
  return [['所属项目',recordLink('project',c.project_id)],['阶段',`<span>${esc(planPhaseTitle(c))}</span>`],
    ...(parent ? [['所属步骤',`<button type="button" class="text-button" data-action="view-plan-card" data-id="${parent.id}">${esc(planT(parent.title))}</button>`]] : []),
    ['负责人',owner],['计划开始',date('start_at','计划开始')],['计划完成',`<span class="dk-due">${date('due_at','计划完成')}${planCountdown(c)}</span>`],
    ...(actual ? [['实际',actual]] : []),...(c.changes ? [['改期',`<span>${c.changes} 次</span>`]] : []),
    // 备注和计划表里的「备注」一列是同一个字段：窄窗口里那一列收起来，在这里照样能看能改。
    ...(planProjectOpen(c) && c.can_update ? [['备注',`<textarea class="dk-rmk" rows="2" maxlength="300" data-dk="remark" data-id="${c.id}" aria-label="备注" placeholder="写一句备注">${esc(c.remark || '')}</textarea>`]]
      : c.remark ? [['备注',`<span class="dk-rmk-ro">${esc(c.remark)}</span>`]] : [])];
}
function planCardHtml(c){
  const d = planDetail(c.id), grouped = planGrouped(c), act = dkStepActions(c,d), menu = planMenu(c);
  const top = `<div class="dk-top${act.tone ? ` is-${act.tone}` : ''}"><div class="dk-top-a">${planTag(c)}${act.buttons}<span class="grow"></span>${menu}</div>${act.line ? `<p class="dk-line">${act.line}</p>` : ''}</div>`;
  const returned = c.flow_note && c.status==='active' ? `<p class="fp-returned">${icon('alert')}<span><span>审批人退回：</span><span>${esc(c.flow_note)}</span></span></p>` : '';
  const skipNote = c.status==='skipped' && c.skip_note ? `<p class="fp-hint">${icon('minus')}<span>${esc(c.skip_note)}</span></p>` : '';
  const guide = (c.guide || '').split('\n').filter(Boolean);
  const todo = guide.length ? `<section class="detail-section dk-todo"><h3><span>要做的事</span></h3><ol>${guide.map(s=>`<li>${esc(planT(s))}</li>`).join('')}</ol></section>` : '';
  const work = grouped ? dkKidsSection(c) : `${c.mode==='shared' ? planBriefSection(c,d) : ''}${c.mode==='approval' ? planFilesSection(c,d) : dkFilesSection(c,d)}`;
  const branchAdd = !grouped && planBranchy(c) && c.parent_id==null && c.can_manage && planOpen(c) && planProjectOpen(c) ? dkKidsSection(c) : '';
  const main = `${top}${returned}${skipNote}${todo}${work}${branchAdd}${dkNotesSection(c,d)}${dkHistory(d)}`;
  const side = `${dkTrack(c)}${fieldRows(dkSideRows(c))}`;
  return detailLayout(main,side);
}
function dkHistory(d){
  if(!d || !d.events.length) return '';
  return `<details class="detail-section dk-hist"><summary><span>记录</span><b class="th-n">${d.events.length}</b>${icon('chevron')}</summary><ol class="fp-events">${d.events.map(e=>`<li><span class="fp-ev-d">${time(e.created_at)}</span><span class="fp-ev-w">${esc(memberName(e.actor_id))}</span><span class="fp-ev-t">${esc(e.detail)}</span></li>`).join('')}</ol></details>`;
}
/* 留言：只管说话。文件都在上面「图纸和文件」那一块传，这里不再另有一个附件按钮。
   按时间从早到晚排，最新的一条紧挨着下面的输入框（和聊天一样）。 */
function dkNotesSection(c,d){
  if(!d) return '<section class="detail-section fp-notes-sec"><h3><span>留言</span></h3><p class="th-none">正在加载…</p></section>';
  const draft = planUi.noteDraft.get(String(c.id)) || {text:'',blocker:false};
  const list = d.notes.length ? `<ol class="fp-notes">${[...d.notes].sort((x,y)=>x.created_at<y.created_at ? -1 : x.created_at>y.created_at ? 1 : x.id-y.id).map(n=>{
    const m = member(n.author_id);
    return `<li class="fp-n"><span class="th-face">${m ? avatar(m) : '<span class="avatar" aria-hidden="true">?</span>'}</span><div class="fp-n-main"><p class="th-head"><strong>${esc(memberName(n.author_id))}</strong>${ago(n.created_at)}${n.can_delete ? `<button type="button" class="cell-edit" data-action="view-plan-notedel" data-id="${n.id}" data-card="${c.id}" aria-label="删除留言" title="删除留言">${icon('trash')}</button>` : ''}</p><p class="th-text">${esc(n.body).replace(/\n/g,'<br>')}</p></div></li>`;
  }).join('')}</ol>` : '';
  const form = d.can_write ? `<form class="fp-note-form dk-note" data-plan-note="${c.id}" novalidate><textarea name="body" rows="2" maxlength="500" placeholder="${d.notes.length ? '写一条留言' : '进展、在等什么、要谁配合，写在这里，项目里的人都看得到'}" aria-label="留言">${esc(draft.text)}</textarea><div class="fp-note-bar"><span class="grow"></span><button type="submit" class="button primary compact">发送</button></div><p class="sub-error" role="alert" hidden></p></form>` : d.notes.length ? '' : '<p class="th-none">还没有留言。</p>';
  return `<section class="detail-section fp-notes-sec"><h3><span>留言</span>${d.notes.length ? `<b class="th-n">${d.notes.length}</b>` : ''}</h3>${list}${form}</section>`;
}
function planCardOpen(id){
  const c = planOf(id);
  if(!c) throw new Error('这个步骤已不可见，请刷新后重试。');
  planUi.ask = '';
  // 同一个步骤的窗口重画（保存以后、别的设备改了以后）停在原来的位置，不跳回最上面。
  const again = dialog.open && dialog.dataset.view===`plan:${c.id}`, top = again ? [dialog.scrollTop,dialog.querySelector('.dialog-body')?.scrollTop || 0] : null;
  openDialog(planTitle(c),planCardHtml(c),{wide:true});
  dialog.classList.add('fp-dialog','dk-dialog','tk-dialog');
  if(typeof markDialog==='function') markDialog('plan',c.id);
  dkStepHead(c);
  if(top){dialog.scrollTop = top[0];const body = dialog.querySelector('.dialog-body');if(body) body.scrollTop = top[1];}
  for(const combo of dialog.querySelectorAll('.dk-who')) if(typeof comboLabel==='function') comboLabel(combo);
  planLoad(c.id,true);
}
// 标题前面写上所在的步骤（分支才有）和任务编号，和任务窗口的标题一个样。
function dkStepHead(c){
  const title = dialog.querySelector('#dialog-title');
  if(!title) return;
  const task = dkTaskOf(c), parent = c.parent_id!=null ? planOf(c.parent_id) : null;
  dialog.querySelector('.dk-key')?.remove();
  const bits = `${task ? `<span class="jc-key"><span>${taskKey(task)}</span></span>` : ''}${parent ? `<span class="dk-of">${esc(planT(parent.title))}</span>` : ''}`;
  if(bits) title.insertAdjacentHTML('beforebegin',`<span class="dk-key">${bits}</span>`);
}
function wkStepPop(id){try{planCardOpen(id);}catch(error){showToast(error.message,true);}}
{
  const paint0 = planCardPaint;
  planCardPaint = function(id){
    paint0(id);
    const c = planOf(id);
    if(!c || dialog.dataset.view!==`plan:${id}`) return;
    dkStepHead(c);
    for(const combo of dialog.querySelectorAll('.dk-who')) if(typeof comboLabel==='function') comboLabel(combo);
  };
  // 任务页上那条跟随计划的任务，点开就是这个步骤的窗口：同一件事只有一个地方看、一个地方办。
  const show0 = showTask;
  showTask = function(t){
    if(t && t.auto && t.plan_card_id!=null && typeof planOf==='function' && planOf(t.plan_card_id)){
      try{planCardOpen(t.plan_card_id);return;}catch(error){console.error(error);}
    }
    const out = show0(t);
    dialog.classList.add('dk-dialog');   // 手工派的任务和步骤是同一种窗口：右边的字段、文件那一块用同一套样式
    return out;
  };
}
function planKeep(id){
  const key = String(id);
  if(!key) return;
  const brief = dialog.querySelector(`form[data-plan-body="${CSS.escape(key)}"] textarea`);
  if(brief) planUi.draft.set(key,brief.value);
  const note = dialog.querySelector(`form[data-plan-note="${CSS.escape(key)}"]`);
  if(note) planUi.noteDraft.set(key,{text:note.elements.body.value,blocker:false});
}

/* ---------- 6. 图纸和文件：一个「上传」按钮，选文件（不是文件夹），什么类型都收 ----------
   · 图纸（PDF、DWG、DXF、STEP、SolidWorks）进一个草稿图纸包，只有上传的人能改；点「提交审批」才送去标准化、审核、批准、盖章，
     轮到谁，谁的任务页上就多一条待办。全部盖章，这一步自动完成。
   · 其他文件（表格、文档、压缩包……）审签时没有图框可签，直接附在这一步，项目里的人都能下载。
   传错的草稿图纸可以拿掉。审签路线里只有「标准化」要上传的人选，其余三个岗位是项目定好的。 */
function dkCheckerPool(p){
  const out = new Set([state.user.id,p.reviewer_id,p.approver_id,p.stamper_id]);
  return wkPeople().filter(m=>!out.has(m.id));
}
function dkChecker(p){
  const pool = dkCheckerPool(p), ok = id => id!=null && pool.some(m=>m.id===Number(id));
  if(ok(dk.checker.get(p.id))) return Number(dk.checker.get(p.id));
  const last = [...state.drawings,...packages()].filter(e=>e.project_id===p.id && e.author_id===state.user.id && e.checker_id).sort((x,y)=>String(y.updated_at || y.created_at || '').localeCompare(String(x.updated_at || x.created_at || '')))[0];
  if(last && ok(last.checker_id)) return last.checker_id;
  if(ok(state.user.manager_id)) return state.user.manager_id;
  const lead = pool.find(m=>m.role==='lead' && wkDiscOf(m)===wkDiscOf(state.user)) || pool.find(m=>m.role==='lead');
  return (lead || pool[0])?.id ?? null;
}
function dkRouteLine(p,pick){
  const name = id => id!=null && member(id) ? esc(member(id).name) : '<span class="fp-none">未定</span>';
  const checker = dkChecker(p), pool = dkCheckerPool(p);
  const first = pick ? `<select class="dk-route-pick" data-dk-checker="${p.id}" aria-label="标准化人">${pool.map(m=>option(m.id,m.name,checker)).join('')}</select>` : `<b>${name(pick===false ? checker : checker)}</b>`;
  const hop = (label,value) => `<span class="dk-hop"><small>${label}</small>${value}</span>`;
  return `<p class="dk-route" aria-label="审签路线"><span class="dk-route-k">提交以后送给</span>${hop('标准化',first)}<i aria-hidden="true"></i>${hop('审核',`<b>${name(p.reviewer_id)}</b>`)}<i aria-hidden="true"></i>${hop('批准',`<b>${name(p.approver_id)}</b>`)}<i aria-hidden="true"></i>${hop('盖章',`<b>${name(p.stamper_id)}</b>`)}</p>`;
}
function dkDraftBlock(e){
  const sheets = state.drawings.filter(d=>d.set_id===e.id).sort((a,b)=>String(a.code).localeCompare(String(b.code),'zh-CN'));
  const rows = sheets.map(d=>`<li class="dk-sheet"><span class="type sheet">${icon('file')}</span><button type="button" class="dk-sheet-n" data-action="drawing" data-id="${d.id}" title="${esc(d.code)}">${esc(d.code)}</button><button type="button" class="cell-edit" data-action="view-wx-dkdrop" data-id="${d.id}" aria-label="移除这份草稿" title="移除这份草稿">${icon('trash')}</button></li>`).join('');
  return `<li class="dx dk-draft"><div class="dx-head"><span class="type pack">${icon('folder')}</span><span class="doc-title">${esc(e.title)}</span><span class="mono doc-key">${sheets.length} 张</span><span class="tag st gray dk-draft-tag" data-k="pending">草稿</span></div><ul class="dk-sheets">${rows}</ul></li>`;
}
function dkBusyHtml(key){
  const b = dk.busy.get(key);
  if(!b) return '';
  const pct = b.total ? Math.round(b.done/b.total*100) : 0;
  return `<div class="dk-busy" role="status" aria-live="polite"><span class="spinner" aria-hidden="true"></span><span><b>正在上传 ${Math.min(b.done+1,b.total)}/${b.total}</b><small>${esc(b.name || '')}</small></span><span class="progress-track"><span class="progress-fill" style="width:${pct}%"></span></span></div>`;
}
function dkFilesBody({key,p,docs,can,canAttach,otherHtml,otherCount,submitId,hint}){
  const mine = dkMyDrafts(docs), busy = dkBusyHtml(key), empty = !docs.length && !otherCount && !busy;
  const input = `<input type="file" multiple data-dk-upload="${key}">`;
  const upload = can || canAttach ? `<label class="button dk-up">${icon('upload')}<span>上传</span>${input}</label>` : '';
  const self = can && dkRouteReady(p) ? dkRouteSelf(p) : '', noRoute = can && (!dkRouteReady(p) || Boolean(self));
  const routeMissing = !noRoute ? '' : self ? `<p class="dk-warn is-info">${icon('help')}<span>${dkT(`你是这个项目的${self}人，要审签的图纸请由设计人上传。其他文件你可以照常上传。`)}</span></p>` : `<p class="dk-warn">${icon('alert')}<span>这个项目还没有定好审核、批准、盖章三个岗位，图纸暂时传不了；其他文件可以先传。</span>${canProject() ? `<button type="button" class="button compact" data-action="edit-project" data-id="${p.id}">设置岗位</button>` : ''}</p>`;
  const route = can && !noRoute && (mine.length || !docs.length) ? dkRouteLine(p,!mine.length && !docs.some(e=>e.pack && e.author_id===state.user.id && ['draft','returned'].includes(e.status))) : '';
  const list = docs.length ? `<ul class="dx-list">${docs.map(e=>mine.includes(e) ? dkDraftBlock(e) : docBlock(e)).join('')}</ul>` : '';
  const submit = submitId && mine.length ? `<div class="dk-submit"><span>${mine.length > 1 ? `${mine.length} 个草稿图纸包还没提交。` : '草稿还没提交，审签人看不到。'}</span><button type="button" class="button primary compact" data-action="view-wx-dksubmit" data-id="${submitId}">${icon('send')}<span>提交审批</span></button></div>` : '';
  const other = otherCount || otherHtml.includes('is-busy') ? `<div class="dk-other"><h4><span>其他文件</span><b class="th-n">${otherCount}</b></h4><div class="th-files-body">${otherHtml}</div></div>` : '';
  const drop = empty ? (can || canAttach ? `<label class="dk-drop">${input}<span class="dk-drop-i">${icon('upload')}</span><span class="dk-drop-t"><b>把文件拖到这里，或者选择文件</b><small>${hint}</small></span><span class="button dk-drop-b">${icon('upload')}<span>选择文件</span></span></label>` : '<p class="dx-none">还没有图纸或文件。</p>') : '';
  return {upload:empty ? '' : upload,html:`${routeMissing}${busy}${drop}${list}${route}${submit}${other}`};
}
function dkFilesSection(c,d){
  const p = project(c.project_id), docs = dkDocs(c), can = dkCanFile(c), files = d?.files || [], canAttach = Boolean(d?.can_upload) && planProjectOpen(c);
  const sending = (planUi.busy.get(String(c.id)) || []).length;
  if(!docs.length && !files.length && !sending && !can && !canAttach && d) return '';
  const body = dkFilesBody({key:`s:${c.id}`,p,docs,can,canAttach,otherHtml:files.length || sending ? planFilesHtml(c,d) : '',otherCount:files.length,submitId:'',
    hint:'图纸先存成草稿，提交审批后才送去审签。其他文件直接附在这一步。'});
  return `<section class="detail-section dx-section dk-files" data-dk-drop="s:${c.id}" data-plan-files="${c.id}"><h3><span>图纸和文件</span>${docMeter(docs)}${body.upload}</h3>${body.html}</section>`;
}
/* 手工派的任务也是同一块：上传、草稿、提交审批。任务窗口最上面的主按钮管任务自己的状态，所以提交审批的按钮放在草稿旁边。 */
function taskDocsSection(t){
  const docs = taskDocs(t).sort(byWait), p = project(t.project_id), uid = state.user.id;
  const can = canDraw() && p?.status!=='closed' && t.status!=='done' && (isAdmin() || [t.assignee_id,t.created_by].includes(uid));
  if(!docs.length && !can) return '';
  const loose = can ? flowUnits().filter(e=>e.project_id===t.project_id && docLoose(e)).sort((a,b)=>String(a.title).localeCompare(String(b.title),'zh-CN')) : [];
  const attach = loose.length ? `<details class="menu tl-menu"><summary class="button compact" title="把项目里已经有的图纸归到这个任务">${icon('link')}<span>关联已有图纸</span></summary><div class="menu-list" role="menu">${loose.slice(0,40).map(e=>`<button type="button" class="menu-item" role="menuitem" data-action="view-doc-link" data-kind="${e.pack ? 'sets' : 'drawings'}" data-id="${e.id}" data-task="${t.id}"><i class="ty ${e.pack ? 'pack' : 'sheet'}" aria-hidden="true"></i><span>${esc(e.title)}</span><span class="mono tl-code">${e.pack ? `${e.count} 张` : esc(e.code)}</span></button>`).join('')}</div></details>` : '';
  const body = dkFilesBody({key:`t:${t.id}`,p,docs,can,canAttach:false,otherHtml:'',otherCount:0,submitId:`t:${t.id}`,
    hint:'图纸先存成草稿，提交审批后才送去审签。其他文件进下面的附件。'});
  return `<section class="detail-section dx-section dk-files" data-dk-drop="t:${t.id}"><h3><span>图纸和文件</span>${docMeter(docs)}${body.upload}${attach}</h3>${body.html}</section>`;
}
function dkTarget(key){
  const [kind,raw] = String(key).split(':'), id = Number(raw);
  if(kind==='s'){const c = planOf(id);return c ? {kind,id,key,pid:c.project_id,name:planTitle(c),link:`s:${id}`} : null;}
  const t = state.tasks.find(x=>x.id===id);
  return t ? {kind:'t',id,key,pid:t.project_id,name:t.title,link:String(id)} : null;
}
function dkPackName(pid,base){
  const clean = String(base).replace(/[\\/]+/g,' ').trim().slice(0,100) || '图纸';
  const all = packages().filter(s=>s.project_id===pid);
  for(let n = 1; n < 50; n++){
    const name = n===1 ? clean : `${clean} (${n})`, hit = all.find(s=>s.name===name);
    if(!hit || (hit.author_id===state.user.id && ['draft','returned'].includes(hit.status))) return name;
  }
  return `${clean} ${Date.now()}`;
}
function dkPaint(key){
  const target = dkTarget(key);
  if(!target || !dialog.open) return;
  if(target.kind==='s'){if(dialog.dataset.view===`plan:${target.id}`) planCardPaint(target.id);return;}
  const t = state.tasks.find(x=>x.id===target.id), box = dialog.querySelector(`[data-dk-drop="${CSS.escape(key)}"]`);
  if(t && box && dialog.dataset.view===`task:${t.id}`) box.outerHTML = taskDocsSection(t);
}
async function dkUpload(key,list){
  const target = dkTarget(key);
  if(target) return dkUploadTo(target,list);
}
/* 上传：图纸进一个草稿图纸包（归到这个步骤或任务），其他文件附在这个步骤或任务上。没有归到哪里时，只能传图纸。 */
async function dkUploadTo(target,list){
  const key = target.key;
  if(dk.busy.has(key)) return false;
  const files = [...list].filter(f=>f.size > 0), p = project(target.pid);
  if(!files.length){showToast('没有可以上传的文件（空文件传不了）。',true);return false;}
  const seen = new Set(), sheets = [], others = [];
  for(const f of files){
    if(!DK_SHEET.test(f.name)){others.push(f);continue;}
    if(seen.has(f.name.toLowerCase())) continue;
    seen.add(f.name.toLowerCase());sheets.push(f);
  }
  const big = files.find(f=>f.size > LIMITS.file);
  if(big){showToast(`${big.name} 超过 ${size(LIMITS.file)}，传不了。`,true);return false;}
  if(others.length && target.kind==='p'){showToast('图纸以外的文件要归到一个步骤或任务，请在「归到」里选一个。',true);return false;}
  let held = 0;
  if(sheets.length && (!dkRouteReady(p) || dkRouteSelf(p))){held = dkRouteSelf(p) ? sheets.length : 0;showToast(dkRouteSelf(p) ? dkT(`你是这个项目的${dkRouteSelf(p)}人，图纸请由设计人上传。`) : '这个项目还没有定好审核、批准、盖章三个岗位，图纸暂时传不了。',true);if(!others.length) return false;sheets.length = 0;}
  const checker = sheets.length ? dkChecker(p) : null;
  if(sheets.length && checker==null){showToast('找不到可以做标准化的人，请先在成员里加人。',true);return false;}
  const failed = [];let sent = 0, setId = null;
  dk.busy.set(key,{done:0,total:files.length,name:''});
  const step = name => {const b = dk.busy.get(key);if(b){b.name = name;dkPaint(key);}};
  try{
    if(sheets.length){
      const root = dkPackName(target.pid,target.name);
      const plan = await api('sets/prepare',{method:'POST',body:{project_id:target.pid,root,checker_id:checker,files:sheets.map(f=>({name:f.name,folder:'',size:f.size})),task_id:target.link || null}});
      setId = plan.set_id;
      const query = new URLSearchParams({project:String(target.pid),checker:String(checker),batch:plan.token,reviewer:'',approver:'',stamper:'',task:target.link || ''}).toString();
      for(const f of sheets){
        step(f.name);
        try{const r = await uploadRaw('drawings/batch',f,{root,query});if(r.action==='skipped') failed.push(`${f.name}：${r.reason || '已跳过'}`);else sent += 1;}
        catch(error){failed.push(`${f.name}：${error.message}`);}
        dk.busy.get(key).done += 1;
      }
    }
    if(others.length){
      step(others[0].name);
      if(target.kind==='s') await planUpload(target.id,others);
      else if(typeof threadUpload==='function') await threadUpload(target.id,others);
      sent += others.length;
    }
  }catch(error){failed.push(error.message);}
  dk.busy.delete(key);
  try{state = await api('state');todoBaseline = todoMap(state);}catch{/* 下面照样重画 */}
  if(target.kind==='s' && planOf(target.id)) await planLoad(target.id,true);
  refreshViews();
  dkPaint(key);
  if(failed.length) showToast(`${failed.length} 个文件没有传上去：${failed[0]}`,true);
  else if(sheets.length) showToast(others.length ? `已存为草稿：${sheets.length} 份图纸，另有 ${others.length} 个其他文件已附上。提交审批以后才会送审。` : `已存为草稿：${sheets.length} 份图纸。提交审批以后才会送审。`);
  else if(held) showToast(`已上传 ${sent} 个文件。${held} 份图纸没有上传，图纸要由设计人上传。`,true);
  else showToast(`已上传 ${sent} 个文件`);
  return {setId,sent,failed:failed.length};
}
async function dkSubmit(key){
  const target = dkTarget(key);
  if(!target) return;
  const docs = target.kind==='s' ? dkDocs(planOf(target.id)) : taskDocs(state.tasks.find(t=>t.id===target.id));
  const drafts = dkMyDrafts(docs.map(e=>e.pack ? e : {...e}));
  if(!drafts.length){showToast('没有可以提交的草稿。',true);return;}
  let count = 0;
  try{
    for(const e of drafts) count += (await api(`sets/${encodeURIComponent(e.id)}/submit`,{method:'POST',body:{}})).count || 0;
  }catch(error){showToast(error.message,true);}
  try{state = await api('state');todoBaseline = todoMap(state);}catch{/* 照样重画 */}
  if(target.kind==='s' && planOf(target.id)) await planLoad(target.id,true);
  refreshViews();
  dkPaint(key);
  if(count){const first = packageOf(drafts[0].id);showToast(`${count} 张图纸已提交审批，现在等${memberName(first?.checker_id)}标准化。`);}
}
document.addEventListener('change',event=>{
  const el = event.target;
  if(el.matches?.('[data-dk-upload]')){const files = [...el.files];el.value = '';dkUpload(el.dataset.dkUpload,files);return;}
  if(el.matches?.('[data-dk-checker]')){dk.checker.set(Number(el.dataset.dkChecker),Number(el.value));return;}
  if(el.matches?.('[data-dk]')){
    // 年份没打完（浏览器在打第一位数字时就报「改了」）不保存。
    if(el.type==='date' && el.value && el.value < '2000-01-01') return;
    dkFieldSave(el);
  }
},true);
async function dkFieldSave(el){
  const c = planOf(el.dataset.id), name = el.dataset.dk;
  if(!c) return;
  try{
    if(name==='owner_id'){
      const value = Number(el.value) || null;
      if(value===(c.owner_id ?? null)) return;
      await api(`plan/${encodeURIComponent(c.id)}`,{method:'PATCH',body:{owner_id:value}});
      await planDone(value ? `已交给${memberName(value)}` : '已清空负责人',c.id);
      return;
    }
    if(name==='remark'){
      const value = el.value.replace(/\s+/g,' ').trim();
      if(value===(c.remark || '')) return;
      await api(`plan/${encodeURIComponent(c.id)}`,{method:'PATCH',body:{remark:value}});
      await planDone('已保存',c.id);
      return;
    }
    let start = name==='start_at' ? el.value : c.start_at, due = name==='due_at' ? el.value : c.due_at;
    if(start && due && start > due){
      if(name==='due_at'){showToast('计划完成日期不能早于计划开始日期。',true);el.value = c.due_at || '';return;}
      // 开始改到完成后面：完成跟着走，保住原来的工期。
      due = wkShiftKey(start,c.start_at && c.due_at ? dayGap(dayOf(c.start_at),dayOf(c.due_at)) : 0);
    }
    const saved = await dkSaveDates(c,start,due,true);
    if(!saved) return;
    await planDone(saved.shifted ? `已保存，后面 ${saved.shifted} 个步骤一起顺延了` : '已保存',c.id);
  }catch(error){showToast(error.message,true);if(dialog.dataset.view===`plan:${c.id}`) planCardPaint(c.id);}
}
document.addEventListener('focusout',event=>{
  const el = event.target;
  if(el.matches?.('input[type=date][data-dk]') && el.value && el.value < '2000-01-01'){const c = planOf(el.dataset.id);if(c) el.value = c[el.dataset.dk] || '';}
});
// 拖文件到「图纸和文件」那一块。
document.addEventListener('dragover',event=>{
  const box = event.target.closest?.('[data-dk-drop]');
  if(!box || !event.dataTransfer?.types?.includes('Files') || !box.querySelector('[data-dk-upload]')) return;
  event.preventDefault();event.stopPropagation();box.classList.add('is-over');
},true);
document.addEventListener('dragleave',event=>{event.target.closest?.('[data-dk-drop]')?.classList.remove('is-over');},true);
document.addEventListener('drop',event=>{
  const box = event.target.closest?.('[data-dk-drop]');
  if(!box || !event.dataTransfer?.files?.length || !box.querySelector('[data-dk-upload]')) return;
  event.preventDefault();event.stopPropagation();box.classList.remove('is-over');
  dkUpload(box.dataset.dkDrop,event.dataTransfer.files);
},true);
// 留言：自己接管提交（原来的处理要找一个「卡点」勾选框，那个框第五十七版已经去掉了）。
document.addEventListener('submit',event=>{
  const form = event.target;
  if(!form.dataset?.planNote) return;
  event.preventDefault();event.stopImmediatePropagation();
  const id = form.dataset.planNote, error = form.querySelector('.sub-error'), body = form.elements.body.value.trim();
  if(!body){if(error){error.textContent = dkT('请先写点内容。');error.hidden = false;}form.elements.body.focus();return;}
  if(error) error.hidden = true;
  const submit = form.querySelector('[type=submit]');
  if(submit) submit.disabled = true;
  api(`plan/${encodeURIComponent(id)}/notes`,{method:'POST',body:{body,blocker:false}}).then(()=>{planUi.noteDraft.delete(String(id));form.elements.body.value = '';return planDone('留言已发送',id);})
    .catch(problem=>{if(error){error.textContent = problem.message;error.hidden = false;}}).finally(()=>{if(submit?.isConnected) submit.disabled = false;});
},true);

/* ---------- 7. 分支：直接在原地打名称、选专业就加上，不弹窗；负责人和日期之后再填 ---------- */
function dkCanBranch(c){return planBranchy(c) && c.parent_id==null && c.can_manage && planProjectOpen(c) && c.status!=='skipped' && (planKids(c.id).length ? true : planOpen(c));}
function dkBranchForm(c,where){
  const types = (PLAN_TYPES[c.kind] || []).filter(t=>!planKids(c.id).some(k=>k.title===t && !k.unit));
  const disc = wkCardDisc(c) || state.user.discipline || '';
  const list = types.length ? `<datalist id="dk-types-${where}-${c.id}">${types.map(t=>`<option value="${esc(planT(t))}"></option>`).join('')}</datalist>` : '';
  return `<form class="dk-addkid" data-dk-addkid="${c.id}" novalidate><input name="title" maxlength="60" autocomplete="off" placeholder="分支名称" aria-label="分支名称"${types.length ? ` list="dk-types-${where}-${c.id}"` : ''}>${list}<select name="discipline" aria-label="专业">${option('','不分专业',disc)}${PLAN_DISCIPLINES.map(x=>option(x,x,disc)).join('')}</select><button type="submit" class="button compact primary">添加</button><button type="button" class="button compact" data-action="view-wx-dkbranch" data-id="">取消</button><p class="sub-error" role="alert" hidden></p></form>`;
}
function dkKidsSection(c){
  const kids = planKids(c.id), can = dkCanBranch(c), open = dk.branch===`w:${c.id}`;
  const rows = kids.map(k=>{
    const span = planSpan(k);
    return `<li class="fp-row fp-krow is-${k.status}${planLate(k) ? ' is-late' : ''}" role="button" tabindex="0" data-action="view-plan-card" data-id="${k.id}"><span class="fp-c fp-name">${planGlyph(k)}<span class="fp-text"><span class="fp-title"><strong>${esc(planT(k.title))}</strong>${k.unit ? `<span class="fp-in">${esc(k.unit)}</span>` : ''}</span></span></span><span class="fp-c fp-owner">${planWho(k.owner_id,true)}</span><span class="fp-c fp-plan">${planRange(span.start,span.due)}</span><span class="fp-c fp-state">${planTag(k)}</span></li>`;
  }).join('');
  const add = !can ? '' : open ? dkBranchForm(c,'w') : `<button type="button" class="dk-addbtn" data-action="view-wx-dkbranch" data-id="w:${c.id}">${icon('plus')}<span>添加分支</span></button>`;
  if(!kids.length && !can) return '';
  const lead = kids.length ? '' : '<p class="dk-explain">这一步里有几件可以同时做的事（例如几种图纸），就分成分支：每个分支有自己的负责人和日期，全部完成，这一步自动完成。</p>';
  return `<section class="detail-section fp-kids dk-kids"><h3><span>分支</span>${kids.length ? `<b class="th-n">${kids.filter(planClosed).length}/${kids.length}</b>` : ''}</h3>${lead}${rows ? `<ul class="fp-list fp-kidlist">${rows}</ul>` : ''}${add}</section>`;
}
document.addEventListener('submit',event=>{
  const form = event.target;
  if(!form.dataset?.dkAddkid) return;
  event.preventDefault();event.stopImmediatePropagation();
  const c = planOf(form.dataset.dkAddkid), error = form.querySelector('.sub-error'), raw = form.elements.title.value.trim();
  if(!c) return;
  if(!raw){error.textContent = dkT('请填写分支名称。');error.hidden = false;form.elements.title.focus();return;}
  // 英文界面下，常用类型列出的是译名：存的时候换回原来的名称，中文界面的人看到的才对。
  const title = (PLAN_TYPES[c.kind] || []).find(t=>planT(t)===raw) || raw;
  const submit = form.querySelector('[type=submit]');
  submit.disabled = true;error.hidden = true;
  api('plan',{method:'POST',body:{parent_id:c.id,titles:[title],unit:'',discipline:form.elements.discipline.value,owner_id:null,start_at:'',due_at:''}})
    .then(async()=>{
      await planReload();
      if(planOf(c.id)) await planLoad(c.id,true);
      // 加完一个接着加下一个：输入框留着，光标回到名称上。
      refreshViews();
      if(dialog.open && dialog.dataset.view===`plan:${c.id}`) planCardPaint(c.id);
      document.querySelector(`form[data-dk-addkid="${c.id}"] [name=title]`)?.focus({preventScroll:true});
      showToast('分支已添加。负责人和日期点开分支再填。');
    }).catch(problem=>{error.textContent = problem.message;error.hidden = false;}).finally(()=>{if(submit.isConnected) submit.disabled = false;});
},true);
document.addEventListener('keydown',event=>{
  if(event.key==='Escape' && event.target.closest?.('form[data-dk-addkid]')){event.preventDefault();event.stopPropagation();dk.branch = null;const id = Number(event.target.closest('form').dataset.dkAddkid);refreshViews();if(dialog.open && dialog.dataset.view===`plan:${id}`) planCardPaint(id);}
},true);

/* ---------- 8. 点击 ---------- */
{
  const act0 = wkViewAction;
  wkViewAction = function(button,name,id){
    switch(name){
      // 流程图的方框、表格的一行、概览的圆点：都打开同一个步骤窗口，页面不再往下展开。
      case 'pick': case 'open': case 'pop': wkStepPop(id);return true;
      case 'dksubmit': dkSubmit(String(id).includes(':') ? id : `s:${id}`);return true;
      case 'dkdrop': {
        const d = state.drawings.find(x=>x.id===Number(id));
        if(!d) return true;
        api(`drawings/${encodeURIComponent(id)}/discard`,{method:'POST',body:{}}).then(async()=>{
          state = await api('state');todoBaseline = todoMap(state);
          const view = dialog.dataset.view || '';
          if(view.startsWith('plan:') && planOf(view.slice(5))){await planLoad(view.slice(5),true);planCardPaint(view.slice(5));}
          else if(view.startsWith('task:')) dkPaint(`t:${view.slice(5)}`);
          refreshViews();
          showToast('草稿已移除');
        }).catch(error=>showToast(error.message,true));
        return true;
      }
      case 'dkbranch': {
        dk.branch = id || null;
        const view = dialog.dataset.view || '';
        if(dialog.open && view.startsWith('plan:')) planCardPaint(view.slice(5));else render();
        if(id) document.querySelector(`form[data-dk-addkid="${String(id).split(':')[1]}"] [name=title]`)?.focus({preventScroll:true});
        return true;
      }
      case 'dkphase': dk.phase.set(String(viewState.pid),id);render();return true;
      default: return act0(button,name,id);
    }
  };
}

/* ---------- 9. 流程图重画 ----------
   一个阶段一条道。道里的步骤从左往右排，箭头连着；放不下就换行。
   步骤卡片只写要紧的：名称、负责人、日期，有事才多一行（逾期、在等谁审批）。占阶段的比重不写在卡片上（容易被看成进度）。
   有分支的步骤，下面伸出一根竖线，再横着一排分支卡片，像组织架构图；最后一张是「添加分支」，点了就在原地打名称、选专业。
   图例放在最上面。点任何一张卡片都打开同一个步骤窗口。 */
function dkWhen(c){
  if(c.status==='skipped') return '<span class="fp-none">本项目不需要</span>';
  if(c.status==='done') return c.actual_end ? `<span>${planDay(c.actual_end)} 完成</span>` : '<span>已完成</span>';
  const s = planSpan(c);
  return planRange(s.start,s.due);
}
function dkFlowFlag(c){
  if(c.status==='check' || c.status==='review'){const m = member(c.holder_id);return `<span class="dkf-flag is-wait">${m ? `等${esc(m.name)}${c.status==='check' ? '校对' : '审核'}` : '审批中'}</span>`;}
  if(planLate(c)) return `<span class="dkf-flag is-late">逾期 ${-planLeft(c)} 天</span>`;
  if(c.status==='active'){const left = planLeft(c);return `<span class="dkf-flag is-run">${left!=null && left <= 7 ? (left===0 ? '今天到期' : `进行中 · 剩 ${left} 天`) : '进行中'}</span>`;}
  return '';
}
function dkPerson(id){
  const m = id!=null ? member(id) : null;
  return m ? `<span class="dkf-who">${avatar(m)}<span>${esc(m.name)}</span></span>` : '<span class="dkf-who is-none"><span class="avatar" aria-hidden="true">?</span><span>未指定</span></span>';
}
function dkKidCard(k){
  const dim = wkFiltered() && !wkHit(k);
  return `<li class="dkf-kid${dim ? ' is-dim' : ''}"><button type="button" class="dkf-kcard is-${k.status}${planLate(k) ? ' is-late' : ''}" data-action="view-wx-pick" data-id="${k.id}" title="${esc(planTitle(k))}"><span class="dkf-t">${planGlyph(k)}<strong>${esc(planT(k.title))}</strong></span>${k.unit ? `<small class="dkf-unit">${esc(k.unit)}</small>` : ''}${dkPerson(k.owner_id)}<span class="dkf-date">${dkWhen(k)}</span>${dkFlowFlag(k)}</button></li>`;
}
function dkKidsPerRow(){
  const body = document.querySelector('.xs-body.is-flow .dkf-body') || document.querySelector('.xs-body');
  const W = body?.clientWidth || dk.flowW || Math.max(600,window.innerWidth-300);
  dk.flowW = W;
  // 道里左右各留 16，步骤往右让 30 画箭头，分支再往右让 48 画那根竖线；一张分支卡片最窄 168（窄屏 152），间隔 12。
  const room = W-32-30-48, card = W <= 780 ? 152 : 168;
  return Math.max(2,Math.floor((room+12)/(card+12)));
}
let dkFlowSize = 0;
window.addEventListener('resize',()=>{
  if(!document.querySelector('.dkf')) return;
  clearTimeout(dkFlowSize);
  dkFlowSize = setTimeout(()=>{const before = dkKidsPerRow();dk.flowW = 0;if(document.querySelector('.dkf-kids') && dkKidsPerRow()!==before) render();},180);
});
function dkMiniFaces(kids){
  const people = [...new Set(kids.map(k=>k.owner_id).filter(id=>id!=null))].map(member).filter(Boolean);
  if(!people.length) return '';
  return `<span class="pc-faces">${people.slice(0,3).map(m=>`<span class="pc-face" title="${esc(m.name)}">${avatar(m)}</span>`).join('')}${people.length > 3 ? `<span class="pc-more">+${people.length-3}</span>` : ''}</span>`;
}
function dkFlowCol(c,reached){
  const kids = planBranchy(c) ? planKids(c.id) : [], can = dkCanBranch(c), open = dk.branch===`f:${c.id}`;
  const dim = wkFiltered() && !(kids.length ? kids.some(wkHit) : wkHit(c));
  const who = kids.length ? `<span class="dkf-who" title="${esc(dkT(`${kids.filter(planClosed).length}/${kids.length} 个分支完成`))}">${dkMiniFaces(kids)}<span>${dkT(`分支 ${kids.filter(planClosed).length}/${kids.length}`)}</span></span>` : dkPerson(c.owner_id);
  const node = `<button type="button" class="dkf-node is-${c.status}${planLate(c) ? ' is-late' : ''}" data-action="view-wx-pick" data-id="${c.id}" title="${esc(planTitle(c))}"><span class="dkf-t">${planGlyph(c)}<strong>${esc(planT(c.title))}</strong></span>${who}<span class="dkf-date">${dkWhen(c)}</span>${dkFlowFlag(c)}${c.mode==='approval' || c.mode==='shared' || c.optional ? `<span class="dkf-rules">${planRuleBadge(c)}</span>` : ''}</button>`;
  /* 有分支的步骤自己占一行，靠左：一根竖线从步骤卡片往下，每一行分支一条横线，分支卡片挂在横线下面，一行放不下就再起一行；
     竖线最下面是「添加分支」，点了就在原地打名称、选专业。连线全用 CSS 画，不用量尺寸。 */
  // 分几行时各行尽量一样多（5 张、一行放得下 4 张：排成 3 + 2，不排成 4 + 1）。
  const cards = kids.map(dkKidCard), fit = dkKidsPerRow(), per = Math.max(1,Math.ceil(cards.length/Math.ceil(cards.length/fit))), rows = [];
  for(let i = 0; i < cards.length; i += per) rows.push(cards.slice(i,i+per));
  const addRow = !can ? '' : open ? `<div class="dkf-krow is-add is-form">${dkBranchForm(c,'f')}</div>` : `<div class="dkf-krow is-add"><button type="button" class="dkf-add" data-action="view-wx-dkbranch" data-id="f:${c.id}">${icon('plus')}<span>添加分支</span></button></div>`;
  const tree = kids.length || open ? `<div class="dkf-kids" style="--dk-per:${per}">${rows.map(r=>`<ul class="dkf-krow">${r.join('')}</ul>`).join('')}${addRow}</div>`
    : can ? `<button type="button" class="dkf-sprout" data-action="view-wx-dkbranch" data-id="f:${c.id}" title="把这一步分成几件可以同时做的事">${icon('branch')}<span>添加分支</span></button>` : '';
  return `<li class="dkf-col${reached ? ' is-reached' : ''}${dim ? ' is-dim' : ''}${kids.length || open ? ' has-kids' : ''}">${node}${tree}</li>`;
}
function wkFlow(p){
  let before = true, side = 0;
  const lanes = planPhases(p.id).map((ph,i)=>{
    const cards = planTop(p.id,ph.key), pct = planPhasePct(p.id,ph.key), entered = before;
    if(!cards.length) return '';
    const parallel = (state.plan_flows?.[p.id]?.templates || []).length && ph.key!=='kickoff';
    let reach = parallel ? planTop(p.id,'kickoff').every(planClosed) : before;
    const cols = cards.map(c=>{const html = dkFlowCol(c,reach);reach = reach && planClosed(c);return html;}).join('');
    if(!parallel) before = reach;
    const par = parallel && side++ > 0;
    const done = cards.filter(planClosed).length;
    return `<section class="dkf-lane${entered || parallel ? ' is-reached' : ''}" aria-label="${esc(ph.title)}"><header class="dkf-head"><span class="fp-ph-no">${i+1}</span><h3>${esc(ph.title)}</h3><span class="dkf-sub">${par ? '和上一阶段同时进行' : `占项目 ${ph.share}%`}</span><span class="grow"></span><span class="dkf-count">${done}/${cards.length} 步完成</span>${pctBar(pct,'fp-ph-bar')}<b class="fp-phase-pct">${pct}%</b></header><div class="dkf-body"><ol class="dkf-track">${cols}</ol></div></section>`;
  }).join('');
  const legend = `<div class="dk-legend" aria-label="图例"><span><i class="st-ico" aria-hidden="true"></i>待开始</span><span><i class="st-ico blue" aria-hidden="true"></i>进行中</span><span><i class="st-ico green" aria-hidden="true"></i>已完成</span><span><i class="st-ico red" aria-hidden="true"></i>逾期</span><span class="dk-lg-sep" aria-hidden="true"></span><span><i class="dk-lg-line is-on" aria-hidden="true"></i>前面的步骤都已完成</span><span><i class="dk-lg-line" aria-hidden="true"></i>前面还有没做完的</span></div>`;
  return `<section class="fp-flow dkf" aria-label="流程">${legend}${lanes}</section>`;
}

/* ---------- 10. 甘特图 ----------
   · 点一下条（不拖）打开这个步骤的窗口；拖动照旧改日期。
   · 工具条上有一个看得见的「添加里程碑」按钮；里程碑一行一直在最上面，没有的时候写一句它是干什么的。
   · 「改期时后面的步骤一起顺延」挪到了计划上面那一排（表格里改日期也按它办）。
   · 操作提示和图例都在图的上面。 */
{
  const gantt1 = wkGantt;
  wkGantt = function(p){
    let html = gantt1(p);
    const can = wkMileCan(p);
    html = html.replace(/<label class="xs-tog"[^>]*><input type="checkbox" data-wx-shift[^>]*><span>[^<]*<\/span><\/label>/,'');
    if(can) html = html.replace('<span class="grow"></span><div class="gt-legend',`<button type="button" class="button compact dk-mile-btn" data-action="view-wx-mile" data-id="" data-project="${p.id}">${icon('flag')}<span>添加里程碑</span></button><span class="grow"></span><div class="gt-legend`);
    html = html.replace(/<button type="button" class="wg-m-add"[^>]*>[\s\S]*?<\/button>/,'');
    if(!wkMiles(p.id).length && can) html = html.replace(/(<li class="wg-ph wg-ms"><div class="wg-name"><strong>里程碑<\/strong><\/div><div class="wg-track" style="width:[0-9.]+px">)/,`$1<span class="wg-m-none" style="left:${Math.max(0,dayGap(wkGanttRange(p,wkShown(p.id).flatMap(({c,kids})=>[c,...kids])).min,dayOf(todayDate()))*(wkZoom()==='week' ? 12 : 26)+40)}px">还没有里程碑。出厂试验、发货这类日子可以加进来。</span>`);
    const hint = /<p class="xs-hint">[\s\S]*?<\/p>$/.exec(html);
    if(hint){
      html = html.slice(0,hint.index);
      const tip = wkManager(p.id) || planCards(p.id).some(wkEditable) ? '拖动条改日期，拖两头只改开始或完成。点一下条，打开这个步骤。' : '点一下条，打开这个步骤。';
      html = html.replace('<div class="wg" ',`<p class="xs-hint dk-hint">${icon('grip')}<span>${tip}</span></p><div class="wg" `);
    }
    return html;
  };
}
document.addEventListener('click',event=>{
  const bar = event.target.closest?.('.wg-bar[data-wg]');
  if(!bar || wk.dragged || event.target.closest('.wg-h')) return;
  wkStepPop(bar.dataset.wg);
});

/* ---------- 11. 里程碑 ----------
   里程碑是项目必须赶上的关键日子，例如客户确认图纸、出厂试验、发货。它不派给谁做，只用来对照计划：甘特图上是一个菱形加一条竖线，
   概览和流程、表格上面是一排。添加就在这一排里直接填名称和日期，不弹窗；点一个已有的里程碑可以改或删。 */
function dkMileForm(p){
  return `<form class="dk-mileform" data-dk-mile="${p.id}" novalidate><label class="dk-mf"><span>名称</span><input name="title" maxlength="60" autocomplete="off" placeholder="例如：客户确认图纸" required></label><label class="dk-mf dk-mf-d"><span>日期</span><input type="date" name="due_at" required></label><button type="submit" class="button primary compact">添加</button><button type="button" class="button compact" data-action="view-wx-dkmile" data-id="">取消</button><p class="sub-error" role="alert" hidden></p></form>`;
}
function wkMileStrip(p){
  const list = wkMiles(p.id), can = wkMileCan(p), open = dk.mile===p.id;
  if(!list.length && !can) return '';
  const add = can && !open ? `<button type="button" class="button compact dk-mile-btn" data-action="view-wx-dkmile" data-id="${p.id}">${icon('plus')}<span>添加里程碑</span></button>` : '';
  const explain = !list.length && !open ? '<p class="dk-ms-x">项目必须赶上的关键日子，例如出厂试验、发货。</p>' : '';
  return `<section class="dk-ms" aria-label="里程碑"><header><h4>${icon('flag')}<span>里程碑</span>${list.length ? `<b class="th-n">${list.length}</b>` : ''}</h4><span class="grow"></span>${add}</header>${explain}${list.length ? `<div class="dk-ms-list">${list.map(wkMileChip).join('')}</div>` : ''}${open ? dkMileForm(p) : ''}</section>`;
}
function wkMileChip(m){
  const tone = wkMileTone(m), tip = m.note ? ` title="${esc(m.note)}"` : '';
  const inner = `<i class="xm-d is-${tone}" aria-hidden="true"></i><span class="xm-t">${esc(m.title)}</span><em>${planDay(m.due_at)}</em><small class="is-${tone}">${wkMileWhen(m)}</small>`;
  return m.can_edit ? `<button type="button" class="xm-chip dk-chip is-${tone}" data-action="view-wx-mile" data-id="${m.id}" data-project="${m.project_id}"${tip}>${inner}</button>` : `<span class="xm-chip dk-chip is-${tone}"${tip}>${inner}</span>`;
}
function wkMileOpen(pid,id){
  const m = id ? (state.plan_milestones || []).find(x=>x.id===Number(id)) : null, p = project(Number(m ? m.project_id : pid));
  if(!p) return;
  if(!m){dk.mile = p.id;if(typeof viewState==='object' && !['dash','plan'].includes(viewState.ptab || 'dash')){viewState.ptabNext = 'plan';viewState.ptab = 'plan';}refreshViews();document.querySelector(`form[data-dk-mile="${p.id}"] [name=title]`)?.focus();return;}
  const content = `<p class="fp-form-tip">项目必须赶上的关键日子。到了就勾上「已经达成」。</p>${field('title','名称',m.title,{required:true,attrs:'maxlength="60" autocomplete="off"'})}${field('due_at','日期',m.due_at,{type:'date',required:true})}${field('note','说明（可不填）',m.note || '',{attrs:'maxlength="200" autocomplete="off" placeholder="例如：客户在现场验收"'})}<label class="fp-check"><input type="checkbox" name="done"${m.done_at ? ' checked' : ''}><span>已经达成</span></label>`;
  openDialog('编辑里程碑',content,{form:'wk-mile',id:m.id,projectId:p.id,footer:`<button type="button" class="button danger xm-del" data-action="view-wx-miledel" data-id="${m.id}">删除</button><span class="grow"></span>${btn('取消','close')}<button type="submit" class="button primary">保存</button>`});
}
function wkMileWhen(m){
  if(m.done_at) return '已达成';
  const left = dayGap(dayOf(todayDate()),dayOf(m.due_at));
  return left===0 ? '今天' : left > 0 ? `还有 ${left} 天` : `已过 ${-left} 天`;
}
document.addEventListener('submit',event=>{
  const form = event.target;
  if(!form.dataset?.dkMile) return;
  event.preventDefault();event.stopImmediatePropagation();
  const pid = Number(form.dataset.dkMile), error = form.querySelector('.sub-error'), title = form.elements.title.value.trim(), due = form.elements.due_at.value;
  const fail = text => {error.textContent = dkT(text);error.hidden = false;};
  if(!title){fail('请填写里程碑的名称。');form.elements.title.focus();return;}
  if(!due || due < '2000-01-01'){fail('请填写里程碑的日期。');form.elements.due_at.focus();return;}
  const submit = form.querySelector('[type=submit]');submit.disabled = true;
  api(`projects/${encodeURIComponent(pid)}/milestones`,{method:'POST',body:{title,due_at:due,note:''}}).then(async()=>{
    dk.mile = null;await planReload();refreshViews();showToast('里程碑已添加，甘特图上也标出来了');
  }).catch(problem=>{fail(problem.message);submit.disabled = false;});
},true);

/* ---------- 12. 概览：各阶段排成一行，正在做的那一段宽一些、标出来 ----------
   上面不再有「计划排到」「交付日期」三个大格子（交付日期页面顶上已经有了）：只留一行小字——步骤完成几个、逾期几个、离交付还有几天。
   窄屏时正在做的那一段占满一行，其余的排在下面。 */
function wkOverview(p){
  if(!planHas(p.id)) return '';
  const leafs = planCards(p.id).filter(planLeaf), ready = planReady(p.id), late = leafs.filter(planLate).length;
  const left = p.due_at && p.status!=='closed' ? dayGap(dayOf(todayDate()),dayOf(p.due_at)) : null;
  const facts = [`<span>${dkT(`${leafs.filter(planClosed).length}/${leafs.length} 个步骤完成`)}</span>`,late ? `<span class="is-bad">${dkT(`${late} 个步骤逾期`)}</span>` : '',left==null ? '' : left >= 0 ? `<span>${dkT(`离交付还有 ${left} 天`)}</span>` : `<span class="is-bad">${dkT(`交付已过 ${-left} 天`)}</span>`].filter(Boolean).join('');
  const lanes = planPhases(p.id).map(ph=>({ph,tops:planTop(p.id,ph.key)})).filter(x=>x.tops.length);
  const openOf = tops => tops.flatMap(c=>planGrouped(c) ? planKids(c.id) : [c]).filter(planOpen);
  const auto = p.status==='closed' ? null : lanes.find(x=>openOf(x.tops).some(c=>c.status!=='todo')) || lanes.find(x=>openOf(x.tops).length) || null;
  const chosen = dk.phase.get(String(p.id)), focus = lanes.find(x=>x.ph.key===chosen) || auto;
  const when = c => planLate(c) ? `<em class="is-late">逾期 ${-planLeft(c)} 天</em>` : planDue(c) ? `<em>${planDay(planDue(c))}</em>` : '<em class="fp-none">未排期</em>';
  const line = c => {
    const parent = c.parent_id!=null ? planOf(c.parent_id) : null, m = c.owner_id!=null ? member(c.owner_id) : null;
    return `<button type="button" class="wo-step" data-action="view-wx-pop" data-id="${c.id}">${planGlyph(c)}<span class="wo-step-t">${parent ? `<small>${esc(planT(parent.title))}</small>` : ''}<span>${esc(planT(c.title))}</span></span>${m ? `<span class="wo-face" title="${esc(m.name)}">${avatar(m)}</span>` : `<span class="wo-face fp-none">${wkT('未指定')}</span>`}${when(c)}</button>`;
  };
  const dotTip = c => esc(`${planTitle(c)}｜${planT(planStepTone(c)==='late' ? '逾期' : PLAN_LABEL[c.status])}${planDue(c) ? `｜${planDue(c)}` : ''}`);
  const card = ({ph,tops}) => {
    const isFocus = focus && ph.key===focus.ph.key, isNow = auto && ph.key===auto.ph.key, open = openOf(tops), pct = planPhasePct(p.id,ph.key);
    const now = open.find(c=>c.status!=='todo') || open[0], next = open.find(c=>c!==now);
    const head = `<header>${isNow ? '<span class="wo-cur">当前阶段</span>' : ''}<h4>${esc(ph.title)}</h4><span class="wo-count">${tops.filter(planClosed).length}/${tops.length}</span>${isFocus ? `${pctBar(pct,'wo-bar')}<b class="wo-pct">${pct}%</b>` : ''}</header>`;
    if(!isFocus){
      // 没放大的阶段：标题一行（点一下就把这一段放大）、一条进度、下面列出这一段的每一步，点哪一步开哪一步。
      const rows = tops.map(c=>`<li><button type="button" class="wo-mini is-${planStepTone(c)}" data-action="view-wx-pop" data-id="${c.id}" title="${dotTip(c)}">${planGlyph(c)}<span>${esc(planT(c.title))}</span></button></li>`).join('');
      return `<section class="wo-lane dk-small" aria-label="${esc(ph.title)}"><header class="dk-pick" role="button" tabindex="0" data-action="view-wx-dkphase" data-id="${esc(ph.key)}" title="放大这一段，看每一步的负责人和日期">${isNow ? '<span class="wo-cur">当前阶段</span>' : ''}<h4>${esc(ph.title)}</h4><span class="wo-count">${tops.filter(planClosed).length}/${tops.length}</span><span class="dk-pick-go" aria-hidden="true">${icon('expand')}</span></header>${pctBar(pct,'wo-bar')}<ol class="wo-minis">${rows}</ol></section>`;
    }
    const node = c => {
      const tone = planStepTone(c), kids = planGrouped(c) ? planKids(c.id) : [], m = !kids.length && c.owner_id!=null ? member(c.owner_id) : null, lateKids = kids.filter(planLate).length;
      const sub = c.status==='skipped' ? '<em>不需要</em>' : c.status==='done' ? `<em>${c.actual_end ? planDay(c.actual_end) : '已完成'}</em>` : lateKids ? `<em class="is-late">逾期 ${lateKids} 项</em>` : when(c);
      return `<li class="is-${tone}"><button type="button" class="wo-node" data-action="view-wx-pop" data-id="${c.id}" title="${dotTip(c)}"><span class="wo-dot is-${tone}" aria-hidden="true"></span><span class="wo-node-t">${esc(planT(c.title))}</span><span class="wo-node-s">${m ? `<span class="wo-face" title="${esc(m.name)}">${avatar(m)}</span>` : ''}${kids.length ? `<b>${kids.filter(planClosed).length}/${kids.length}</b>` : ''}${sub}</span></button></li>`;
    };
    return `<section class="wo-lane is-focus dk-big${isNow ? '' : ' is-picked'}" aria-label="${esc(ph.title)}">${head}<ol class="wo-track" style="--wo-k:${tops.length}">${tops.map(node).join('')}</ol><div class="wo-nows">${now ? `<div class="wo-now"><span class="wo-k">${now.status==='todo' ? '下一步' : '现在'}</span>${line(now)}</div>` : ''}${next ? `<div class="wo-now is-next"><span class="wo-k">再下一步</span>${line(next)}</div>` : ''}${!now ? `<p class="wo-done">${icon('check')}<span>这一段已经做完。</span></p>` : ''}</div></section>`;
  };
  const manager = wkManager(p.id);
  const start = ready ? '' : `<p class="wo-start">${icon('gantt')}<span>${manager ? '这个项目还没有排计划：填上交底日期，步骤的日期会按标准工期排好。' : '项目负责人排好计划以后，这里显示每一段走到哪一步。'}</span>${manager && p.status!=='closed' ? `<button type="button" class="button compact primary" data-action="view-wx-layout" data-id="${p.id}">${icon('calendar')}<span>按交底日期排期</span></button>` : ''}</p>`;
  const cols = lanes.map(x=>focus && x.ph.key===focus.ph.key ? 'minmax(0,2.4fr)' : 'minmax(0,1fr)').join(' ');
  return `<section class="wo dk-wo" aria-label="阶段进度"><header class="wo-head"><h3>阶段进度</h3><span class="wo-flow">${esc(wkFlowName(p.id))}</span><span class="dk-wo-facts">${facts}</span><span class="grow"></span><button type="button" class="text-button" data-action="view-ptab" data-id="plan">打开计划</button></header>${start}<div class="dk-lanes${lanes.length > 2 ? ' dk-many' : ''}" style="--dk-cols:${cols};--dk-n:${lanes.length}">${lanes.map(card).join('')}</div>${wkMileStrip(p)}</section>`;
}
{
  const tab0 = projectPlanTab;
  projectPlanTab = function(p){
    const html = tab0(p);
    if(!planHas(p.id) || (wkView()==='gantt' && dk.mile!==p.id)) return html;
    if(/<section class="[^"]*\bdk-ms\b/.test(html)) return html;   // 表格那一页自己已经带了里程碑一栏，不再放第二份
    return html.replace('<div class="xs-body',`${wkMileStrip(p)}<div class="xs-body`);
  };
  const act1 = wkViewAction;
  wkViewAction = function(button,name,id){
    if(name==='dkmile'){dk.mile = id ? Number(id) : null;refreshViews();if(id) document.querySelector(`form[data-dk-mile="${id}"] [name=title]`)?.focus();return true;}
    return act1(button,name,id);
  };
}

/* ---------- 13. 表格 ----------
   一行点开就是步骤窗口（行前面的小箭头去掉了：页面不再往下展开）。表格里改日期也按「改期时后面的步骤一起顺延」办，不问原因。 */
{
  const cell0 = wkCellSave;
  wkCellSave = async function(el){
    const name = el.dataset.xs;
    if(name!=='start_at' && name!=='due_at') return cell0(el);
    const c = planOf(el.dataset.id);
    if(!c || el.value===(c[name] || '')) return;
    let start = name==='start_at' ? el.value : c.start_at, due = name==='due_at' ? el.value : c.due_at;
    if(start && due && start > due){
      if(name==='due_at'){showToast('计划完成日期不能早于计划开始日期。',true);wkRepaint();return;}
      due = wkShiftKey(start,c.start_at && c.due_at ? dayGap(dayOf(c.start_at),dayOf(c.due_at)) : 0);
    }
    try{const saved = await dkSaveDates(c,start,due,true);if(saved?.shifted) showToast(`已保存，后面 ${saved.shifted} 个步骤一起顺延了`);}
    catch(error){showToast(error.message,true);}
    wkRepaint();
  };
}

/* ---------- 14. 新建项目第三步：一个阶段可以选几个人 ----------
   先给每个阶段选人（可以多选），再在下面给每个步骤从这几个人里挑一个；只选一个人时，这一段的步骤都交给他。
   这样一个阶段由两三个人分着做，建好项目时就已经分好，不用进计划表一格一格改。 */
function dkWizTeam(w,key){(w.team ||= {});return (w.team[key] ||= (Number(w.owners?.[key]) ? [Number(w.owners[key])] : []));}
function dkWizRows(ph){
  const out = [];
  for(const s of ph.steps){
    if(s.kids.length) s.kids.forEach((k,i)=>out.push({key:`${ph.key}:${s.key}:${i+1}`,title:k.title,parent:s.title}));
    else out.push({key:`${ph.key}:${s.key}`,title:s.title});
  }
  return out;
}
function dkWizOwnerOf(w,ph,key){const team = dkWizTeam(w,ph.key), own = Number(w.stepOwner?.[key]);return team.includes(own) ? own : team[0] || null;}
function wkWizOwners(w){
  const disc = Object.fromEntries(wkTemplates().filter(t=>t.kind==='area').map(t=>[t.key,t.discipline]));
  return wkWizSteps(w).map(ph=>{
    const team = dkWizTeam(w,ph.key), rows = dkWizRows(ph), d = disc[ph.key] || '';
    const all = wkPeople(), first = d ? all.filter(m=>wkDiscOf(m)===d) : [], rest = all.filter(m=>!first.includes(m));
    const box = m => `<label class="dkw-opt"><input type="checkbox" data-dkw-team="${esc(ph.key)}" value="${m.id}"${team.includes(m.id) ? ' checked' : ''}>${avatar(m)}<span>${esc(m.name)}</span><small>${esc(m.team || '')}</small></label>`;
    const list = `${first.length ? `<p class="dkw-grp">${esc(wkT(d))}</p>${first.map(box).join('')}<p class="dkw-grp">${wkT('其他人')}</p>` : ''}${rest.map(box).join('')}`;
    const chips = team.map(id=>member(id)).filter(Boolean).map(m=>`<span class="dkw-chip">${avatar(m)}<span>${esc(m.name)}</span><button type="button" data-dkw-drop="${esc(ph.key)}" data-id="${m.id}" aria-label="${esc(wkT('移除'))} ${esc(m.name)}">${icon('close')}</button></span>`).join('');
    const pick = `<details class="menu dkw-menu"${w.openTeam===ph.key ? ' open' : ''} data-dkw-menu="${esc(ph.key)}"><summary class="button compact">${icon('plus')}<span>${team.length ? '加人' : '选人'}</span></summary><div class="menu-list dkw-list" role="group" aria-label="${esc(ph.title)}"><div class="dkw-find">${icon('search')}<input type="search" data-dkw-find="${esc(ph.key)}" placeholder="搜索姓名或专业" aria-label="搜索姓名或专业" autocomplete="off"></div>${list}<p class="dkw-none" hidden>没有符合的人。</p></div></details>`;
    const steps = team.length > 1 ? `<table class="dkw-steps"><tbody>${rows.map(r=>`<tr><th scope="row">${r.parent ? `<small>${esc(planT(r.parent))}</small>` : ''}<span>${esc(planT(r.title))}</span></th><td><select data-dkw-step="${esc(r.key)}" data-ph="${esc(ph.key)}" aria-label="${esc(planT(r.title))}">${team.map(id=>option(id,memberName(id),dkWizOwnerOf(w,ph,r.key))).join('')}</select></td></tr>`).join('')}</tbody></table>`
      : `<p class="dkw-note">${team.length ? dkT(`这一段的 ${rows.length} 个步骤都交给${memberName(team[0])}。多选几个人，就可以一步一步分。`) : '先不定负责人也可以，之后在计划里排。'}</p>`;
    return `<section class="dkw-ph" data-dkw-ph="${esc(ph.key)}"><header><h4>${esc(ph.title)}</h4><span class="dkw-n">${rows.length} 个步骤</span></header><div class="dkw-team">${chips}${pick}</div>${steps}</section>`;
  }).join('');
}
{
  const html0 = wkWizHtml;
  wkWizHtml = function(w){
    return html0(w).replace('<p class="wz-note">选了人，这一段的步骤先都交给他；之后可以在计划表里逐步换人。</p>','<p class="wz-note">每个阶段选做这一段的人，可以选几个；选了几个人时，下面给每个步骤挑一个。之后在计划里也能换人。</p>')
      .replace('<div class="form-grid" id="wz-owners">','<div class="dkw" id="wz-owners">');
  };
  const read0 = wkWizRead;
  wkWizRead = function(){
    const w = read0();
    // 这一版不再有每个阶段一个下拉框：上面读到的 owners 不作数，用多选的结果。
    if(w){w.owners = {};for(const [key,ids] of Object.entries(w.team || {})) if(ids.length) w.owners[key] = ids[0];}
    return w;
  };
}
function dkWizRepaint(){
  const w = wk.wiz, box = document.getElementById('wz-owners');
  if(!w || !box) return;
  const top = box.closest('.dialog-body')?.scrollTop || 0;
  box.innerHTML = wkWizOwners(w);
  const body = box.closest('.dialog-body');if(body) body.scrollTop = top;
  dkWizFind();
}
// 人员清单里的搜索：按屏幕上看到的字（姓名、专业）筛；勾了人重画以后，搜索的字还在。
function dkWizFind(input){
  const w = wk.wiz;
  if(!w) return;
  if(input) w.find = input.value;
  const menu = document.querySelector('details[open].dkw-menu');
  if(!menu) return;
  const field = menu.querySelector('[data-dkw-find]'), q = String(w.find || '').trim().toLowerCase();
  if(field && !input){field.value = w.find || '';if(q) field.focus();}
  let shown = 0;
  for(const opt of menu.querySelectorAll('.dkw-opt')){const hit = !q || opt.textContent.toLowerCase().includes(q);opt.hidden = !hit;if(hit) shown++;}
  for(const grp of menu.querySelectorAll('.dkw-grp')) grp.hidden = !!q;
  const none = menu.querySelector('.dkw-none');if(none) none.hidden = shown > 0;
}
document.addEventListener('input',event=>{if(event.target.matches?.('[data-dkw-find]')) dkWizFind(event.target);});
document.addEventListener('change',event=>{
  const el = event.target, w = wk.wiz;
  if(!w) return;
  if(el.matches?.('[data-dkw-team]')){
    const key = el.dataset.dkwTeam, team = dkWizTeam(w,key), id = Number(el.value);
    if(el.checked){if(!team.includes(id)) team.push(id);}else team.splice(team.indexOf(id),1);
    w.openTeam = key;dkWizRepaint();
    document.querySelector(`[data-dkw-team="${CSS.escape(key)}"][value="${id}"]`)?.focus({preventScroll:true});
    return;
  }
  if(el.matches?.('[data-dkw-step]')){(w.stepOwner ||= {})[el.dataset.dkwStep] = Number(el.value);}
});
document.addEventListener('click',event=>{
  const drop = event.target.closest?.('[data-dkw-drop]'), w = wk.wiz;
  if(drop && w){const team = dkWizTeam(w,drop.dataset.dkwDrop);team.splice(team.indexOf(Number(drop.dataset.id)),1);w.openTeam = null;dkWizRepaint();return;}
  const sum = event.target.closest?.('.dkw-menu>summary');
  if(sum && w){const key = sum.parentElement.dataset.dkwMenu;w.openTeam = sum.parentElement.open ? null : key;w.find = '';if(w.openTeam) setTimeout(()=>sum.parentElement.querySelector('[data-dkw-find]')?.focus(),30);}
});
async function wkWizSubmit(form){
  const w = wkWizRead(), submit = form.querySelector('[type=submit]');
  for(const step of [0,1,2]){
    const problem = wkWizCheck(step);
    if(problem){w.step = step;wkWizPaint();return wkWizError(problem);}
  }
  const keys = w.mode==='area' ? wkTemplates().filter(t=>t.kind==='area' && w.areas.has(t.key)).map(t=>t.key) : ['standard'];
  const phases = wkWizSteps(w), owners = {};
  for(const ph of phases){
    const team = dkWizTeam(w,ph.key);
    if(!team.length) continue;
    owners[ph.key] = team[0];
    if(team.length > 1) for(const r of dkWizRows(ph)){const id = dkWizOwnerOf(w,ph,r.key);if(id) owners[r.key] = id;}
  }
  const body = {code:w.code,name:w.name,description:w.description,status:'active',due_at:w.due,kickoff_at:w.kickoff,templates:keys,hours_basis:w.basis,owners,plan_dates:w.dates || {},
    reviewer_id:Number(w.route.reviewer_id) || null,approver_id:Number(w.route.approver_id) || null,stamper_id:Number(w.route.stamper_id) || null,co_reviewers:[],co_approvers:[]};
  if(submit) submit.disabled = true;
  try{
    const result = await api('projects',{method:'POST',body});
    await wkReload();
    wk.wiz = null;
    closeDialog();
    viewState.ptabNext = 'plan';viewState.ptab = 'plan';
    location.hash = `#projects/project/${result.id}`;
    const steps = phases.reduce((sum,ph)=>sum+ph.steps.length,0), tasks = state.tasks.filter(t=>t.project_id===result.id && t.auto).length;
    showToast(tasks ? `项目已建好：${steps} 个步骤，${tasks} 条任务` : `项目已建好：${steps} 个步骤`);
  }catch(error){
    if(submit?.isConnected) submit.disabled = false;
    wkWizError(error.message);
  }
}
// 在人员清单里按 Esc：只收起清单，不关掉整个新建项目的窗口。
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape') return;
  const menu = event.target.closest?.('details[open].dkw-menu') || document.querySelector('details[open].dkw-menu');
  if(!menu) return;
  event.preventDefault();event.stopPropagation();
  menu.open = false;if(wk.wiz) wk.wiz.openTeam = null;
  menu.querySelector('summary')?.focus();
},true);

/* ---------- 15. 「上传图纸」对话框（项目页顶上、「新建」菜单里）：选文件，不选文件夹，什么类型都收 ----------
   先选项目和归到哪个步骤或任务，再选文件。图纸存成草稿，传完直接打开那个步骤或任务，草稿旁边就是「提交审批」。 */
function drawingBatch(selectedProject,selectedTask=''){
  if(typeof setTaskLink==='function') setTaskLink(selectedTask);
  const projects = activeProjects();
  if(!projects.length){openDialog('上传文件',empty('暂无可用项目','请先新建或打开一个进行中的项目。',canProject() ? btn('新建项目','new-project',{icon:'plus',primary:true}) : ''));return;}
  const content = `${selectField('project_id','项目',option('','请选择项目',selectedProject)+projects.map(p => option(p.id,`${p.code} · ${p.name}`,selectedProject)).join(''),true)}${taskLinkField()}
    <label class="dk-drop dk-drop-lg" id="dk-up-zone"><input type="file" name="files" multiple><span class="dk-drop-i">${icon('upload')}</span><span class="dk-drop-t"><b>把文件拖到这里，或者选择文件</b><small>可以一次选几个，什么类型都可以。</small></span><span class="button dk-drop-b">${icon('upload')}<span>选择文件</span></span></label>
    <div id="dk-up-list" class="dk-up-list" hidden></div><div id="dk-up-route"></div>
    <p class="fp-form-tip">图纸（PDF、DWG、DXF、STEP、SolidWorks）先存成草稿，点「提交审批」才送去审签；其他文件附在所选的步骤或任务上。</p>`;
  openDialog('上传文件',content,{form:'dk-upload',footer:`${btn('取消','close')}<button type="submit" class="button primary">上传</button>`});
  dialog.classList.add('dk-up-dialog');
  if(typeof bindTaskLink==='function') bindTaskLink();
  const form = dialog.querySelector('form');
  const paintRoute = () => {const p = project(Number(form.elements.project_id.value));const box = form.querySelector('#dk-up-route');box.innerHTML = p && dkRouteReady(p) && !dkRouteSelf(p) ? dkRouteLine(p,true) : p ? dkRouteSelf(p) ? `<p class="dk-warn is-info">${icon('help')}<span>${dkT(`你是这个项目的${dkRouteSelf(p)}人，要审签的图纸请由设计人上传。其他文件你可以照常上传。`)}</span></p>` : `<p class="dk-warn">${icon('alert')}<span>这个项目还没有定好审核、批准、盖章三个岗位，图纸暂时传不了；其他文件可以先传。</span></p>` : '';};
  form.elements.project_id.addEventListener('change',paintRoute);paintRoute();
  form.elements.files.addEventListener('change',()=>dkUpList(form));
}
function dkUpList(form){
  const box = form.querySelector('#dk-up-list'), files = [...form.elements.files.files];
  box.hidden = !files.length;
  if(!files.length){box.innerHTML = '';return;}
  const sheets = files.filter(f=>DK_SHEET.test(f.name)), others = files.filter(f=>!DK_SHEET.test(f.name));
  const row = f => `<li><span class="type ${DK_SHEET.test(f.name) ? 'sheet' : 'file'}">${icon(DK_SHEET.test(f.name) ? 'file' : 'clip')}</span><span class="dk-up-n">${esc(f.name)}</span><small>${size(f.size)}</small></li>`;
  box.innerHTML = `<p class="dk-up-sum">${sheets.length ? `<span>${dkT(`${sheets.length} 份图纸，存成草稿`)}</span>` : ''}${others.length ? `<span>${dkT(`${others.length} 个其他文件，直接附上`)}</span>` : ''}</p><ul>${files.slice(0,8).map(row).join('')}${files.length > 8 ? `<li class="muted">还有 ${files.length-8} 个</li>` : ''}</ul>`;
}
document.addEventListener('drop',event=>{
  const zone = event.target.closest?.('#dk-up-zone');
  if(!zone || !event.dataTransfer?.files?.length) return;
  event.preventDefault();event.stopPropagation();
  const input = zone.querySelector('input');input.files = event.dataTransfer.files;dkUpList(input.form);
},true);
document.addEventListener('dragover',event=>{if(event.target.closest?.('#dk-up-zone')){event.preventDefault();event.stopPropagation();}},true);
document.addEventListener('submit',async event=>{
  const form = event.target;
  if(form.dataset?.form!=='dk-upload') return;
  event.preventDefault();event.stopImmediatePropagation();
  const error = form.querySelector('.form-error'), submit = form.querySelector('[type=submit]');
  const fail = text => {error.textContent = dkT(text);error.hidden = false;};
  error.hidden = true;
  const pid = Number(form.elements.project_id.value), link = String(form.elements.task_id?.value || ''), files = [...form.elements.files.files];
  if(!pid) return fail('请选择项目。');
  if(!files.length) return fail('请选择要上传的文件。');
  const target = link.startsWith('s:') ? dkTarget(link) : link ? dkTarget(`t:${link}`) : {kind:'p',id:pid,key:`p:${pid}`,pid,name:files[0].name.replace(/\.[^.]+$/,''),link:''};
  if(!target) return fail('所选的步骤或任务已不可见，请刷新后重试。');
  submit.disabled = true;submit.textContent = dkT('正在上传…');
  const done = await dkUploadTo(target,files);
  if(!done){submit.disabled = false;submit.textContent = dkT('上传');return;}
  closeDialog();
  if(target.kind==='s') wkStepPop(target.id);
  else if(target.kind==='t'){const t = state.tasks.find(x=>x.id===target.id);if(t) showTask(t);}
  else if(done.setId && packageOf(done.setId)) showPackage(packageOf(done.setId));
},true);
{
  // 项目页顶上和「新建」菜单里的「上传图纸包」改叫「上传图纸」。
  const menu1 = projectMenu;
  projectMenu = function(p){return menu1(p).replace('上传图纸包','上传文件');};
}

/* ---------- 16. 按时间轴画人或项目：一行一个，条按日期排开，重叠的条自动错开到下一层 ----------
   项目页的「人员排期」、项目列表的甘特图和项目列表的「人员排期」三处都用它，所以刻度、条、图例是同一个样子。
   · 刻度两行：上面是月份，下面是每周一的日期，中英文都不会把「12-07」读错；跨度长了只标月份。竖线和刻度对齐。
   · 条太短放不下字时，字写在条的右边（靠近右边界就写在左边），排层时把字占的地方也算上，不会压到下一条。
   · 图例在上面。 */
let DK_TRACK = 700;   // 轨道有多宽（像素），用来估计一条里放不放得下字；每次画之前按屏幕量一次
function dkTrackW(wide){
  const el = document.querySelector('.dk-tl .fp-ld-row .fp-ld-track');
  if(el?.clientWidth) return el.clientWidth;
  const main = document.querySelector('.main'), W = (main?.clientWidth || window.innerWidth-260)-52;
  return Math.max(400,W-(W <= 860 ? (wide ? 232 : 196) : (wide ? 312 : 232)));
}
let dkTrackTimer = 0;
window.addEventListener('resize',()=>{
  clearTimeout(dkTrackTimer);
  dkTrackTimer = setTimeout(()=>{const el = document.querySelector('.dk-tl .fp-ld-row .fp-ld-track');if(el && Math.abs(el.clientWidth-DK_TRACK) > 60 && !document.querySelector('dialog[open]')) render();},200);
});
function dkRange(dates,pad=7){
  const known = dates.filter(Boolean).map(d=>String(d).slice(0,10)).sort();
  const today = todayDate();
  let min = dayOf(known[0] && known[0] < today ? known[0] : today), max = dayOf(known.at(-1) && known.at(-1) > today ? known.at(-1) : today);
  min = addDays(min,-pad);min = addDays(min,-((min.getDay()+6)%7));
  max = addDays(max,pad*2);
  return {min,max,days:dayGap(min,max)+1};
}
function dkTextW(text){let w = 0;for(const ch of String(text || '')) w += ch.charCodeAt(0) > 0x2e7f ? 12.5 : 6.7;return w;}
function dkScale(r){
  const pos = d => dayGap(r.min,d)*100/r.days, weekly = r.days <= 150, months = [], lines = [], weeks = [];
  for(let d = new Date(r.min.getFullYear(),r.min.getMonth(),1); d <= r.max; d = new Date(d.getFullYear(),d.getMonth()+1,1)){
    const next = new Date(d.getFullYear(),d.getMonth()+1,1), from = Math.max(0,pos(d)), to = Math.min(100,pos(next));
    months.push({left:from,width:to-from,label:wkMonthName(dayKey(d).slice(0,7)),m:d.getMonth()+1,whole:d >= r.min && next <= addDays(r.max,1)});
    if(d > r.min) lines.push({left:pos(d),month:true});
  }
  if(weekly) for(let d = r.min; d <= r.max; d = addDays(d,7)){
    weeks.push({left:pos(d),label:d.getDate()});
    if(d > r.min && d.getDate()!==1) lines.push({left:pos(d),month:false});
  }
  // 月份名：每个整月都写得下「年 + 月」就都写全；写不下就只写月，年份只在第一个写得下的月和每年一月出现。
  const fits = (m,text) => m.width*DK_TRACK/100 >= dkTextW(text)+11, en = window.I18N && I18N.lang()==='en';
  const full = months.filter(m=>m.whole).every(m=>fits(m,m.label));
  let year = false;
  for(const m of months){
    const short = en ? m.label.split(' ')[0] : `${m.m} 月`;
    if(full) m.text = fits(m,m.label) ? m.label : '';
    else if((!year || m.m===1) && fits(m,m.label)){m.text = m.label;year = true;}
    else m.text = fits(m,short) ? short : '';
  }
  const head = `<div class="dk-tl-months">${months.map(m=>`<span style="left:${m.left}%;width:${m.width}%">${m.text ? `<b>${m.text}</b>` : ''}</span>`).join('')}</div>${weekly ? `<div class="dk-tl-weeks" aria-hidden="true">${weeks.map(w=>`<span style="left:${w.left}%">${w.label}</span>`).join('')}</div>` : ''}`;
  return {head,weekly,grid:lines.map(l=>`<i class="dk-tl-line${l.month ? ' is-month' : ''}" style="left:${l.left}%" aria-hidden="true"></i>`).join('')};
}
function dkLanes(bars){
  bars.sort((x,y)=>(x.from || x.a)-(y.from || y.a) || x.b-y.b);
  const lanes = [];
  for(const bar of bars){
    const from = bar.from || bar.a, end = bar.end || bar.b;
    let i = lanes.findIndex(last=>last < from);
    if(i < 0){i = lanes.length;lanes.push(end);}else lanes[i] = end;
    bar.lane = i;
  }
  return Math.max(1,lanes.length);
}
function dkTimeline({label,rows,range,legend,hint,empty}){
  if(!rows.length) return empty;
  DK_TRACK = dkTrackW(rows.some(r=>String(r.head).includes('dk-pg-name')));
  const pos = d => dayGap(range.min,d)*100/range.days, today = dayOf(todayDate()), LANE = 30;
  const scale = dkScale(range), now = pos(today)+50/range.days;
  const marks = `${scale.grid}<i class="fp-ld-today" style="left:${now}%" aria-hidden="true"></i>`;
  const body = rows.map(r=>{
    for(const b of r.bars){
      const len = dayGap(b.a,b.b)+1, need = Math.min(200,dkTextW(dkT(b.text))+(b.flag ? dkTextW(b.flag)+10 : 0)+10), room = Math.ceil((need+14)*range.days/DK_TRACK);
      b.w = len*100/range.days;
      b.out = b.label==='out' || len*DK_TRACK/range.days < Math.min(dkTextW(dkT(b.text))+16,76);
      if(!b.out) continue;
      b.tail = b.after && b.after > b.b ? b.after : b.b;   // 里程碑落在条后面时，字再往后让
      b.left = pos(b.tail)+(room+1)*100/range.days > 100;   // 右边放不下：字写到条的左边
      if(b.left) b.from = addDays(b.a,-room);else b.end = addDays(b.tail,room);
    }
    const n = dkLanes(r.bars);
    const bars = r.bars.map(b=>{
      const top = 12+b.lane*LANE, attrs = `data-action="${b.action}" data-id="${b.id}" title="${esc(b.tip)}"`;
      const inner = `${b.fill!=null ? `<i class="dk-fill" style="width:${b.fill}%"></i>` : ''}${b.out ? '' : `<span>${b.alert ? '<i class="dk-alert" aria-hidden="true"></i>' : ''}${esc(b.text)}</span>${b.note ? `<small>${esc(b.note)}</small>` : ''}`}`;
      const out = b.out ? `<button type="button" class="dk-out${b.left ? ' is-left' : ''}" tabindex="-1" aria-hidden="true" style="${b.left ? `right:${100-pos(b.a)}%` : `left:${pos(addDays(b.tail,1))}%`};top:${top}px" ${attrs}>${b.alert ? '<i class="dk-alert" aria-hidden="true"></i>' : ''}<span>${esc(b.text)}</span>${b.flag ? `<em>${esc(b.flag)}</em>` : ''}</button>` : '';
      return `<button type="button" class="fp-ld-bar dk-bar ${b.tone}${b.out ? ' is-short' : ''}" style="left:${pos(b.a)}%;width:${b.w}%;top:${top}px" ${attrs}${b.out ? ` aria-label="${esc(b.tip)}"` : ''}>${inner}</button>${out}`;
    }).join('') + (r.marks || []).map(m=>`<i class="dk-diamond is-${m.tone}" style="left:${pos(dayOf(m.day))+50/range.days}%;top:${12+11}px" title="${esc(m.tip)}"></i>`).join('');
    return `<li class="fp-ld-row"><div class="fp-ld-name">${r.head}</div><div class="fp-ld-track" style="height:${n*LANE+16}px">${marks}${bars}${!r.bars.length && r.none ? `<span class="dk-tl-none">${r.none}</span>` : ''}</div></li>`;
  }).join('');
  return `<section class="fp-ld xq-ld dk-tl" aria-label="${esc(label)}">${legend ? `<div class="dk-legend dk-tl-legend">${legend}<span><i class="dk-sw-now" aria-hidden="true"></i>今天</span>${hint ? `<span class="dk-lg-sep" aria-hidden="true"></span><span class="dk-lg-hint">${hint}</span>` : ''}</div>` : ''}<div class="table-scroll fp-ld-scroll" tabindex="0"><div class="fp-ld-box">
    <div class="fp-ld-head"><div class="fp-ld-name"><span>${esc(label)}</span></div><div class="fp-ld-track dk-tl-scale${scale.weekly ? '' : ' is-months'}">${scale.head}<i class="dk-tl-now" style="left:${now}%" aria-hidden="true"></i></div></div>
    <ul class="fp-ld-list">${body}</ul></div></div></section>`;
}
const DK_TONES = `<span><i class="dk-sw plan" aria-hidden="true"></i>待开始</span><span><i class="dk-sw run" aria-hidden="true"></i>进行中</span><span><i class="dk-sw done" aria-hidden="true"></i>已完成</span><span><i class="dk-sw late" aria-hidden="true"></i>逾期</span>`;

/* 项目页「人员排期」：这个项目里每个人手上的步骤和任务，按日期排开。 */
function dkTeamSchedule(p){
  const people = new Map(), add = (id,bar) => {if(id==null) return;if(!people.has(id)) people.set(id,[]);people.get(id).push(bar);};
  const dates = [];
  for(const c of planCards(p.id).filter(planLeaf)){
    const s = planSpan(c), from = c.actual_start || s.start || s.due, to = c.actual_end || s.due || s.start;
    if(!from) continue;
    const tone = c.status==='done' || c.status==='skipped' ? 'done' : planLate(c) ? 'late' : c.status==='todo' ? 'plan' : 'run';
    const parent = c.parent_id!=null ? planOf(c.parent_id) : null;
    dates.push(from,to);
    add(c.owner_id,{a:dayOf(from),b:dayOf(tone==='late' && to < todayDate() ? todayDate() : to),tone,id:c.id,action:'view-wx-pop',text:planT(c.title),tip:`${parent ? `${planT(parent.title)} · ` : ''}${planT(c.title)} · ${shortDay(from)} – ${shortDay(to)}`});
  }
  for(const t of state.tasks.filter(t=>t.project_id===p.id && !t.auto && t.due_at)){
    const from = String(t.received_at || t.created_at || t.due_at).slice(0,10), to = String(t.due_at).slice(0,10);
    const tone = t.status==='done' ? 'done' : isLate(t) ? 'late' : t.status==='pending' ? 'plan' : 'run';
    dates.push(from,to);
    add(t.assignee_id,{a:dayOf(from < to ? from : to),b:dayOf(tone==='late' ? todayDate() : to),tone,id:t.id,action:'task',text:t.title,tip:`${t.title} · ${shortDay(to)}`});
  }
  const range = dkRange(dates);
  const rows = [...people.entries()].map(([id,bars])=>{
    const m = member(id), open = bars.filter(b=>b.tone!=='done').length, late = bars.filter(b=>b.tone==='late').length;
    return {id,bars,head:`<span class="fp-p-who">${who(id)}</span><span class="fp-ld-facts"><span>${dkT(`${open} 件没做完`)}</span>${late ? `<span class="fp-g-late">${dkT(`${late} 件逾期`)}</span>` : ''}</span>`,late,open,name:m?.name || ''};
  }).sort((a,b)=>b.late-a.late || b.open-a.open || a.name.localeCompare(b.name,'zh-CN'));
  return dkTimeline({label:'人员',rows,range,legend:DK_TONES,hint:'一行是一个人，一条是他在这个项目里的一个步骤或任务。点一条打开它。',
    empty:quiet('users','还没有人排进这个项目','在计划里给步骤选负责人、排上日期，这里就会按人排开。',`<button type="button" class="button" data-action="view-ptab" data-id="plan">打开计划</button>`)});
}
{
  const page0 = projectPage;
  projectPage = function(){
    let html = page0().replaceAll('上传图纸包','上传文件');
    html = html.replace(/(<button type="button" role="tab" data-action="view-ptab" data-id="people"[^>]*><span>)分工<\/span>(<b>\d+<\/b>)?/,'$1人员排期</span>');
    if(viewState.ptab!=='people') return html;
    const p = project(Number(projectCtx()));
    const at = html.indexOf('<section class="work" aria-label="分工">');
    if(!p || at < 0) return html;
    return `${html.slice(0,at)}<section class="work dk-team" aria-label="人员排期">${dkTeamSchedule(p)}</section></div>`;
  };
}

/* ---------- 17. 项目列表：卡片、甘特图、表格三种看法 ---------- */
function dkPView(){const v = uiPref('projectsView2');return ['cards','gantt','table'].includes(v) ? v : 'cards';}
function dkProjPeople(p){
  const ids = new Set();
  for(const c of planCards(p.id)) if(planLeaf(c) && planOpen(c) && c.owner_id!=null) ids.add(c.owner_id);
  for(const t of state.tasks) if(t.project_id===p.id && t.status!=='done' && t.assignee_id!=null) ids.add(t.assignee_id);
  return [...ids].map(member).filter(Boolean);
}
function dkFaces(list,max=4){
  if(!list.length) return '<span class="muted">还没有人</span>';
  return `<span class="pc-faces dk-faces">${list.slice(0,max).map(m=>`<span class="pc-face is-link" role="button" tabindex="-1" data-action="view-person" data-id="${m.id}" title="${esc(m.name)}">${avatar(m)}</span>`).join('')}${list.length > max ? `<span class="pc-more">+${list.length-max}</span>` : ''}</span>`;
}
function dkProjNow(p){
  if(!planHas(p.id)) return null;
  const open = planCards(p.id).filter(c=>planLeaf(c) && planOpen(c));
  return open.find(c=>c.status!=='todo') || open.sort((a,b)=>String(planDue(a) || '9').localeCompare(String(planDue(b) || '9')))[0] || null;
}
function dkProjSpan(p){
  const cards = planHas(p.id) ? planCards(p.id).filter(planLeaf) : [];
  const starts = [p.kickoff_at,...cards.map(c=>c.actual_start || planSpan(c).start)].filter(Boolean).map(d=>String(d).slice(0,10)).sort();
  const ends = [p.due_at,...cards.map(c=>planSpan(c).due)].filter(Boolean).map(d=>String(d).slice(0,10)).sort();
  return {start:starts[0] || String(p.created_at || '').slice(0,10),end:ends.at(-1) || ''};
}
function dkProjPct(p){return planHas(p.id) && planReady(p.id) ? planPercent(p.id) : projectPercent(p);}
function dkProjTable(items){
  if(!items.length) return '';
  const rows = items.map(p=>{
    const closed = p.status==='closed', now = closed ? null : dkProjNow(p), late = closed ? 0 : planHas(p.id) ? planLateCount(p.id) : (p.stats?.tasks_late || 0), pct = dkProjPct(p), people = closed ? [] : dkProjPeople(p);
    const step = now ? `<button type="button" class="dk-pt-step" data-action="view-wx-pop" data-id="${now.id}" title="${esc(planTitle(now))}">${planGlyph(now)}<span>${esc(planTitle(now))}</span></button>${now.owner_id!=null ? `<small>${esc(memberName(now.owner_id))}</small>` : ''}` : `<span class="muted">${closed ? '–' : planHas(p.id) ? '全部完成' : '还没有计划'}</span>`;
    const left = p.due_at && !closed ? dayGap(dayOf(todayDate()),dayOf(p.due_at)) : null;
    const mile = closed ? null : wkMiles(p.id).find(m=>!m.done_at);
    return `<tr class="row-link${closed ? ' is-closed' : ''}" data-action="project" data-id="${p.id}"><td><span class="pjt-name">${projectTile(p)}<span class="pjt-text" title="${esc(p.name)}">${actionText(p.name,'project',p.id)}<span class="subline"><span class="mono">${esc(p.code)}</span>${p.status!=='active' ? `<span class="dk-pt-state">${esc(projectStatus[p.status]?.[0] || '')}</span>` : ''}</span></span></span></td><td>${people.length ? dkFaces(people,3) : '<span class="muted">–</span>'}</td><td class="dk-pt-now">${step}</td><td><span class="dk-pt-pct">${pctBar(pct)}<b>${pct}%</b></span>${late ? `<small class="dk-pt-od">${dkT(`${late} 项逾期`)}</small>` : ''}</td><td>${late ? `<span class="wait stall">${late}</span>` : '<span class="muted">–</span>'}</td><td>${mile ? `<span class="dk-pt-mile" title="${esc(mile.title)}"><i class="xm-d is-${wkMileTone(mile)}" aria-hidden="true"></i><span>${esc(mile.title)}</span></span><small class="subline">${planDay(mile.due_at)}</small>` : '<span class="muted">–</span>'}</td><td class="nowrap">${p.due_at ? `<span${left!=null && left < 0 ? ' class="late"' : ''}>${planDay(p.due_at)}</span>${left!=null ? `<small class="subline${left < 0 ? ' late' : ''}">${left >= 0 ? dkT(`还有 ${left} 天`) : dkT(`已过 ${-left} 天`)}</small>` : ''}` : '<span class="muted">未设置</span>'}</td></tr>`;
  });
  const html = table(['项目','负责的人','当前步骤','进度','逾期','下一个里程碑','截止日期'],rows,'项目列表');
  return `<div class="dk-pt">${html.replace('<table class="table"','<table class="table pjt dk-ptable"')}</div>`;
}
function dkProjGantt(items){
  if(!items.length) return '';
  const dates = [], rows = [], spans = new Map();
  for(const p of items){
    const span = dkProjSpan(p);
    if(span.end && (!span.start || span.start > span.end)) span.start = span.end;
    spans.set(p.id,span);
    if(span.start) dates.push(span.start);
    if(span.end) dates.push(span.end);
    for(const m of wkMiles(p.id)) dates.push(m.due_at);
  }
  const range = dkRange(dates,10);
  for(const p of items){
    const span = spans.get(p.id), closed = p.status==='closed', pct = dkProjPct(p), late = closed ? 0 : planHas(p.id) ? planLateCount(p.id) : (p.stats?.tasks_late || 0), miles = wkMiles(p.id);
    const over = p.due_at && !closed && String(p.due_at).slice(0,10) < todayDate();
    const flag = late ? dkT(`${late} 项逾期`) : over ? dkT('已过交付日期') : '', last = miles.length ? dayOf(miles.at(-1).due_at) : null;
    const bars = span.start && span.end ? [{a:dayOf(span.start),b:dayOf(span.end),tone:closed ? 'done' : 'run',id:p.id,action:'project',fill:closed ? null : pct,label:'out',text:closed ? dkT('已关闭') : `${pct}%`,flag,after:last,
      tip:`${dkT(p.name)} · ${shortDay(span.start)} – ${shortDay(span.end)} · ${closed ? dkT('已关闭') : `${pct}%`}${flag ? ` · ${flag}` : ''}`}] : [];
    rows.push({bars,none:'还没有排日期',marks:miles.map(m=>({day:m.due_at,tone:wkMileTone(m),tip:`${m.title} · ${shortDay(m.due_at)}`})),
      head:`<span class="dk-pg-name">${projectTile(p)}<span><button type="button" class="text-button" data-action="project" data-id="${p.id}" title="${esc(p.name)}">${esc(p.name)}</button><small class="mono">${esc(p.code)}</small></span></span>`});
  }
  return dkTimeline({label:'项目',rows,range,legend:`<span><i class="dk-sw run is-fill" aria-hidden="true"></i>从交底到交付，深色是已完成的部分</span><span><i class="dk-sw done" aria-hidden="true"></i>已关闭</span><span><i class="dk-diamond-k" aria-hidden="true"></i>里程碑</span>`,hint:'点一条打开项目。',empty:''});
}
{
  const list0 = projectListTable;
  projectListTable = function(items){
    const view = dkPView();
    // 已关闭的项目排在后面：打开页面先看到还在做的。
    items = [...items].sort((a,b)=>Number(a.status==='closed')-Number(b.status==='closed'));
    const seg = `<div class="seg dk-pv" role="group" aria-label="显示方式">${[['cards','卡片','grid'],['gantt','甘特图','gantt'],['table','表格','table']].map(([k,l,s])=>`<button type="button" data-action="view-wx-dkpview" data-id="${k}" aria-pressed="${view===k}">${icon(s)}<span>${l}</span></button>`).join('')}</div>`;
    const html = list0(items);
    // 快捷筛选（有逾期、审签滞留……）和看法切换排在同一行：左边筛选，右边看法。
    const at = html.startsWith('<div class="chips') ? html.indexOf('</div>')+6 : 0;
    const chips = html.slice(0,at), rest = html.slice(at);
    const bar = `<div class="dk-pbar">${chips || '<span></span>'}${seg}</div>`;
    if(view==='cards') return bar+rest;
    const open = items.filter(p=>p.status!=='closed'), shown = board.pfilter==='all' || !board.pfilter ? items : open.filter(p=>projectFlags(p)[board.pfilter]);
    if(!shown.length) return bar+quiet('folder','没有符合条件的项目','换一个筛选条件。');
    return `${bar}${view==='gantt' ? dkProjGantt(shown) : dkProjTable(shown)}`;
  };
  const act2 = wkViewAction;
  wkViewAction = function(button,name,id){
    if(name==='dkpview'){uiPrefSet('projectsView2',id);render();return true;}
    return act2(button,name,id);
  };
  // 项目列表的「人员」页签改叫「人员排期」。
  const tabs0 = localTabs;
  localTabs = function(){return tabs0().replace('<span>人员</span>','<span>人员排期</span>');};
  /* 项目列表的「人员排期」：一行一个人，一条是他手上的一个项目（从他在项目里最早的一件事到最晚到期的一件），往后看十二周。
     有逾期的项目不整条涂红（红的是这个人的一两件事，不是整个项目），条前面加一个红点，条里写清逾期几项。 */
  wkPeopleView = function(){
    const map = wkPeopleProjects(), f = planState, q = String(f.q || '').trim().toLowerCase(), rows = [];
    for(const m of wkPeople()){
      if(f.disc && wkDiscOf(m)!==f.disc) continue;
      let list = [...(map.get(m.id)?.values() || [])];
      if(q && !`${m.name} ${m.team || ''} ${planT(m.team || '')} ${m.account || ''}`.toLowerCase().includes(q)){
        list = list.filter(r=>`${r.p.name} ${r.p.code} ${planT(r.p.name)}`.toLowerCase().includes(q));
        if(!list.length) continue;
      }
      rows.push({m,list});
    }
    if(!rows.length) return quiet('users','没有符合条件的人','换一个条件，或者清空搜索。',`<button type="button" class="button" data-action="view-plan-clear">清空筛选</button>`);
    rows.sort((a,b)=>Number(b.m.id===state.user.id)-Number(a.m.id===state.user.id) || Number(Boolean(b.list.length))-Number(Boolean(a.list.length)) || b.list.length-a.list.length || a.m.name.localeCompare(b.m.name,'zh-CN'));
    const today = dayOf(todayDate()), min = addDays(today,-((today.getDay()+6)%7)-7), max = addDays(min,12*7-1), range = {min,max,days:84};
    const out = rows.map(({m,list})=>{
      const bars = [];let undated = 0, later = 0, late = 0;
      for(const r of list){
        if(r.late) late += 1;
        const from = r.start || r.next, to = r.end || r.next;
        if(!from){undated++;continue;}
        const a = dayOf(from), b = r.late && dayOf(to) < today ? today : dayOf(to);
        if(a > max){later++;continue;}
        if(b < min) continue;
        const work = [r.steps ? dkT(`${r.steps} 个步骤`) : '',r.tasks ? dkT(`${r.tasks} 个任务`) : '',r.late ? dkT(`${r.late} 项逾期`) : ''].filter(Boolean).join(' · ');
        bars.push({a:a < min ? min : a,b:b > max ? max : b,tone:r.run ? 'run' : 'plan',alert:r.late > 0,id:r.p.id,action:'project',text:r.p.name,note:work,flag:r.late ? dkT(`${r.late} 项逾期`) : '',tip:`${dkT(r.p.name)} · ${work} · ${shortDay(from)} – ${shortDay(to)}`});
      }
      const facts = [m.team ? `<span class="fp-ld-team">${esc(m.team)}</span>` : '',list.length ? `<span>${dkT(`${list.length} 个项目`)}</span>` : `<span class="fp-ld-more">没有进行中的项目</span>`,late ? `<span class="fp-g-late">${dkT(`${late} 个项目有逾期`)}</span>` : '',later ? `<span class="fp-ld-more">${dkT(`${later} 个在十二周以后`)}</span>` : '',undated ? `<span class="fp-ld-more">${dkT(`${undated} 个没排日期`)}</span>` : ''].join('');
      return {bars,head:`<span class="fp-p-who">${who(m.id)}</span><span class="fp-ld-facts">${facts}</span>`};
    });
    return dkTimeline({label:'人员',rows:out,range,legend:`<span><i class="dk-sw plan" aria-hidden="true"></i>待开始</span><span><i class="dk-sw run" aria-hidden="true"></i>进行中</span><span><i class="dk-alert" aria-hidden="true"></i>有逾期的工作</span>`,hint:'一条是一个人在一个项目里的工作，从最早的一件到最晚到期的一件。点一条打开项目。',empty:''});
  };
}

/* ---------- 18. 成员页：一个人一张卡片 ----------
   按专业分组，每组一行标题（几个人、合计多少件没做完、几件逾期）。卡片上三个数（没做完、逾期、在手图纸），
   下面一行一个项目：封面小图、完整的名称、这个人在这个项目里还有几件事，有逾期的写明几项逾期（不靠边框颜色让人猜）。
   点卡片看这个人的全部工作；管理员在卡片右上角改资料。「汇报关系」一页是树，项目数和卡片是同一个算法（手上还有事的项目）。 */
// 头像里的两个字：中文名取后两个字；拉丁字母的名字取首尾两个词的首字母（原来取后两个字母，Ahmed Khalid 成了「ID」）。
function avatar(m){
  const hue = teamHue.find(([word])=>String(m.team || '').includes(word))?.[1] ?? 5, name = String(m.name || '').trim();
  const words = name.split(/\s+/).filter(Boolean);
  const text = /^[\x00-ɏ]+$/.test(name) && name ? (words.length > 1 ? words[0][0]+words.at(-1)[0] : name.slice(0,2)).toUpperCase() : [...name].slice(-2).join('').toUpperCase();
  return `<span aria-hidden="true" class="avatar ${esc(m.role)}" data-c="${hue}">${esc(text)}</span>`;
}
let dkPeopleMemo = null;
function dkPeopleMap(){
  if(!dkPeopleMemo || dkPeopleMemo.state!==state) dkPeopleMemo = {state,map:wkPeopleProjects()};
  return dkPeopleMemo.map;
}
function dkMemberCard(node,projects){
  const list = [...(projects.get(node.id)?.values() || [])].sort((a,b)=>b.late-a.late || String(a.next || '9').localeCompare(String(b.next || '9')));
  const rows = list.slice(0,3).map(r=>{
    const n = r.steps+r.tasks;
    return `<li><button type="button" class="dkm-pj" data-action="project" data-id="${r.p.id}" title="${esc(planT(r.p.name))}">${projectTile(r.p)}<span>${esc(r.p.name)}</span>${r.late ? `<em>${dkT(`${r.late} 项逾期`)}</em>` : `<small>${dkT(`${n} 件没做完`)}</small>`}</button></li>`;
  }).join('');
  const more = list.length > 3 ? `<li class="dkm-more">${dkT(`另有 ${list.length-3} 个项目`)}</li>` : '';
  const edit = canEditMember && canEditMember(node) ? `<button type="button" class="button icon compact dkm-edit" data-action="member" data-id="${node.id}" aria-label="修改资料" title="修改资料">${icon('edit')}</button>` : '';
  const off = node.active===0 ? '<span class="tag st gray" data-k="pending">已停用</span>' : '';
  const stat = (label,value,tone='',tip='') => `<div${tip ? ` title="${tip}"` : ''}><dd class="${tone}">${value}</dd><dt>${label}</dt></div>`;
  return `<article class="dkm-card${node.active===0 ? ' is-off' : ''}"><button type="button" class="dkm-hit" data-action="view-person" data-id="${node.id}" aria-label="${esc(node.name)}"></button><header>${avatar(node)}<div class="dkm-id"><strong>${esc(node.name)}</strong><small>${esc(roles[node.role]?.[0] || '')}${node.team ? ` · ${esc(node.team)}` : ''}</small></div>${off}${edit}</header>
    <dl class="dkm-stats">${stat('没做完',node.open_tasks || 0)}${stat('逾期',node.late_tasks || 0,node.late_tasks ? 'late' : '')}${stat('手上的图纸',node.open_drawings || 0,'','正在设计或者等他审签的图纸')}</dl>
    <div class="dkm-pjs"><span class="dkm-k">${list.length ? dkT(`正在做 ${list.length} 个项目`) : '手上没有进行中的项目'}</span>${list.length ? `<ul class="dkm-pjl">${rows}${more}</ul>` : ''}</div></article>`;
}
function orgStats(node){
  const mine = dkPeopleMap().get(node.id)?.size || 0;
  return `<div class="org-stats">
    <span>没做完 <b>${node.open_tasks}</b>${node.open_personal_tasks ? ` <small>${dkT(`其中临时 ${node.open_personal_tasks} 件`)}</small>` : ''}</span>
    <span>逾期 <b class="${node.late_tasks ? 'late' : ''}">${node.late_tasks}</b></span>
    <span>手上的图纸 <b>${node.open_drawings}</b></span>
    <span class="org-projects">在做的项目 <b>${mine}</b></span>
  </div>`;
}
{
  const org0 = orgTreeView;
  orgTreeView = function(nodes,hits){
    if(directoryView!=='专业分类' || !nodes.length || !hits.length) return org0(nodes,hits);
    const projects = dkPeopleMap(), filtered = filters.members.q.trim() || filters.members.status;
    return `<div class="dkm">${memberCategories.map(category=>{
      const group = hits.filter(n=>memberCategory(n)===category).sort((a,b)=>(a.active===0)-(b.active===0) || (b.late_tasks || 0)-(a.late_tasks || 0) || a.name.localeCompare(b.name,'zh-CN'));
      // 空的专业只给能加人的人看（他要往里加人）；别人看到「0 人」只会以为数据丢了。
      if(!group.length && (filtered || category==='待确认' || !managesDirectory())) return '';
      const open = group.reduce((s,n)=>s+(n.open_tasks || 0),0), late = group.reduce((s,n)=>s+(n.late_tasks || 0),0);
      return `<section class="dkm-group"><header><h2>${esc(category)}</h2><span>${dkT(`${group.length} 人`)}</span>${group.length ? `<span>${dkT(`合计 ${open} 件没做完`)}</span>${late ? `<span class="late">${dkT(`${late} 件逾期`)}</span>` : ''}` : ''}</header>${group.length ? `<div class="dkm-grid">${group.map(n=>dkMemberCard(n,projects)).join('')}</div>` : '<p class="op-quiet">暂无成员</p>'}</section>`;
    }).join('')}</div>`;
  };
}

/* ---------- 19. 不同电脑、不同账号之间的同步 ----------
   原来每 15 秒（以及回到这个窗口时）问一次后台有没有变化，有就重画页面；但是：
   · 开着的步骤窗口不跟着变：别人留了言、审批了、改了日期，要关掉重开才看得到。现在窗口里的内容也跟着更新（正在写的留言和草稿不丢）。
   · 界面设置（看法、外观、侧栏）在另一台电脑上改了，这台要刷新页面才跟上。现在同步时一起跟上；自己刚改过的几秒内不被旧值盖掉。 */
let dkPrefAt = 0;
{
  const set0 = uiPrefSet;
  uiPrefSet = function(key,value){dkPrefAt = Date.now();return set0(key,value);};
  const refresh0 = refreshData;
  refreshData = async function(quiet=true,force=false){
    const before = state, prefs = JSON.stringify(state?.overview_prefs?.ui || {});
    await refresh0(quiet,force);
    if(!state || state===before) return;
    if(JSON.stringify(state.overview_prefs?.ui || {})!==prefs && Date.now()-dkPrefAt > 5000){
      uiCache = null;
      if(typeof applySkin==='function') try{applySkin();}catch{/* 外观跟不上不影响数据 */}
    }
    const view = dialog.open ? dialog.dataset.view || '' : '';
    if(view.startsWith('plan:')){
      const id = view.slice(5), active = document.activeElement;
      // 正在改日期、选人或写备注时不打断；正在写留言、草稿可以重画（内容和光标会放回去）。
      if(dialog.contains(active) && active.matches?.('input:not([type=checkbox]),select,textarea.dk-rmk')) return;
      if(planOf(id)){await planLoad(id,true);planCardPaint(id);}
    }
  };
}

/* ---------- 20. 计划表里的日期 ----------
   原来能改的日期是浏览器自带的写法（26/10/2026），不能改的写成「10-26」，同一列两种样子，窄屏还被切掉。
   现在不在改的时候都写成和别处一样的短日期；点一下照旧弹出日历，用键盘聚焦时照旧能直接敲。 */
{
  // 状态那一格：「等某某审核」放不下会被切成一个字。标签已经写了走到哪一步，下面一行只写在谁手上，完整的话放在提示里。
  const st0 = wkStatusCell;
  wkStatusCell = function(c){
    const m = ['check','review'].includes(c.status) && !c.can_decide ? member(c.holder_id) : null;
    const html = st0(c);
    return m ? html.replace(/<span class="fp-wait">([^<]*)<\/span>/,(all,full)=>`<span class="fp-wait" title="${full}">${dkT(`在 ${esc(m.name)} 手上`)}</span>`).replace('class="xs-stbox"','class="xs-stbox is-stack"') : html;
  };
  // 一组分支的负责人：这一列只放得下三个头像。
  const faces0 = planFaces;
  const faces3 = kids => {
    const people = [...new Set(kids.map(k=>k.owner_id).filter(id=>id!=null))].map(member).filter(Boolean);
    return people.length <= 3 ? faces0(kids) : `<span class="pc-faces" title="${esc(people.map(m=>m.name).join('、'))}">${people.slice(0,3).map(m=>`<span class="pc-face">${avatar(m)}</span>`).join('')}<span class="pc-more">+${people.length-3}</span></span>`;
  };
  const row0 = wkSheetRow;
  wkSheetRow = function(c,sub,cols,hours){
    planFaces = faces3;
    let html;
    try{html = row0(c,sub,cols,hours);}finally{planFaces = faces0;}
    return html.replace(/<input type="date" class="xs-date" value="([^"]*)"[^>]*>/g,(all,v)=>`<span class="dk-dwrap"><span class="dk-dshow${v ? '' : ' is-none'}" aria-hidden="true">${v ? planDay(v) : '未排期'}</span>${all}</span>`);
  };
}

/* ---------- 21. 首页的截止日历：颜色说明放到日历上面 ----------
   说明原来在日历下面，要先看完格子才知道圆点的颜色是什么意思。现在在星期那一行上面。 */
{
  const weeks0 = homeWeeksContents;
  homeWeeksContents = function(){
    const html = weeks0();
    const m = html.match(/<footer class="hw-foot">([\s\S]*?)<\/footer>/);
    if(!m || !html.includes('<div class="hw-week')) return html;
    return html.replace(m[0],'').replace('<div class="hw-week',`<div class="hw-foot dk-hw-key">${m[1]}</div><div class="hw-week`);
  };
}

/* ---------- 23. 流程图第二次重画 ----------
   上一版的问题：卡片有高有矮、已完成的一片灰，换行以后箭头断在行首，分支那棵树和别的步骤不在一张网格上。
   这一版：
   · 一个阶段一条道，道里是一张等宽的网格（一行几格按宽度算），步骤一格一张卡片，同一行一样高。
   · 卡片三行：名称；负责人（右边是规则小标签）；日期和一句要紧的话（逾期几天、还剩几天、在等谁）。
   · 连线用一层 SVG 画，量卡片的位置再画：同一行是一条直线加箭头；换行时从行尾绕到下一行行首，线不断。
   · 有分支的步骤照常排在网格里；它的分支排在下一整行，用同一张网格（和上面的卡片对齐），从步骤卡片正下方伸一根竖线，
     横着分到每个分支；最后一格是「添加分支」。
   · 连线只有一种颜色，只表示先后（第三轮以后：原来蓝线、灰线两种颜色，没人看得懂）。
   · 卡片的样子只跟这一步的状态走：做完的收成灰底；正在做的白底蓝框；逾期的白底红框；还没开始的白底细框。
     轮到的那一步（前面都做完了）写一句「可以开始」。 */
function dkFlowCols(){
  const box = document.querySelector('.wf') || document.querySelector('.xs-body');
  const W = box?.clientWidth || dk.flowW || Math.max(560,window.innerWidth-300);
  dk.flowW = W;
  // 道两边各留 30（折回的连线从这里走），卡片最窄 172，卡片之间 28。
  return Math.max(2,Math.min(6,Math.floor((W-2-60+28)/(172+28))));
}
function dkFlowNote(c,ready){
  if(c.status==='todo') return ready ? '<span class="wf-note is-ready">可以开始</span>' : '';
  if(c.status==='check' || c.status==='review'){const m = member(c.holder_id);return `<span class="wf-note is-wait">${m ? `等${esc(m.name)}${c.status==='check' ? '校对' : '审核'}` : '审批中'}</span>`;}
  if(planLate(c)) return `<span class="wf-note is-late">逾期 ${-planLeft(c)} 天</span>`;
  if(c.status==='active'){const left = planLeft(c);if(left!=null && left <= 7) return `<span class="wf-note is-run">${left===0 ? '今天到期' : `剩 ${left} 天`}</span>`;}
  return '';
}
function dkFlowWho(id){
  const m = id!=null ? member(id) : null;
  return m ? `<span class="wf-who">${avatar(m)}<span>${esc(m.name)}</span></span>` : '<span class="wf-who is-none">未指定</span>';
}
function dkFlowCard(c,kid,ready){
  const kids = !kid && planBranchy(c) ? planKids(c.id) : [], done = kids.filter(planClosed).length;
  const who = kids.length ? `<span class="wf-who" title="${esc(dkT(`${done}/${kids.length} 个分支完成`))}">${dkMiniFaces(kids)}<span>${dkT(`分支 ${done}/${kids.length}`)}</span></span>` : dkFlowWho(c.owner_id);
  const rules = c.mode==='approval' || c.mode==='shared' || c.optional ? `<span class="wf-rules">${planRuleBadge(c)}</span>` : '';
  return `<button type="button" class="wf-card is-${c.status}${planLate(c) ? ' is-late' : ''}${kid ? ' is-kid' : ''}" data-action="view-wx-pick" data-id="${c.id}" title="${esc(planTitle(c))}"><span class="wf-t">${planGlyph(c)}<strong>${esc(planT(c.title))}</strong></span>${kid && c.unit ? `<small class="wf-unit">${esc(c.unit)}</small>` : ''}<span class="wf-mid">${who}${rules}</span><span class="wf-foot"><span class="wf-date">${dkWhen(c)}</span>${dkFlowNote(c,ready)}</span></button>`;
}
function wkFlow(p){
  const N = dkFlowCols();
  let before = true, side = 0, drawn = 0;
  const lanes = planPhases(p.id).map((ph,i)=>{
    const cards = planTop(p.id,ph.key), pct = planPhasePct(p.id,ph.key), entered = before;
    if(!cards.length) return '';
    const parallel = (state.plan_flows?.[p.id]?.templates || []).length && ph.key!=='kickoff';
    let reach = parallel ? planTop(p.id,'kickoff').every(planClosed) : before;
    const cells = cards.map((c,j)=>{
      const kids = planBranchy(c) ? planKids(c.id) : [], can = dkCanBranch(c), open = dk.branch===`f:${c.id}`;
      const dim = wkFiltered() && !(kids.length ? kids.some(wkHit) : wkHit(c));
      const sprout = can && !kids.length && !open ? `<button type="button" class="wf-sprout" data-action="view-wx-dkbranch" data-id="f:${c.id}" title="把这一步分成几件可以同时做的事">${icon('plus')}<span>添加分支</span></button>` : '';
      let html = `<li class="wf-cell${dim ? ' is-dim' : ''}${sprout ? ' can-sprout' : ''}" data-step="${c.id}" data-on="${reach ? 1 : 0}">${dkFlowCard(c,false,reach)}${sprout}</li>`;
      if(kids.length || open){
        // 分支和上面的步骤用同一张网格。尽量从步骤所在的那一格往右排，排不下就往左挪；比一行还多就从头排、自动换行。
        const total = kids.length+(open ? 2 : can ? 1 : 0), start = total >= N ? 0 : Math.min(j % N,N-total);
        const first = n => n===0 ? ` style="grid-column-start:${start+1}"` : '';
        const items = kids.map((k,n)=>`<li class="wf-kid${wkFiltered() && !wkHit(k) ? ' is-dim' : ''}" data-kid="${k.id}"${first(n)}>${dkFlowCard(k,true,reach && c.status!=='skipped')}</li>`);
        if(open) items.push(`<li class="wf-kid is-form" data-kid="add"${first(kids.length)}>${dkBranchForm(c,'f')}</li>`);
        else if(can) items.push(`<li class="wf-kid is-add" data-kid="add"${first(kids.length)}><button type="button" class="wf-add" data-action="view-wx-dkbranch" data-id="f:${c.id}">${icon('plus')}<span>添加分支</span></button></li>`);
        html += `<li class="wf-fork" data-of="${c.id}"><ul class="wf-kids">${items.join('')}</ul></li>`;
      }
      reach = reach && planClosed(c);
      return html;
    }).join('');
    if(!parallel) before = reach;
    const par = parallel && side++ > 0;
    const done = cards.filter(planClosed).length;
    const next = drawn++ > 0 && !par;      // 接在上一个阶段后面做的，两条道之间画一个向下的箭头；同时进行的不画
    return `<section class="wf-lane${entered || parallel ? ' is-reached' : ''}${next ? ' is-next' : ''}" aria-label="${esc(ph.title)}"><header class="wf-head"><span class="fp-ph-no">${i+1}</span><h3>${esc(ph.title)}</h3><span class="wf-sub">${par ? '和上一阶段同时进行' : `占项目 ${ph.share}%`}</span><span class="grow"></span><span class="wf-count">${done}/${cards.length} 步完成</span>${pctBar(pct,'fp-ph-bar')}<b class="fp-phase-pct">${pct}%</b></header><div class="wf-body"><svg class="wf-wires" aria-hidden="true" focusable="false"></svg><ol class="wf-grid" style="--wf-n:${N}">${cells}</ol></div></section>`;
  }).join('');
  // 图例只讲卡片的四种样子；连线只有一种颜色，表示先后，不表示状态。
  const legend = `<div class="dk-legend wf-legend" aria-label="图例"><span><i class="wf-sw is-done" aria-hidden="true"></i>已完成</span><span><i class="wf-sw is-run" aria-hidden="true"></i>进行中</span><span><i class="wf-sw is-late" aria-hidden="true"></i>逾期</span><span><i class="wf-sw" aria-hidden="true"></i>待开始</span></div>`;
  // 最后是交付：流程走到哪里算完、还剩几天。
  const left = p.due_at && p.status!=='closed' ? dayGap(dayOf(todayDate()),dayOf(p.due_at)) : null;
  const end = p.due_at && lanes ? `<div class="wf-end${left!=null && left < 0 ? ' is-late' : ''}">${icon('flag')}<span>交付日期</span><b>${time(p.due_at)}</b>${left==null ? '' : `<span class="wf-end-n">${dkT(left >= 0 ? `离交付还有 ${left} 天` : `交付已过 ${-left} 天`)}</span>`}</div>` : '';
  requestAnimationFrame(dkFlowAfter);
  return `<section class="fp-flow wf" aria-label="流程" data-n="${N}">${legend}${lanes}${end}</section>`;
}
// 折线：拐角用小圆弧。坐标落在半个像素上，1.5 像素粗的线才不发虚。
function dkRound(pts,r){
  const f = v => Math.round(v)+.5;
  pts = pts.map(([x,y])=>[f(x),f(y)]).filter((p,i,all)=>!i || Math.abs(p[0]-all[i-1][0]) > .5 || Math.abs(p[1]-all[i-1][1]) > .5);
  if(pts.length < 2) return '';
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for(let i = 1; i < pts.length; i++){
    const [x,y] = pts[i], next = pts[i+1];
    if(!next){d += `L${x} ${y}`;break;}
    const [px,py] = pts[i-1], [nx,ny] = next;
    const d1 = Math.hypot(x-px,y-py), d2 = Math.hypot(nx-x,ny-y), k = Math.min(r,d1/2,d2/2);
    d += `L${x-(x-px)/d1*k} ${y-(y-py)/d1*k}Q${x} ${y} ${x+(nx-x)/d2*k} ${y+(ny-y)/d2*k}`;
  }
  return d;
}
function dkFlowWire(){
  for(const body of document.querySelectorAll('.wf-body')){
    const svg = body.querySelector('.wf-wires'), B = body.getBoundingClientRect();
    if(!svg || !B.width) continue;
    const R = el => {const r = el.getBoundingClientRect();return {l:r.left-B.left,r:r.right-B.left,t:r.top-B.top,b:r.bottom-B.top,x:(r.left+r.right)/2-B.left,y:(r.top+r.bottom)/2-B.top};};
    const cells = [...body.querySelectorAll('.wf-cell')].map(el=>({el,on:el.dataset.on==='1',dim:el.classList.contains('is-dim'),...R(el.querySelector('.wf-card'))}));
    if(!cells.length){svg.innerHTML = '';continue;}
    const out = [], G = 17;                       // 行距 34 的一半：折回的横线、分支的横线都走在两行正中
    const path = (pts,cls) => {const d = dkRound(pts,7);if(d) out.push(`<path class="${cls}" d="${d}"/>`);};
    const left = Math.min(...cells.map(c=>c.l)), right = Math.max(...cells.map(c=>c.r));
    cells.forEach((b,i)=>{
      if(!i) return;
      const a = cells[i-1], cls = `wf-w${a.dim && b.dim ? ' is-dim' : ''}`;
      if(Math.abs(a.t-b.t) < 6) path([[a.r+1,a.y],[b.l-7,a.y]],cls);
      else path([[a.r+1,a.y],[right+15,a.y],[right+15,b.t-G],[left-15,b.t-G],[left-15,b.y],[b.l-7,b.y]],cls);
      // 箭头是一个实心小三角，尖对着下一步的卡片边
      const hx = Math.round(b.l)-2, hy = Math.round(Math.abs(a.t-b.t) < 6 ? a.y : b.y)+.5;
      out.push(`<path class="${cls} is-head" d="M${hx-7} ${hy-4}L${hx} ${hy}L${hx-7} ${hy+4}Z"/>`);
    });
    for(const fork of body.querySelectorAll('.wf-fork')){
      const p = cells.find(c=>c.el.dataset.step===fork.dataset.of);
      const kids = [...fork.querySelectorAll('.wf-kid')].map(el=>({add:el.dataset.kid==='add',...R(el.firstElementChild)}));
      if(!p || !kids.length) continue;
      const rows = [];
      for(const k of kids){const row = rows.find(r=>Math.abs(r[0].t-k.t) < 6);if(row) row.push(k);else rows.push([k]);}
      const y1 = rows[0][0].t-G, near = y1-p.b < 40;
      // 分支紧挨在步骤下面：竖线从卡片底边正中直下。中间隔着别的分支时，从卡片左边的空当里绕下去，不穿过别的卡片。
      const stem = near ? [[p.x,p.b+1],[p.x,y1]] : [[p.x,p.b+1],[p.x,p.b+G],[p.l-14,p.b+G],[p.l-14,y1]];
      const sx = stem.at(-1)[0];
      rows.forEach((row,n)=>{
        const y = row[0].t-G;
        for(const k of row){
          const lead = n===0 ? stem : [...stem,[left-15,y1],[left-15,y]];
          path([...lead,[k.x,y],[k.x,k.t-1]],`wf-w is-tree${k.add ? ' is-add' : ''}`);
        }
      });
      void sx;
    }
    svg.innerHTML = out.join('');
  }
}
function dkFlowAfter(){
  const root = document.querySelector('.wf');
  dk.flowRO?.disconnect();
  if(!root) return;
  dkFlowWire();
  // 宽度变了：一行能放的格数变了就重排，没变只重画连线（卡片里的字换行，高度会变）。
  dk.flowRO = new ResizeObserver(()=>{
    if(!root.isConnected) return dk.flowRO.disconnect();
    if(String(dkFlowCols())!==root.dataset.n){dk.flowRO.disconnect();render();return;}
    dkFlowWire();
  });
  dk.flowRO.observe(root);
  for(const body of root.querySelectorAll('.wf-body')) dk.flowRO.observe(body);
}
document.fonts?.ready?.then(()=>{if(document.querySelector('.wf')) dkFlowWire();});

/* ---------- 24. 甘特图的小毛病 ----------
   · 「今天」那根线、里程碑和截止日期的虚线原来被阶段那一行的底色盖住一截（样式里改了层次）。
   · 按天看时，今天在日期那一排已经标成一个蓝色圆角块，不再另有一个「今天」的小牌子压在里程碑那一行上。
   · 还没排日期的步骤，「排日期」按钮挪到今天那根线的右边，不再压在线上。 */
{
  const gantt2 = wkGantt;
  wkGantt = function(p){
    let html = gantt2(p);
    if(wkZoom()==='day') html = html.replace('<b>今天</b></i>','</i>');
    requestAnimationFrame(()=>requestAnimationFrame(dkGanttLabels));
    return html;
  };
}
// 条上的名字：条的左半截滑到名称一栏后面时，名字跟着缩短；剩下的地方放不下几个字就不写（名称一栏里本来就有）。
function dkGanttLabels(){
  for(const box of document.querySelectorAll('.wg-scroll')){
    const name = box.querySelector('.wg-head .wg-name');
    if(!name) continue;
    const edge = name.getBoundingClientRect().right;
    for(const label of box.querySelectorAll('.wg-bar-t')){
      const bar = label.parentElement.getBoundingClientRect(), cut = bar.left < edge, room = bar.right - Math.max(bar.left,edge) - 12;
      label.style.maxWidth = cut ? `${Math.max(0,room)}px` : '';
      label.style.visibility = cut && room < 36 ? 'hidden' : '';
    }
  }
}
document.addEventListener('scroll',event=>{
  if(!event.target.classList?.contains('wg-scroll') || dk.ganttTick) return;
  dk.ganttTick = requestAnimationFrame(()=>{dk.ganttTick = 0; dkGanttLabels();});
},true);

/* ---------- 25. 打开步骤或任务：从右边滑出一块侧栏，不再弹一个盖住整页的大窗口 ----------
   点流程图、甘特图、表格、概览、任务页上的任何一个步骤或任务，右边滑出侧栏；后面的页面看得见、不变暗。
   再点页面上另一个步骤，侧栏直接换成那一个；点页面别的地方，侧栏收起，那一下点击照常生效。
   侧栏标题右边有一个按钮可以换成原来的大窗口（传很多文件、写长留言时用），选了以后记在账号上。
   窗口还是同一个 <dialog>（照旧用 showModal，别处判断「有没有窗口开着」的逻辑都不用改），只是换了位置和样子。 */
function dkPeekWide(){return window.innerWidth >= 760;}
function dkPeekOn(){return uiPref('stepView')!=='full' && dkPeekWide();}
function dkPeekDress(){
  dialog.classList.toggle('dk-peek',dkPeekOn());
  // 从上一级步骤点进分支时，返回按钮上已经写着上一级的名字，标题上面就不再写一遍
  const m = /^plan:(\d+)$/.exec(dialog.dataset.view || ''), cur = m ? planOf(Number(m[1])) : null, of = dialog.querySelector('.dk-key .dk-of');
  if(of && cur && dialog.querySelector('.dialog-crumb') && typeof dstack!=='undefined' && dstack.list.at(-1)?.view===`plan:${cur.parent_id}`){
    const key = of.parentElement;
    of.remove();
    if(!key.children.length) key.remove();
  }
  const close = dialog.querySelector('.dialog-head>.button.icon[data-action=close]');
  if(!close || !dkPeekWide() || dialog.querySelector('.dk-peek-tog')) return;
  const side = dkPeekOn();
  close.insertAdjacentHTML('beforebegin',`<button type="button" class="button icon dk-peek-tog" data-action="view-wx-dkpeek" data-id="${side ? 'full' : 'side'}" aria-label="${side ? '换成大窗口' : '靠到右边'}" title="${side ? '换成大窗口' : '靠到右边'}">${icon(side ? 'expand' : 'sidebar')}</button>`);
}
{
  const open2 = openDialog;
  openDialog = function(...args){
    dialog.classList.remove('dk-peek');
    return open2(...args);
  };
  const card2 = planCardOpen;
  planCardOpen = function(id){const out = card2(id);dkPeekDress();return out;};
  const paint2 = planCardPaint;
  planCardPaint = function(id){paint2(id);if(dialog.dataset.view===`plan:${id}`) dkPeekDress();};
  const show2 = showTask;
  showTask = function(t){
    const out = show2(t);
    if(dialog.open && (dialog.dataset.view || '').match(/^(task|plan):/)) dkPeekDress();
    return out;
  };
  const act3 = wkViewAction;
  wkViewAction = function(button,name,id){
    if(name!=='dkpeek') return act3(button,name,id);
    uiPrefSet('stepView',id==='full' ? 'full' : null);
    const view = dialog.dataset.view || '';
    if(dialog.open && view){try{dialogReopen(view);}catch(error){showToast(error.message,true);}}
    return true;
  };
}
// 点侧栏外面：收起侧栏，再把这一下点击交给下面的页面（点的是另一个步骤，侧栏就换成那一个，不闪）。
dialog.addEventListener('click',event=>{
  if(event.target!==dialog || !dialog.classList.contains('dk-peek')) return;
  const r = dialog.getBoundingClientRect();
  if(event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom) return;
  if(dialog.querySelector('form[aria-busy="true"]')) return;
  event.stopPropagation();
  const draft = dialog.dataset.view || '';
  if(draft.startsWith('plan:') && typeof planKeep==='function') planKeep(draft.slice(5));
  closeDialog();
  cancelClosing();
  dk.swapClose = true;
  if(dialog.open) dialog.close();
  const under = document.elementFromPoint(event.clientX,event.clientY);
  const hit = under?.closest?.('button,a,[data-action],[role=button],[data-wg],label,summary,input,select');
  if(!hit) return;
  dialog.classList.add('dk-peek-swap');
  requestAnimationFrame(()=>requestAnimationFrame(()=>dialog.classList.remove('dk-peek-swap')));
  if(hit.matches('input:not([type=checkbox]):not([type=radio]),select,textarea')) hit.focus();else hit.click();
},true);
// 上面那样收起再打开时，「已关闭」的通知是在新内容装好以后才到的：拦下它，别把新窗口的记号清掉。没有再打开就照常放行。
dialog.addEventListener('close',event=>{
  const swapped = dk.swapClose && dialog.open;
  dk.swapClose = false;
  if(swapped) event.stopImmediatePropagation();
},true);
// 侧栏开着的时候，滚轮在侧栏外面照样滚后面的页面。
dialog.addEventListener('wheel',event=>{
  if(event.target!==dialog || !dialog.classList.contains('dk-peek')) return;
  const under = document.elementsFromPoint(event.clientX,event.clientY).find(el=>el!==dialog && !dialog.contains(el));
  let box = under;
  while(box && box!==document.body && box!==document.documentElement){
    const s = getComputedStyle(box);
    if(/(auto|scroll)/.test(s.overflowY) && box.scrollHeight > box.clientHeight+1 && (event.deltaY < 0 ? box.scrollTop > 0 : box.scrollTop+box.clientHeight < box.scrollHeight-1)) break;
    box = box.parentElement;
  }
  if(box && box!==document.body && box!==document.documentElement) box.scrollBy(event.deltaX,event.deltaY);else window.scrollBy(event.deltaX,event.deltaY);
},{passive:true});
window.addEventListener('resize',()=>{if(dialog.open && /^(task|plan):/.test(dialog.dataset.view || '')) dialog.classList.toggle('dk-peek',dkPeekOn());});
// 概览里没放大的阶段，标题一行是一个按钮：键盘上按回车或空格也能放大。
document.addEventListener('keydown',event=>{
  if(!['Enter',' '].includes(event.key) || !event.target.matches?.('.dk-pick')) return;
  event.preventDefault();
  event.target.click();
});

/* ---------- 26. 换语言以后整页重画一遍 ----------
   步骤、阶段、里程碑的名字是画页面时翻译的（planT），从英文换回中文时页面上的字不会自己变回来，
   流程图、甘特图、概览里就留着英文名。换语言时把当前页面重画一遍；开着的步骤或任务窗口也重画。 */
document.addEventListener('i18n:change',()=>{
  if(typeof state==='undefined' || !state?.user) return;
  try{
    render();
    const view = dialog.open ? dialog.dataset.view || '' : '';
    if(/^(plan|task):/.test(view)) dialogReopen(view);
  }catch(error){ /* 重画失败时留着原来的页面，下一次刷新会补上 */ }
});

/* ---------- 27. 撤销只放在提示上 ----------
   顶栏原来有一个「撤销」图标，大多数时候是灰的，点了也只是说「没有可以撤销的操作」。拿掉。
   改完东西以后左下角的提示上有「撤销」（Ctrl+Z / ⌘Z 照旧）。
   原来的毛病：步骤或任务窗口开着的时候，提示在窗口外面，浏览器把窗口以外的东西都当成点不到的，
   点「撤销」等于点在窗口外面，窗口关了，什么也没撤销。现在窗口开着时把提示挪到窗口里面（仍然显示在左下角）。 */
function wkUndoButton(){return '';}
function dkToastHome(){
  const home = dialog.open ? dialog : document.body;
  if(toast.parentElement===home) return;
  const showing = !toast.hidden;
  try{if(toast.matches(':popover-open')) toast.hidePopover();}catch{/* 旧内核 */}
  home.appendChild(toast);
  if(showing){try{toast.showPopover();}catch{/* 旧内核 */}}
}
{
  const raw = wk.toast, rawAct = wk.toastAct, open3 = openDialog;
  wk.toast = function(...args){dkToastHome();return raw.apply(this,args);};
  wk.toastAct = function(...args){dkToastHome();return rawAct.apply(this,args);};
  // 换窗口内容时整个窗口会重写：先把提示拿出来，写完再放回去，正显示着的提示不丢。
  openDialog = function(...args){
    if(toast.parentElement===dialog) document.body.appendChild(toast);
    const out = open3(...args);
    dkToastHome();
    return out;
  };
  dialog.addEventListener('close',()=>dkToastHome());
}
// 保险：提示万一还在窗口外面（被窗口挡成点不到），点在提示的位置上也算点提示，不算点窗口外面。
document.addEventListener('click',event=>{
  if(event.target!==dialog || toast.hidden) return;
  const r = toast.getBoundingClientRect();
  if(!r.width || event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) return;
  event.stopImmediatePropagation();
  const hit = [...toast.querySelectorAll('button')].find(b=>{const q = b.getBoundingClientRect();return event.clientX >= q.left && event.clientX <= q.right && event.clientY >= q.top && event.clientY <= q.bottom;});
  dkToastHome();
  if(hit) hit.click();
},true);

/* ---------- 28. 图纸记录里的三种动作有了名字 ----------
   12 月 3 日那一版里多了「上传文件」「添加批注」「受控发放」三种记录。从那一版接过来的图纸带着这些记录，以前只显示成「处理图纸」。 */
Object.assign(actions,{uploaded:'上传了文件',annotated:'添加批注',issued:'受控发放'});

/* ---------- 29. 侧栏直接拖着排 ----------
   以前要进「自定义侧栏」才能调顺序。现在按住侧栏里的一项拖就行（和首页栏目、页签一样的拿起来、让开、落下）；
   分隔线也能拖。存的是同一份设置，「自定义侧栏」里的顺序跟着变。隐藏的入口留在原来的位置上。
   做法：侧栏原来是几段 <nav> 夹着分隔线，拖动要求各项是并排的兄弟节点，所以把每一项拆成自己的一段。 */
{
  const prev = sideNavHtml;
  sideNavHtml = function(link,list){
    const t = document.createElement('template');
    t.innerHTML = prev(link,list);
    const out = [];
    for(const node of [...t.content.children]){
      if(node.matches('nav.lk-nav:not(.lk-projects)')){
        for(const a of [...node.children]){
          const nav = node.cloneNode(false);
          const key = (a.getAttribute('href') || '').replace(/^#/,'');
          if(key) nav.dataset.sideKey = key;
          nav.append(a);
          out.push(nav.outerHTML);
        }
      }else{
        if(node.matches('hr.lk-div')) node.dataset.sideKey = '-';
        else if(node.matches('.lk-projects')) node.dataset.sideKey = 'projects';
        out.push(node.outerHTML);
      }
    }
    return out.join('');
  };
}
function dkSideSave(keys){
  sideApply(prefs=>{
    const shown = new Set(keys);
    let i = 0;
    prefs.order = prefs.order.map(key=>shown.has(key) ? keys[i++] : key);
  });
}
LIFT_SORTS.push({item:'.lk-side>[data-side-key]',box:'.lk-side',handle:'.lk-link:not(.lk-proj):not(.lk-all),hr.lk-div',grab:'.lk-link',key:el=>el.dataset.sideKey,done:keys=>dkSideSave(keys)});
// 链接自带的拖放（拖出一个网址）会把这次拖动打断：侧栏里不要。
document.addEventListener('dragstart',event=>{if(event.target.closest?.('.lk-side')) event.preventDefault();});
