'use strict';
/* 第二十三版（2026-11-28）：项目概览页的图表、通知中心、标准图库连不上时的说明。
   · 项目概览：项目页的第一个页签。任务完成情况、近 8 周的累计派发与完成、图纸在各审签环节的张数和最久等待、
     每个人手上的任务数、每周盖章张数、接下来到期的任务、最近的审签动态。数字全部来自后台的汇总（p.stats），
     所以项目经理和普通成员看到的是同一组数；任务清单和动态只列各自看得到的记录。
   · 通知中心：顶栏的铃铛。把「等我处理的」「别人对我的图纸和任务做了什么」「快到期的」按时间排成一列，
     已读状态存在这台电脑的浏览器里（按账号分开）。
   · 标准图库：图纸不在工程协同台里，由办公室内网的另一台电脑提供。连不上时说清楚原因和处理办法；
     演示环境里另外放一份样例目录，方便看这一页有内容时的样子。
   图表的画法照 dataviz 的规则：线宽 2px、柱子不超过 24px、数据端圆角 4px、相邻色块之间留 2px 间隙、
   文字只用文字颜色、只给端点和最大值写数、每张图都有悬停说明和数据表。 */

/* ---------- 共用的小件 ---------- */
// 安静的空状态：一个线条图标、一句话、最多一个按钮。
function quiet(symbol,title,text='',extra=''){
  return `<div class="hq"><span class="hq-ico">${icon(symbol)}</span><strong>${title}</strong>${text ? `<p>${text}</p>` : ''}${extra}</div>`;
}
// 多久以前：一小时内写分钟，当天写小时，一周内写天数，更早写日期。
function agoParts(value){
  const then = new Date(String(value).length===10 ? `${value}T00:00` : value), now = new Date();
  const minutes = Math.max(0,Math.round((now-then)/6e4)), days = dayGap(dayOf(dayKey(then)),dayOf(todayDate()));
  if(minutes < 1) return ['刚刚',''];
  if(minutes < 60) return [`${minutes} 分钟前`,''];
  if(days===0) return [`${Math.round(minutes/60)} 小时前`,''];
  if(days===1) return ['昨天',''];
  if(days < 7) return [`${days} 天前`,''];
  return [`${then.getMonth()+1}-${String(then.getDate()).padStart(2,'0')}`,''];
}
function ago(value){return `<time datetime="${esc(value)}" title="${esc(time(value,true).replace(/<[^>]+>/g,''))}">${agoParts(value)[0]}</time>`;}
function weekLabel(start){const d = dayOf(start);return `${d.getMonth()+1}/${d.getDate()}`;}
// 纵轴的上限：取一个整齐的数，而且一半也是整数（刻度写 0、一半、上限）。
function niceMax(value){
  const half = [1,2,3,4,5,6,8,10,12,15,20,25,30,40,50,60,80,100,150,200,300,500].find(n=>value <= n*2) || Math.ceil(value/2);
  return half*2;
}

/* ---------- 图：环形进度（一个比例） ---------- */
function ringMeter(done,total,label){
  const share = total ? done/total : 0, r = 42, c = 2*Math.PI*r;
  return `<span class="ring" role="img" aria-label="${esc(label)} ${done}/${total}"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="ring-track" cx="50" cy="50" r="${r}"/>${share ? `<circle class="ring-fill" cx="50" cy="50" r="${r}" stroke-dasharray="${(c*share).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 50 50)"/>` : ''}</svg><span class="ring-num"><b>${done}</b><i>/${total}</i><small>${esc(label)}</small></span></span>`;
}

/* ---------- 图：折线和柱子。要按容器的实际宽度画，所以先放一个占位，渲染完再量宽度 ---------- */
const charts = new Map();
let chartSeq = 0;
function chartSlot(kind,data,label){
  const id = `ch-${++chartSeq}`;
  charts.set(id,{kind,data});
  queueMicrotask(drawCharts);
  return `<div class="ch" id="${id}" data-chart="${kind}" role="img" aria-label="${esc(label)}"></div>`;
}
function burnPoints(st){
  let created = st.base?.created || 0, done = st.base?.done || 0;
  return (st.weeks || []).map(w=>({start:w.start, created:(created += w.created), done:(done += w.done), week:w.done}));
}
function burnSvg(points,W){
  const H = 196, m = {l:30,r:38,t:14,b:26}, n = points.length;
  const top = niceMax(Math.max(1,...points.map(p=>p.created)));
  const x = i => m.l+(W-m.l-m.r)*(n > 1 ? i/(n-1) : 0), y = v => m.t+(H-m.t-m.b)*(1-v/top);
  const line = key => points.map((p,i)=>`${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[key]).toFixed(1)}`).join('');
  const ticks = [0,top/2,top].map(v=>`<g class="ch-tick"><line x1="${m.l}" x2="${W-m.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${m.l-6}" y="${y(v)+4}" text-anchor="end">${v}</text></g>`).join('');
  const every = W < 420 ? 2 : 1;
  const labels = points.map((p,i)=>(n-1-i) % every ? '' : `<text class="ch-x" x="${x(i)}" y="${H-7}" text-anchor="${i===n-1 ? 'end' : i ? 'middle' : 'start'}">${i===n-1 ? '本周' : weekLabel(p.start)}</text>`).join('');
  const last = points[n-1];
  // 两条线的末端各写一个数；挨得太近时把上面的往上、下面的往下各挪一点。
  let yc = y(last.created), yd = y(last.done);
  if(Math.abs(yc-yd) < 14){const mid = (yc+yd)/2;yc = mid-7;yd = mid+7;}
  const ends = `<text class="ch-end" x="${x(n-1)+8}" y="${yc+4}">${last.created}</text><text class="ch-end" x="${x(n-1)+8}" y="${yd+4}">${last.done}</text>`;
  const area = `${line('done')}L${x(n-1).toFixed(1)} ${y(0)}L${x(0).toFixed(1)} ${y(0)}Z`;
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${ticks}<path class="ch-area" d="${area}"/><path class="ch-line scope" d="${line('created')}"/><path class="ch-line done" d="${line('done')}"/><circle class="ch-dot scope" cx="${x(n-1)}" cy="${y(last.created)}" r="4"/><circle class="ch-dot done" cx="${x(n-1)}" cy="${y(last.done)}" r="4"/>${ends}${labels}<g class="ch-cross" hidden><line y1="${m.t}" y2="${H-m.b}"/><circle class="ch-dot scope" r="4"/><circle class="ch-dot done" r="4"/></g></svg>`;
}
function colsSvg(points,W){
  const H = 196, m = {l:30,r:12,t:20,b:26}, n = points.length;
  const top = niceMax(Math.max(1,...points.map(p=>p.value)));
  const band = (W-m.l-m.r)/n, width = Math.min(24,Math.max(8,band*.55));
  const y = v => m.t+(H-m.t-m.b)*(1-v/top), base = y(0);
  const best = Math.max(...points.map(p=>p.value));
  const ticks = [0,top/2,top].map(v=>`<g class="ch-tick"><line x1="${m.l}" x2="${W-m.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${m.l-6}" y="${y(v)+4}" text-anchor="end">${v}</text></g>`).join('');
  const every = W < 420 ? 2 : 1;
  const cols = points.map((p,i)=>{
    const cx = m.l+band*(i+.5), x0 = cx-width/2, h = base-y(p.value), r = Math.min(4,h);
    const bar = p.value ? `<path class="ch-col${i===n-1 ? ' now' : ''}" d="M${x0} ${base}V${base-h+r}a${r} ${r} 0 0 1 ${r} ${-r}h${width-2*r}a${r} ${r} 0 0 1 ${r} ${r}V${base}Z"/>` : `<line class="ch-zero" x1="${x0}" x2="${x0+width}" y1="${base}" y2="${base}"/>`;
    // 只给本周和最高的那一周写数，其余的看刻度和悬停说明。
    const value = p.value && (i===n-1 || p.value===best) ? `<text class="ch-end" x="${cx}" y="${base-h-6}" text-anchor="middle">${p.value}</text>` : '';
    const label = (n-1-i) % every ? '' : `<text class="ch-x" x="${cx}" y="${H-7}" text-anchor="middle">${i===n-1 ? '本周' : weekLabel(p.start)}</text>`;
    return `${bar}${value}${label}<rect class="ch-hit" x="${m.l+band*i}" y="${m.t}" width="${band}" height="${H-m.t-m.b}" data-i="${i}"/>`;
  }).join('');
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${ticks}${cols}</svg>`;
}
function drawCharts(){
  for(const [id,chart] of charts){
    const box = document.getElementById(id);
    if(!box){charts.delete(id);continue;}
    const W = Math.floor(box.clientWidth);
    if(W < 120 || box.dataset.w===String(W)) continue;
    box.dataset.w = W;
    box.innerHTML = `${chart.kind==='burn' ? burnSvg(chart.data,W) : colsSvg(chart.data,W)}<div class="ch-tip" hidden></div>`;
  }
}
function chartHover(event){
  const box = event.target.closest?.('.ch');
  for(const other of document.querySelectorAll('.ch.is-hover')) if(other!==box) chartLeave(other);
  if(!box) return;
  const chart = charts.get(box.id), svg = box.querySelector('svg'), tip = box.querySelector('.ch-tip');
  if(!chart || !svg || !tip) return;
  const rect = svg.getBoundingClientRect(), W = rect.width, px = event.clientX-rect.left, n = chart.data.length;
  let i, cx, rows, head;
  if(chart.kind==='burn'){
    const l = 30, r = 38;
    i = Math.max(0,Math.min(n-1,Math.round((px-l)/(W-l-r)*(n-1))));
    cx = l+(W-l-r)*(n > 1 ? i/(n-1) : 0);
    const p = chart.data[i], top = niceMax(Math.max(1,...chart.data.map(d=>d.created))), y = v => 14+(196-14-26)*(1-v/top);
    const cross = svg.querySelector('.ch-cross');
    cross.hidden = false;
    cross.querySelector('line').setAttribute('x1',cx);cross.querySelector('line').setAttribute('x2',cx);
    const [a,b] = cross.querySelectorAll('circle');
    a.setAttribute('cx',cx);a.setAttribute('cy',y(p.created));b.setAttribute('cx',cx);b.setAttribute('cy',y(p.done));
    head = i===n-1 ? '本周' : `${weekLabel(p.start)} 这一周`;
    rows = `<li><i class="sw scope"></i><span>累计派发</span><b>${p.created}</b></li><li><i class="sw done"></i><span>累计完成</span><b>${p.done}</b></li><li class="ch-tip-note"><span>这一周完成</span><b>${p.week}</b></li>`;
  }else{
    const hit = event.target.closest('.ch-hit');
    if(!hit) return chartLeave(box);
    i = Number(hit.dataset.i);
    cx = Number(hit.getAttribute('x'))+Number(hit.getAttribute('width'))/2;
    const p = chart.data[i];
    for(const col of svg.querySelectorAll('.ch-hit')) col.classList.toggle('on',col===hit);
    head = i===n-1 ? '本周' : `${weekLabel(p.start)} 这一周`;
    rows = `<li><i class="sw done"></i><span>${p.label}</span><b>${p.value}</b></li>`;
  }
  box.classList.add('is-hover');
  tip.innerHTML = `<strong>${head}</strong><ul>${rows}</ul>`;
  tip.hidden = false;
  const tw = tip.offsetWidth;
  tip.style.left = `${Math.max(0,Math.min(W-tw,cx+12 > W-tw ? cx-tw-12 : cx+12))}px`;
}
function chartLeave(box){
  box.classList.remove('is-hover');
  const tip = box.querySelector('.ch-tip'), cross = box.querySelector('.ch-cross');
  if(tip) tip.hidden = true;
  if(cross) cross.hidden = true;
  for(const col of box.querySelectorAll('.ch-hit.on')) col.classList.remove('on');
}
document.addEventListener('pointermove',chartHover);
document.addEventListener('pointerleave',()=>{for(const box of document.querySelectorAll('.ch.is-hover')) chartLeave(box);},true);
if(typeof ResizeObserver==='function') new ResizeObserver(()=>drawCharts()).observe(document.getElementById('root'));

/* ---------- 项目概览 ---------- */
function dashCard(cls,title,sub,body,tools=''){
  return `<section class="dc ${cls}"><header class="dc-head"><h3>${title}</h3>${sub ? `<span class="dc-sub">${sub}</span>` : ''}${tools}</header><div class="dc-body">${body}</div></section>`;
}
// 图表右上角的小按钮：在图和数据表之间切换。
function tableToggle(){return `<button type="button" class="button icon compact dc-tog" data-action="view-dash-table" aria-pressed="false" aria-label="数据表" title="数据表">${icon('table')}</button>`;}
function dataTable(head,rows){
  return `<div class="dc-table" hidden><table><thead><tr>${head.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map((c,i)=>i ? `<td>${c}</td>` : `<th scope="row">${c}</th>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
/* 概览页的排法（第三十版改过）：项目负责人打开这一页，先要知道「哪里要我管」，再看流程、期限、人，最后才是趋势。
   第三十二版按使用的人的意见又调过：图放在最上面（任务环形图和任务进度；每周盖章和人员负荷），
   下面是「需要关注」「接下来到期」和最近动态。原来的「图纸审签」各环节柱形图去掉了：卡在哪一步写在页面顶上那一行里，
   停住的图纸一张张列在「需要关注」里。 */
function dashAttention(p){
  const st = p.stats || {};
  const tasks = state.tasks.filter(t=>t.project_id===p.id && t.status!=='done');
  const late = tasks.filter(isLate).sort(byDue), unack = tasks.filter(t=>!t.received_at && !isLate(t));
  const units = flowUnits().filter(e=>e.project_id===p.id);
  const stalled = units.filter(e=>inFlight(e) && e.status!=='returned' && isStalled(e)).sort(byWait), returned = units.filter(e=>e.status==='returned').sort(byWait);
  const face = id => member(id) ? `<span class="pc-face is-link" role="button" tabindex="-1" data-action="view-person" data-id="${id}">${avatar(member(id))}</span>` : '';
  const taskRow = t => `<li><div class="wk-row" role="button" tabindex="0" data-action="task" data-id="${t.id}"><i class="ty${t.parent_id != null ? ' sub' : ''}" aria-hidden="true"></i><span class="ht-text"><span class="ht-title">${esc(t.title)}</span><span class="ht-sub"><span>${taskKey(t)}</span>${t.received_at ? '' : '<span class="wait">未签收</span>'}</span></span><span class="wk-when">${dueLabel(t)}</span><span class="wk-act">${canNudgeTask(t) ? nudgeButton('tasks',t.id,t.received_at ? '提醒处理' : '提醒签收','mini-act is-icon') : ''}${face(t.assignee_id)}</span></div></li>`;
  const unitRow = e => `<li><div class="wk-row" role="button" tabindex="0" data-action="${e.pack ? 'package' : 'drawing'}" data-id="${e.id}"><span class="type ${e.pack ? 'set' : 'drawing'}">${icon(e.pack ? 'folder' : 'file')}</span><span class="ht-text"><span class="ht-title">${esc(e.title)}</span><span class="ht-sub"><span>${FLOW_LABEL[e.status] || ''}</span>${e.status==='returned' ? '<span class="wait">已退回</span>' : ''}</span></span><span class="wk-when">${waitChip(e)}</span><span class="wk-act">${canNudgeDoc(e) ? nudgeButton(e.pack ? 'sets' : 'drawings',e.id,'提醒处理','mini-act is-icon') : ''}${face(holdersOf(e).find(id=>id != null))}</span></div></li>`;
  const group = (label,count,rows,more,tone='') => count ? `<section class="wk-group${tone}"><h3><span>${label}</span><b>${count}</b></h3><ul class="wk-list">${rows.join('')}</ul>${more}</section>` : '';
  const jump = (tab,text) => `<button type="button" class="wk-more" data-action="view-ptab" data-id="${tab}"><span>${text}</span></button>`;
  const lateAll = Math.max(st.tasks_late || 0,late.length);
  const body = [
    group('逾期任务',lateAll,late.slice(0,3).map(taskRow),late.length > 3 ? jump('tasks',`其余 ${lateAll-3} 条`) : lateAll > late.length ? `<p class="wk-more is-note"><span>另有 ${lateAll-late.length} 条你没有查看权限</span></p>` : '',' is-late'),
    group('审签滞留',stalled.length,stalled.slice(0,3).map(unitRow),stalled.length > 3 ? jump('drawings',`其余 ${stalled.length-3} 件`) : ''),
    group('被退回的图纸',returned.length,returned.slice(0,2).map(unitRow),returned.length > 2 ? jump('drawings',`其余 ${returned.length-2} 件`) : ''),
    group('未签收的任务',unack.length,unack.slice(0,2).map(taskRow),unack.length > 2 ? jump('tasks',`其余 ${unack.length-2} 条`) : ''),
  ].join('');
  return dashCard('dc-attn','需要关注','',body || quiet('check','没有需要关注的问题','没有逾期的任务，也没有停了 3 天以上或被退回的图纸。'));
}
function dashTasks(p){
  const st = p.stats, by = st.by_status || {pending:st.tasks-st.tasks_done,progress:0,done:st.tasks_done};
  if(!st.tasks) return dashCard('dc-tasks','任务','',quiet('task','还没有任务',canRootTask() && p.status!=='closed' ? '' : '任务派发后，这里显示完成情况。',canRootTask() && p.status!=='closed' ? `<button type="button" class="button primary" data-action="new-task" data-project="${p.id}">${icon('plus')}派发任务</button>` : ''));
  const row = (key,label,tone) => `<li><button type="button" data-action="view-dash-status" data-id="${key}" title="在任务页签里看"${by[key] ? '' : ' disabled'}><i class="sw ${tone}"></i><span>${label}</span><b>${by[key]}</b></button></li>`;
  const bar = `<span class="stbar" aria-hidden="true">${[['pending','plan'],['progress','run'],['done','done']].filter(([key])=>by[key]).map(([key,tone])=>`<i class="${tone}" style="flex:${by[key]}"></i>`).join('')}</span>`;
  const flags = `<div class="dt-flags"><span class="dt-flag${st.tasks_late ? ' late' : ''}">${icon('alert')}<span>逾期</span><b>${st.tasks_late || 0}</b></span><span class="dt-flag">${icon('clock')}<span>7 天内截止</span><b>${st.due_week || 0}</b></span></div>`;
  return dashCard('dc-tasks','任务','',`<div class="dt">${ringMeter(st.tasks_done || 0,st.tasks,'已完成')}<div class="dt-side">${bar}<ul class="dt-legend">${row('pending','待开始','plan')}${row('progress','进行中','run')}${row('done','已完成','done')}</ul></div></div>${flags}`);
}
function dashBurn(p){
  const st = p.stats, points = burnPoints(st);
  if(!points.length) return '';
  const legend = `<span class="ch-legend"><span><i class="sw scope line"></i><span>累计派发</span></span><span><i class="sw done line"></i><span>累计完成</span></span></span>`;
  const table = dataTable(['周','累计派发','累计完成','这一周完成'],points.map((w,i)=>[i===points.length-1 ? '本周' : weekLabel(w.start),w.created,w.done,w.week]));
  const body = st.tasks ? `${chartSlot('burn',points,'近 8 周累计派发和累计完成的任务数')}${table}` : quiet('chart','还没有任务','任务派发后，这里显示每周的累计派发和完成。');
  return dashCard('dc-burn','任务进度','近 8 周',body,st.tasks ? `${legend}${tableToggle()}` : '');
}
const PIPE = [['draft','设计'],['checking','标准化'],['reviewing','审核'],['approving','批准'],['awaiting_stamp','盖章'],['stamped','已盖章']];
function dashPipeline(p){
  const st = p.stats, counts = sheetCounts(p), total = SHEET_ORDER.reduce((sum,key)=>sum+counts[key],0);
  const active = p.status!=='closed';
  if(!total) return dashCard('dc-pipe','图纸审签','',quiet('file','还没有图纸',active ? '图纸送审后，这里显示每个环节的张数和最久等待的天数。' : '',active && canDraw() ? `<button type="button" class="button" data-action="drawing-batch" data-project="${p.id}">${icon('upload')}上传图纸包</button>` : ''));
  const today = dayOf(todayDate());
  const units = flowUnits().filter(e=>e.project_id===p.id && inFlight(e)).sort(byWait);
  const cells = PIPE.map(([key,label])=>{
    const n = key==='draft' ? counts.draft+counts.returned : counts[key];
    const since = key==='draft' ? st.stages?.returned?.since : st.stages?.[key]?.since;
    const days = since && key!=='stamped' ? Math.max(0,dayGap(dayOf(since),today)) : 0;
    const holder = key==='stamped' ? null : units.find(e=>(key==='draft' ? e.status==='returned' : e.status===key));
    return {key,label,n,days,waiting:Boolean(since) && key!=='stamped',holder,back:key==='draft' ? counts.returned : 0};
  });
  const most = Math.max(1,...cells.map(c=>c.n));
  const stuck = cells.filter(c=>c.waiting && c.n && c.days >= STALL_DAYS).sort((a,b)=>b.days-a.days)[0];
  const cell = c => {
    const names = c.holder ? holdersOf(c.holder).filter(id=>id != null).map(memberName) : [];
    const wait = c.key==='stamped' ? '<span class="ps-wait is-none">归档</span>' : c.waiting && c.n ? `<span class="ps-wait wait${c.days >= STALL_DAYS ? ' stall' : ''}">${c.days ? `最久 ${c.days} 天` : '今天'}</span>` : '<span class="ps-wait is-none">—</span>';
    return `<li class="ps${c===stuck ? ' is-stuck' : ''}${c.n ? '' : ' is-zero'}${c.key==='stamped' ? ' is-end' : ''}"><button type="button" data-action="view-dash-stage" data-id="${c.key}" title="在图纸页签里看"${c.n ? '' : ' disabled'}><span class="ps-col" aria-hidden="true"><i style="height:${Math.max(c.n ? 6 : 2,Math.round(c.n/most*56))}px"></i></span><b class="ps-n">${c.n}</b><span class="ps-name">${c.label}</span>${wait}${c.back ? `<span class="ps-note">含退回 ${c.back}</span>` : names.length && c.n ? `<span class="ps-note">${esc(names[0])}${names.length > 1 ? ` +${names.length-1}` : ''}</span>` : '<span class="ps-note"></span>'}</button></li>`;
  };
  const lead = stuck ? `<p class="pipe-lead">${icon('alert')}<span><span>卡点在</span><b>${stuck.label}</b></span><span class="wait stall">最久 ${stuck.days} 天</span></p>` : `<p class="pipe-lead is-ok">${icon('check')}<span>没有等待满 ${STALL_DAYS} 天的图纸</span></p>`;
  return dashCard('dc-pipe','图纸审签',`共 ${total} 张`,`${lead}<ol class="pipe">${cells.map(cell).join('')}</ol>`);
}
function dashWeekly(p){
  const weeks = p.stats.weeks || [];
  if(!weeks.length) return '';
  const points = weeks.map(w=>({start:w.start,value:w.stamped,label:'盖章'}));
  const sum = points.reduce((n,w)=>n+w.value,0);
  const table = dataTable(['周','盖章张数'],points.map((w,i)=>[i===points.length-1 ? '本周' : weekLabel(w.start),w.value]));
  const body = sum ? `${chartSlot('cols',points,'近 8 周每周盖章的图纸张数')}${table}` : quiet('stamp','近 8 周没有图纸盖章');
  return dashCard('dc-week','每周盖章','近 8 周',body,sum ? `<span class="dc-total"><b>${sum}</b><span>张</span></span>${tableToggle()}` : '');
}
function dashLoad(p){
  const rows = [...(p.stats.load || [])].sort((a,b)=>b.open-a.open || b.late-a.late || b.done-a.done);
  if(!rows.length) return dashCard('dc-load','人员负荷','',quiet('users','尚未派发'));
  const busy = rows.filter(r=>r.open), most = Math.max(1,...rows.map(r=>r.open));
  const shown = (busy.length ? busy : rows).slice(0,6);
  const row = r => {
    const m = member(r.id), fine = r.open-r.late;
    const bar = r.open ? `<span class="ld-bar" style="width:${Math.max(6,Math.round(r.open/most*100))}%">${fine ? `<i class="open" style="flex:${fine}"></i>` : ''}${r.late ? `<i class="late" style="flex:${r.late}"></i>` : ''}</span>` : '';
    return `<li><button type="button" class="ld-row" data-action="view-person" data-id="${r.id}" data-project="${p.id}" title="看这个人的任务"${m ? '' : ' disabled'}><span class="ld-who">${who(r.id)}</span><span class="ld-track">${bar}</span><span class="ld-num"><b>${r.open}</b>${r.late ? `<span class="wait stall">逾期 ${r.late}</span>` : ''}</span></button></li>`;
  };
  const more = rows.length > shown.length ? `<button type="button" class="text-button dc-more" data-action="view-ptab" data-id="people">全部 ${rows.length} 人</button>` : '';
  const legend = `<span class="ch-legend"><span><i class="sw open"></i><span>未完成</span></span><span><i class="sw late"></i><span>其中逾期</span></span></span>`;
  return dashCard('dc-load','人员负荷','未完成的任务数',`${busy.length ? '' : '<p class="dc-note">所有任务都已完成。</p>'}<ul class="ld">${shown.map(row).join('')}</ul>${more}`,legend);
}
function dashNext(p){
  // 逾期的已经排在「需要关注」里，这里只列还没到期的，两张卡片不重复。
  const open = state.tasks.filter(t=>t.project_id===p.id && t.status!=='done' && !isLate(t)).sort(byDue);
  const title = '接下来到期';
  const more = open.length > 5 ? `<button type="button" class="text-button dc-more" data-action="view-ptab" data-id="tasks">全部 ${open.length} 条</button>` : '';
  return dashCard('dc-next',title,'',open.length ? `<ul class="pk-list">${open.slice(0,5).map(taskRowHtml).join('')}</ul>${more}` : quiet('check','没有即将到期的任务'));
}
function feedVerb(e){
  if(e.kind==='set' && e.action==='created') return '登记图纸包';
  return actions[e.action] || ({restarted:'重新送审'})[e.action] || '更新图纸';
}
function feedRef(e){
  const visible = e.kind==='set' ? packages().some(s=>s.id===e.ref) : state.drawings.some(d=>d.id===e.ref);
  const text = `${e.code ? `<span class="mono">${esc(e.code)}</span> ` : ''}${esc(e.title)}`;
  return visible ? `<button type="button" class="fd-ref" data-action="${e.kind==='set' ? 'package' : 'drawing'}" data-id="${e.ref}">${text}</button>` : `<span class="fd-ref">${text}</span>`;
}
function dashFeed(p){
  if(!Array.isArray(state.feed)) return '';
  // 同一张图纸连着几步只留最近的一步，不然一张图纸会占满这一栏。
  const seen = new Set();
  const list = state.feed.filter(e=>e.project_id===p.id && !seen.has(`${e.kind}:${e.ref}`) && seen.add(`${e.kind}:${e.ref}`)).slice(0,6);
  const row = e => {
    const m = member(e.actor_id);
    return `<li><span class="pc-face${m ? ' is-link" role="button" tabindex="-1" data-action="view-person" data-id="'+m.id : ''}">${m ? avatar(m) : '<span class="avatar" aria-hidden="true">?</span>'}</span><span class="fd-text"><span class="fd-line">${personName(e.actor_id,'b')}<span>${feedVerb(e)}</span></span>${feedRef(e)}${e.note && e.action==='returned' ? `<q class="fd-note">${esc(e.note)}</q>` : ''}</span>${ago(e.created_at)}</li>`;
  };
  return dashCard('dc-feed','最近动态','近 30 天',list.length ? `<ul class="fd">${list.map(row).join('')}</ul>` : quiet('clock','近 30 天没有审签动态'));
}
// 刚建好的项目：没有任务也没有图纸。不摆一排空图表，只说清楚接下来做什么。
function dashStart(p){
  const active = p.status!=='closed';
  const step = (n,title,text,action='') => `<li><span class="ds-n">${n}</span><span class="ds-text"><strong>${title}</strong><span>${text}</span></span>${action}</li>`;
  return `<section class="dash" aria-label="概览"><div class="dc ds"><header class="dc-head"><h3>这个项目还没有内容</h3></header><ol class="ds-steps">
    ${step(1,'派发任务','把工作分给各组负责人，负责人可以再往下分。',active && canRootTask() ? `<button type="button" class="button primary" data-action="new-task" data-project="${p.id}">${icon('plus')}派发任务</button>` : '')}
    ${step(2,'上传图纸','一次拖入一个文件夹就是一个图纸包，也可以新建单张图纸。',active && canDraw() ? `<button type="button" class="button" data-action="drawing-batch" data-project="${p.id}">${icon('upload')}上传图纸包</button>` : '')}
    ${step(3,'审签和盖章','任务派发、图纸送审后，这一页显示进度和每周盖章的张数。')}
  </ol></div></section>`;
}
function projectDash(p){
  const st = p.stats || {}, counts = sheetCounts(p), sheets = SHEET_ORDER.reduce((sum,key)=>sum+counts[key],0);
  if(!st.tasks && !sheets) return dashStart(p);
  // 第三十八版：概览只回答「工作走到哪一步、谁负责、哪里要管」：各小组一行，工作流看板（按任务类型分列），需要关注和接下来到期。
  // 趋势图（任务环形图、任务进度、每周盖章、人员负荷、最近动态）挪到「统计」页签，要看的时候再去看。
  return projectLayoutHtml(p);
}
function projectCharts(p){
  const st = p.stats || {}, counts = sheetCounts(p), sheets = SHEET_ORDER.reduce((sum,key)=>sum+counts[key],0);
  if(!st.tasks && !sheets) return `<section class="dash" aria-label="统计">${quiet('chart','还没有可以统计的内容','任务派发、图纸送审以后，这里显示进度和每周盖章的张数。')}</section>`;
  return `<section class="dash" aria-label="统计"><div class="dash-grid">${dashTasks(p)}${dashBurn(p)}${dashWeekly(p)}${dashLoad(p)}${dashFeed(p)}</div></section>`;
}

/* ---------- 通知中心 ---------- */
const notif = {open:false, tab:'all', items:[]};
function notifKey(){return `desk.notif.${state.user.id}`;}
function notifStore(){
  let saved = null;
  try{saved = JSON.parse(localStorage.getItem(notifKey()));}catch{/* 读不到就当没有 */}
  // 第一次打开：近 3 天的算未读，更早的不算，免得一上来就是几十条。
  if(!saved?.seenAt) saved = {seenAt:new Date(Date.now()-3*864e5).toISOString(), read:[]};
  return saved;
}
function notifSave(saved){try{localStorage.setItem(notifKey(),JSON.stringify({seenAt:saved.seenAt,read:saved.read.slice(-300)}));}catch{/* 存不了就只在这一次有效 */}}
function localIso(d){return `${dayKey(d)}T${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}:00`;}
/* 通知的唯一来源。四类：
   1 审签：图纸到了我手里；我的图纸被退回、通过或盖章。
   2 任务：有人给我派发了任务；我派发的任务被完成。
   3 截止：我的任务明天到期、今天到期、已经逾期。
   4 跨组派发：等我审批；我的申请被同意或退回。 */
function notifItems(){
  if(!state?.user) return [];
  const uid = state.user.id, list = [], todo = todoMap(state), seen = new Set();
  const cutoff = new Date(Date.now()-30*864e5).toISOString().slice(0,19);
  for(const e of state.feed || []){
    if(!e.mine) continue;
    const key = `${e.kind}:${e.ref}`, first = !seen.has(key);
    seen.add(key);
    if(e.actor_id===uid) continue;
    const pack = e.kind==='set', thing = pack ? '图纸包' : '图纸';
    const item = todo.get(key)?.item;
    const base = {id:`e-${e.kind}-${e.id}`, at:e.created_at, actor:e.actor_id, title:`${e.code ? `${e.code} ` : ''}${e.title}`, pid:e.project_id, open:[pack ? 'package' : 'drawing',e.ref], symbol:pack ? 'folder' : 'file'};
    if(first && item && item.status!=='returned' && ['submitted','checked','reviewed','approved','restarted','cosigned'].includes(e.action)) list.push({...base, phrase:`送来${thing}，等你${FLOW_LABEL[item.status]}`, need:true});
    else if(e.author_id!==uid) continue;
    else if(e.action==='returned') list.push({...base, phrase:`退回了你的${thing}`, note:e.note, tone:'bad', need:first && Boolean(item)});
    else if(e.action==='stamped') list.push({...base, phrase:`给你的${thing}盖了章`, tone:'good', symbol:'stamp'});
    else if(['checked','reviewed','approved'].includes(e.action)) list.push({...base, phrase:`${actions[e.action]}了你的${thing}`});
  }
  for(const t of state.tasks){
    if(t.assignee_id===uid && t.created_by!==uid && t.created_at >= cutoff) list.push({id:`t-new-${t.id}`, at:t.created_at, actor:t.created_by, phrase:t.parent_id != null ? '给你派发了子任务' : '给你派发了任务', title:t.title, pid:t.project_id, open:['task',t.id], symbol:'task', need:t.status!=='done' && !t.received_at});
    if(t.created_by===uid && t.assignee_id!==uid && t.status==='done' && t.updated_at >= cutoff) list.push({id:`t-done-${t.id}`, at:t.updated_at, actor:t.assignee_id, phrase:'完成了你派发的任务', title:t.title, pid:t.project_id, open:['task',t.id], symbol:'check', tone:'good'});
    // 计划步骤带出来的任务：到期和逾期由下面「计划步骤」那一段提醒，这里不再提醒第二遍。
    if(t.assignee_id===uid && t.status!=='done' && t.due_at && !(t.auto && t.plan_card_id!=null && typeof planScope==='function' && Array.isArray(state.plan_cards))){
      const due = dayOf(String(t.due_at).slice(0,10)), left = daysLeft(String(t.due_at).slice(0,10)), now = new Date();
      const lateAt = localIso(addDays(due,1)), soonAt = localIso(new Date(due.getFullYear(),due.getMonth(),due.getDate()-1,9));
      if(left < 0 && lateAt >= cutoff) list.push({id:`due-late-${t.id}-${String(t.due_at).slice(0,10)}`, at:lateAt, system:true, phrase:'任务已逾期', days:-left, title:t.title, pid:t.project_id, open:['task',t.id], symbol:'alert', tone:'bad', need:true});
      else if(left >= 0 && left <= 1 && soonAt <= localIso(now)) list.push({id:`due-soon-${t.id}-${String(t.due_at).slice(0,10)}`, at:soonAt, system:true, phrase:left ? '任务明天截止' : '任务今天截止', title:t.title, pid:t.project_id, open:['task',t.id], symbol:'clock', need:true});
    }
  }
  for(const r of state.dispatch_requests || []){
    if(r.status==='pending' && r.approver_id===uid) list.push({id:`r-ask-${r.id}`, at:r.created_at, actor:r.requester_id, phrase:'申请跨组派发，等你审批', title:r.title, pid:r.project_id, open:['dispatch',r.id], symbol:'users', need:true});
    if(r.requester_id===uid && r.decided_at && ['approved','rejected'].includes(r.status)) list.push({id:`r-${r.status}-${r.id}`, at:r.decided_at, actor:r.approver_id, phrase:r.status==='approved' ? '同意了你的跨组派发' : '退回了你的跨组派发', note:r.status==='rejected' ? r.note : '', title:r.title, pid:r.project_id, open:['dispatch',r.id], symbol:'users', tone:r.status==='approved' ? 'good' : 'bad', need:Boolean(r.needs_ack)});
  }
  // 7 计划（第五十五版）：步骤交给我、清单送我审批或被退回、上一步做完轮到我、有人提了卡点、我的步骤快到期或已逾期。
  if(typeof planOf==='function' && Array.isArray(state.plan_cards)){
    const told = new Set(), once = n => {if(told.has(n.id)) return;told.add(n.id);list.push(n);};
    const base = (c,e) => ({at:e.created_at, actor:e.actor_id, title:planTitle(c), pid:c.project_id, open:['plan',c.id], symbol:'gantt'});
    for(const e of state.plan_feed || []){
      const c = planOf(e.card_id);
      if(!c || !project(c.project_id) || project(c.project_id).status==='closed') continue;
      // 上一步做完（自己点的、图纸盖章自动完成的都算）：下一步是我的、还没开始，就告诉我可以动手了。
      if(['done','approve'].includes(e.action)){
        const top = c.parent_id != null ? planOf(c.parent_id) : c;
        if(top && planClosed(top)){
          const tops = planTop(c.project_id), next = tops.slice(tops.indexOf(top)+1).find(x=>!planClosed(x));
          const mine = next ? [next,...planKids(next.id)].find(x=>planLeaf(x) && x.owner_id===uid && x.status==='todo') : null;
          if(mine) once({...base(mine,e), id:`p-next-${mine.id}-${top.id}`, phrase:'上一步已完成，轮到你的步骤', system:true, need:true});
        }
      }
      if(e.actor_id===uid) continue;
      if(e.action==='submit' && c.checker_id===uid) once({...base(c,e), id:`p-check-${e.id}`, phrase:'送来请购清单，等你校对', need:c.status==='check'});
      else if(e.action==='check' && c.reviewer_id===uid) once({...base(c,e), id:`p-review-${e.id}`, phrase:'校对通过了清单，等你审核', need:c.status==='review'});
      else if(e.action==='return' && c.owner_id===uid) once({...base(c,e), id:`p-back-${e.id}`, phrase:'退回了你的清单', note:c.flow_note, tone:'bad', need:c.status==='active' && Boolean(c.flow_note)});
      else if(e.action==='approve' && c.owner_id===uid) once({...base(c,e), id:`p-ok-${e.id}`, phrase:'审核通过了你的清单', tone:'good', symbol:'check'});
      else if(['update','replan'].includes(e.action) && c.owner_id===uid && e.detail.includes('负责人')) once({...base(c,e), id:`p-own-${c.id}`, phrase:'把计划步骤交给了你', need:c.status==='todo'});
      else if(['update','replan'].includes(e.action) && c.owner_id===uid && e.detail.includes('计划')) once({...base(c,e), id:`p-date-${e.id}`, phrase:'改了你的步骤的计划日期', note:e.detail});
    }
    for(const b of []){ // 第五十七版：卡点功能去掉了
      const c = planOf(b.card_id);
      if(c && b.author_id!==uid && b.created_at >= cutoff && (c.owner_id===uid || c.can_lead)) once({id:`p-block-${b.id}`, at:b.created_at, actor:b.author_id, phrase:'提了一个卡点', note:b.body, title:planTitle(c), pid:c.project_id, open:['plan',c.id], symbol:'alert', tone:'bad', need:true});
    }
    for(const c of planScope()){
      if(c.owner_id!==uid || !planOpen(c) || !planLeaf(c) || !c.due_at || ['check','review'].includes(c.status)) continue;
      const due = dayOf(c.due_at), left = daysLeft(c.due_at), lateAt = localIso(addDays(due,1)), soonAt = localIso(new Date(due.getFullYear(),due.getMonth(),due.getDate()-1,9));
      const row = {title:planTitle(c), pid:c.project_id, open:['plan',c.id], system:true, need:true};
      if(left < 0 && lateAt >= cutoff) once({...row, id:`p-late-${c.id}-${c.due_at}`, at:lateAt, phrase:'计划步骤已逾期', days:-left, symbol:'alert', tone:'bad'});
      else if(left >= 0 && left <= 1 && soonAt <= localIso(new Date())) once({...row, id:`p-soon-${c.id}-${c.due_at}`, at:soonAt, phrase:left ? '计划步骤明天到期' : '计划步骤今天到期', symbol:'clock'});
    }
  }
  // 5 提醒：别人点了「提醒」。记录还在等我处理时算待处理。
  // 6 评论：有人在评论里 @ 了我，或者在我负责、我派发的任务上写了评论。
  for(const c of state.comment_notices || []){
    const t = state.tasks.find(x=>x.id===c.task_id);
    if(t) list.push({id:`c-${c.id}`, at:c.created_at, actor:c.author_id, phrase:c.mentioned ? '在评论里提到了你' : '评论了任务', note:c.excerpt, title:t.title, pid:t.project_id, open:['task',t.id], symbol:'comment', talk:true});
  }
  for(const n of state.nudges || []){
    if(n.to_id!==uid) continue;
    if(n.kind==='task'){
      const t = state.tasks.find(x=>x.id===n.ref_id);
      if(t) list.push({id:`n-${n.id}`, at:n.created_at, actor:n.from_id, phrase:t.received_at ? '提醒你处理任务' : '提醒你签收任务', title:t.title, pid:t.project_id, open:['task',t.id], symbol:'bell', nudge:true, need:t.status!=='done'});
    }else{
      const pack = n.kind==='set', e = pack ? packages().find(x=>x.id===n.ref_id) : state.drawings.find(x=>x.id===n.ref_id);
      if(e) list.push({id:`n-${n.id}`, at:n.created_at, actor:n.from_id, phrase:e.status==='returned' ? '提醒你修改图纸' : `提醒你${FLOW_LABEL[e.status]}`, title:pack ? e.name : `${e.code} ${e.title}`, pid:e.project_id, open:[pack ? 'package' : 'drawing',e.id], symbol:'bell', nudge:true, need:todo.has(`${n.kind}:${e.id}`)});
    }
  }
  const store = notifStore(), read = new Set(store.read);
  for(const n of list) n.unread = n.at > store.seenAt.slice(0,19) && !read.has(n.id) || false;
  return list.sort((a,b)=>String(b.at).localeCompare(String(a.at))).slice(0,60);
}
function notifUnread(){return notifItems().filter(n=>n.unread).length;}
function notifBell(){
  const count = notifUnread();
  return `<button type="button" class="button icon lk-bell" data-action="view-notif" aria-label="通知" title="通知" aria-haspopup="dialog" aria-expanded="${notif.open}">${icon('bell')}${count ? `<b class="lk-badge" aria-label="未读 ${count}">${count > 9 ? '9+' : count}</b>` : ''}</button>`;
}
function notifRow(n,i){
  const m = n.system ? null : member(n.actor);
  const face = n.system ? `<span class="nt-sys ${n.tone || ''}">${icon(n.symbol)}</span>` : `${m ? avatar(m) : '<span class="avatar" aria-hidden="true">?</span>'}<i class="nt-kind ${n.tone || ''}">${icon(n.symbol)}</i>`;
  const line = n.system ? `<b>${n.phrase}</b>${n.days ? `<span class="wait stall">逾期 ${n.days} 天</span>` : ''}` : `<b>${esc(memberName(n.actor))}</b><span>${n.phrase}</span>`;
  return `<li class="nt-item${n.unread ? ' is-unread' : ''}"><button type="button" class="nt-main" data-action="view-notif-open" data-id="${i}"><span class="nt-face">${face}</span><span class="nt-text"><span class="nt-line">${line}</span><span class="nt-title">${esc(n.title)}</span>${n.note ? `<q class="nt-note">${esc(n.note)}</q>` : ''}<span class="nt-meta">${n.pid && project(n.pid) ? projectChip(n.pid) : ''}${ago(n.at)}${n.need ? '<span class="nt-need">待处理</span>' : ''}</span></span></button>${n.unread ? `<button type="button" class="nt-dot" data-action="view-notif-read" data-id="${i}" aria-label="标为已读" title="标为已读"><i></i></button>` : ''}</li>`;
}
function notifHtml(){
  const items = notif.items = notifItems();
  const counts = {all:items.length, unread:items.filter(n=>n.unread).length, need:items.filter(n=>n.need).length};
  if(notif.tab!=='all' && !counts[notif.tab]) notif.tab = 'all';
  const tabs = `<div class="nt-tabs" role="tablist" aria-label="筛选">${[['all','全部'],['unread','未读'],['need','待处理']].map(([id,label])=>`<button type="button" role="tab" data-action="view-notif-tab" data-id="${id}" aria-selected="${notif.tab===id}"${id!=='all' && !counts[id] ? ' disabled' : ''}><span>${label}</span><b>${counts[id]}</b></button>`).join('')}</div>`;
  const today = todayDate(), yesterday = dayKey(addDays(dayOf(today),-1));
  const groups = [['今天',[]],['昨天',[]],['更早',[]]];
  items.forEach((n,i)=>{
    if(notif.tab==='unread' && !n.unread || notif.tab==='need' && !n.need) return;
    const day = String(n.at).slice(0,10);
    groups[day >= today ? 0 : day===yesterday ? 1 : 2][1].push(notifRow(n,i));
  });
  const body = groups.some(([,rows])=>rows.length) ? groups.filter(([,rows])=>rows.length).map(([label,rows])=>`<section class="nt-group"><h3>${label}</h3><ul>${rows.join('')}</ul></section>`).join('') : quiet('bell','没有通知','派给你的任务、等你审签的图纸和快到期的任务会出现在这里。');
  return `<header class="nt-head"><h2 id="nt-title">通知</h2><button type="button" class="text-button" data-action="view-notif-all"${counts.unread ? '' : ' disabled'}>全部已读</button><button type="button" class="button icon compact" data-action="view-notif" aria-label="关闭" title="关闭">${icon('close')}</button></header>${tabs}<div class="nt-body">${body}</div><footer class="nt-foot"><span>保留近 30 天</span><span>已读状态只存在这台电脑上</span></footer>`;
}
function notifPanel(){return document.getElementById('nt-panel');}
function notifSync(){
  const panel = notifPanel();
  if(!state?.user){panel?.remove();notif.open = false;return;}
  persistViews();
  if(notif.uid!==state.user.id){notif.uid = state.user.id;notif.known = null;}
  if(!notif.known) notifFresh();
  if(!notif.open){panel?.remove();return;}
  const box = panel || Object.assign(document.createElement('div'),{id:'nt-panel',className:'nt'});
  box.setAttribute('role','dialog');
  box.setAttribute('aria-labelledby','nt-title');
  box.tabIndex = -1;
  const top = box.querySelector('.nt-body')?.scrollTop || 0;
  box.innerHTML = notifHtml();
  if(!panel) document.body.append(box);
  box.querySelector('.nt-body').scrollTop = top;
}
function notifBadge(){
  const bell = document.querySelector('.lk-bell');
  if(bell) bell.outerHTML = notifBell();
}
function notifToggle(open=!notif.open){
  notif.open = open;
  notifSync();
  notifBadge();
  if(open) notifPanel()?.focus({preventScroll:true});
  else document.querySelector('.lk-bell')?.focus({preventScroll:true});
}
function notifMark(ids,all=false){
  const store = notifStore();
  if(all) Object.assign(store,{seenAt:new Date().toISOString(),read:[]});
  else store.read.push(...ids);
  notifSave(store);
  notifSync();
  notifBadge();
}
function notifAction(action,id){
  if(action==='notif'){notifToggle();return true;}
  if(action==='notif-tab'){notif.tab = id;notifSync();notifPanel()?.querySelector(`[data-action="view-notif-tab"][data-id="${id}"]`)?.focus({preventScroll:true});return true;}
  if(action==='notif-all'){notifMark([],true);return true;}
  if(action==='notif-read'){const n = notif.items[Number(id)];if(n) notifMark([n.id]);return true;}
  if(action==='notif-open'){
    const n = notif.items[Number(id)];
    document.activeElement?.closest?.('.notice-card')?.remove();
    if(!n) return true;
    notif.open = false;
    notifMark([n.id]);
    const [kind,ref] = n.open;
    try{
      if(kind==='task'){if(n.talk && typeof threadUi!=='undefined') threadUi.jump = 'talk';showTask(existing(state.tasks,String(ref)));}
      else if(kind==='dispatch') showDispatch(String(ref));
      else if(kind==='package') showPackage(existing(packages(),String(ref)));
      else showDrawing(existing(state.drawings,String(ref)));
    }catch(error){showToast(error.message,true);}
    return true;
  }
  return false;
}
// 点面板外面或按 Esc 关掉。
document.addEventListener('pointerdown',event=>{
  if(notif.open && !event.target.closest?.('#nt-panel, .lk-bell')) notifToggle(false);
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape' && notif.open && !document.getElementById('dialog')?.open){event.stopPropagation();notifToggle(false);}
},true);

/* 右下角的提醒卡片：有新的待办时弹出，10 秒后自己收起（鼠标停在上面时不收），通知中心里一直留着。 */
function flagCard({tone='blue',symbol='task',title,text='',meta='',action=''}){
  const box = noticesBox(), card = document.createElement('div');
  card.className = 'notice-card nf';
  card.innerHTML = `<span class="notice-icon ${tone}">${icon(symbol)}</span><div class="grow"><strong>${title}</strong>${text ? `<p>${esc(text)}</p>` : ''}${meta ? `<small>${meta}</small>` : ''}<div class="nf-acts">${action}<button type="button" class="nf-link quiet" data-action="notice-close">知道了</button></div></div><button type="button" class="button icon compact nf-x" data-action="notice-close" aria-label="关闭提醒" title="关闭提醒">${icon('close')}</button><i class="nf-life" aria-hidden="true"></i>`;
  box.append(card);
  let timer = setTimeout(()=>card.remove(),10000);
  card.addEventListener('pointerenter',()=>{clearTimeout(timer);card.classList.add('is-held');});
  card.addEventListener('pointerleave',()=>{card.classList.remove('is-held');timer = setTimeout(()=>card.remove(),4000);});
  while(box.children.length > 3) box.firstElementChild.remove();
}
function flagNew(entries){
  // 通知面板开着的时候不再弹卡片，面板里已经有了。
  if(notif.open){notifSync();notifBadge();return;}
  notifBadge();
  const items = notifItems();
  for(const {kind,item} of entries.slice(0,3)){
    const personal = kind==='personal', isTask = kind==='task' || personal, pack = kind==='set';
    // 能在通知里找到同一条记录，就用通知里的说法（谁、做了什么）；找不到再用通用的说法。
    const match = items.find(n=>n.open && String(n.open[1])===String(item.id) && n.open[0]===({task:'task',dispatch:'dispatch',set:'package',drawing:'drawing'})[kind] && !n.system);
    let title, tone = 'blue', symbol = isTask ? 'task' : pack ? 'folder' : 'file';
    if(match){title = `<b>${esc(memberName(match.actor))}</b> <span>${match.phrase}</span>`;symbol = match.symbol;if(match.tone==='bad') tone = 'red';}
    else if(kind==='dispatch'){title = `<span>${item.needs_ack ? '跨组派发已退回' : item.approver_id===state.user.id ? '待审批的跨组派发' : '跨组派发抄送'}</span>`;symbol = 'users';if(item.needs_ack) tone = 'red';}
    else title = `<span>${personal ? '新个人任务' : isTask ? '新任务' : pack ? '新图纸包' : '新图纸'}</span>`;
    const late = isTask && isLate(item);
    const where = kind==='dispatch' ? esc(item.project_name) : personal ? '个人任务' : esc(projectName(item.project_id));
    const detail = isTask && item.due_at ? `<span class="${late ? 'late' : ''}">${late ? '已逾期 ' : '截止 '}${time(item.due_at)}</span>` : pack ? `<span>${item.count} 张图纸</span>` : '';
    flagCard({tone,symbol,title,text:pack ? item.name : item.title,meta:`<span>${where}</span>${detail}`,action:`<button type="button" class="nf-link" data-action="notice-open" data-kind="${kind}" data-id="${esc(item.id)}">查看</button>`});
  }
}
/* 不是「新的待办」、但和我有关的事也弹一张卡片：有人提醒我、我的图纸盖章了、我派发的任务完成了、我的跨组申请有了结果。
   第一次调用只记下现在有哪些通知，不弹；之后每次同步数据，出现了新的才弹。 */
function notifFresh(){
  const items = notifItems();
  const first = !notif.known;
  notif.known ||= new Set();
  const fresh = items.filter(n=>!notif.known.has(n.id));
  for(const n of items) notif.known.add(n.id);
  if(first) return;
  if(notif.open){notifSync();notifBadge();return;}
  notifBadge();
  const recent = Date.now()-15*60*1000;
  for(const n of fresh.filter(n=>!n.system && n.unread && (n.nudge || n.tone==='good' || n.id.startsWith('r-')) && new Date(n.at).getTime() >= recent).slice(0,2)){
    const index = notif.items.indexOf(n);
    notif.items = items;
    flagCard({tone:n.tone==='bad' ? 'red' : n.tone==='good' ? 'green' : 'blue',symbol:n.symbol,title:`<b>${esc(memberName(n.actor))}</b> <span>${n.phrase}</span>`,text:n.title,meta:n.pid && project(n.pid) ? `<span>${esc(projectName(n.pid))}</span>` : '',
      action:`<button type="button" class="nf-link" data-action="view-notif-open" data-id="${items.indexOf(n)}">查看</button>`});
  }
}

/* ---------- 标准图库 ----------
   两个页签：
   · 部门标准资料：包里自带的项目资料模板（desktop/assets/project-template.zip），十二个文件夹的规范、表格模板和图纸。
     数据就在主机上，谁都能看；PDF 在弹窗里直接看，其余的下载。
   · 通用图检索：办公室内网另一台电脑上的图纸服务（只有机械设计和管理员有这个页签）。连不上时说明原因。 */
const gl = {tab:'lib', token:0};
const lib = {files:null, error:'', q:'', dir:'', type:'', loading:false};
const LIB_TYPES = [['dwg','图纸 DWG',['dwg','dxf']],['pdf','PDF',['pdf']],['word','Word',['doc','docx']],['excel','Excel',['xls','xlsx']],['other','其他',[]]];
function libType(path){
  const leaf = path.slice(path.lastIndexOf('/')+1), ext = leaf.includes('.') ? leaf.slice(leaf.lastIndexOf('.')+1).toLowerCase() : '';
  return LIB_TYPES.find(([,,exts])=>exts.includes(ext))?.[0] || 'other';
}
function libSize(bytes){return bytes >= 1048576 ? `${(bytes/1048576).toFixed(1)} MB` : `${Math.max(1,Math.round(bytes/1024))} KB`;}
function libUrl(path){return `/api/library/file?path=${encodeURIComponent(path)}`;}
async function libLoad(){
  if(lib.files || lib.loading) return;
  lib.loading = true;
  try{lib.files = (await api('library')).files || [];lib.error = '';}
  catch(error){lib.files = [];lib.error = error.message;}
  lib.loading = false;
  if(navPage()==='general') render();
}
function libResults(){
  const q = lib.q.trim().toLowerCase();
  const inScope = f => (!lib.dir || f.path.startsWith(`${lib.dir}/`)) && (!q || f.path.toLowerCase().includes(q));
  const scoped = lib.files.filter(inScope), shown = scoped.filter(f=>!lib.type || libType(f.path)===lib.type);
  const count = id => scoped.filter(f=>!id || libType(f.path)===id).length;
  const chips = `<div class="chips lb-types" role="group" aria-label="按类型筛选">${[['','全部'],...LIB_TYPES.map(([id,label])=>[id,label])].filter(([id])=>!id || count(id)).map(([id,label])=>`<button type="button" data-action="view-lib-type" data-id="${id}" aria-pressed="${lib.type===id}"><span>${label}</span><b>${count(id)}</b></button>`).join('')}</div>`;
  const row = f => {
    const at = f.path.lastIndexOf('/'), leaf = f.path.slice(at+1), folder = at < 0 ? '' : f.path.slice(0,at), type = libType(f.path);
    const ext = leaf.includes('.') ? leaf.slice(leaf.lastIndexOf('.')+1).toUpperCase() : '';
    const inline = ['pdf','txt','png','jpg','jpeg'].includes(ext.toLowerCase());
    const name = inline ? `<a class="text-button lb-name" href="${esc(libUrl(f.path))}" target="_blank" rel="noopener" data-title="${esc(leaf)}" title="在弹窗里打开">${esc(leaf)}</a>` : `<a class="text-button lb-name" href="${esc(libUrl(f.path))}" download title="下载">${esc(leaf)}</a>`;
    const where = lib.dir && folder.startsWith(lib.dir) ? folder.slice(lib.dir.length).replace(/^\//,'') : folder;
    return `<tr><td class="wrap"><span class="lb-file"><span class="lb-ext ${type}">${esc(ext || '—')}</span>${name}</span></td><td class="wrap lb-where">${where ? esc(where.replaceAll('/',' / ')) : '<span class="muted">—</span>'}</td><td class="nowrap lb-num">${libSize(f.size)}</td><td class="nowrap">${esc(f.modified)}</td><td class="action-col"><span class="lb-acts">${inline ? `<a class="button compact" href="${esc(libUrl(f.path))}" target="_blank" rel="noopener" data-title="${esc(leaf)}">预览</a>` : ''}<a class="button icon compact" href="${esc(libUrl(f.path))}" download aria-label="下载" title="下载">${icon('download')}</a></span></td></tr>`;
  };
  const total = shown.reduce((sum,f)=>sum+f.size,0);
  const body = shown.length ? table(['名称','所在文件夹','大小','修改日期',['','action-col']],shown.map(row),'标准资料') : quiet('search','没有符合条件的资料','换一个关键词，或者清空筛选。',`<button type="button" class="button" data-action="view-lib-clear">清空筛选</button>`);
  return `<div class="lb-bar">${chips}<span class="lb-count" role="status">${shown.length} 个文件 · ${libSize(total)}</span></div>${body}`;
}
function libView(){
  if(!lib.files){
    queueMicrotask(libLoad);
    return `<div class="gl-wait" role="status"><span class="spinner" aria-hidden="true"></span><span>正在读取标准资料</span></div>`;
  }
  if(!lib.files.length) return quiet('book',lib.error ? '读取标准资料失败' : '这台主机上没有标准资料包',lib.error ? esc(lib.error) : '主机上缺少标准资料文件（desktop/assets/project-template.zip）。放回原处后刷新页面。');
  const dirs = new Map();
  for(const f of lib.files){const top = f.path.includes('/') ? f.path.slice(0,f.path.indexOf('/')) : '';if(top) dirs.set(top,(dirs.get(top) || 0)+1);}
  if(lib.dir && !dirs.has(lib.dir)) lib.dir = '';
  const dirButton = (id,label,count) => `<li><button type="button" class="lb-dir" data-action="view-lib-dir" data-id="${esc(id)}" aria-pressed="${lib.dir===id}">${icon(id ? 'folder' : 'layers')}<span>${esc(label)}</span><b>${count}</b></button></li>`;
  return `<div class="lb"><nav class="lb-dirs" aria-label="文件夹"><ul>${dirButton('','全部资料',lib.files.length)}${[...dirs].map(([name,count])=>dirButton(name,name,count)).join('')}</ul></nav>
    <div class="lb-main"><label class="search lb-search">${icon('search')}<input type="search" data-lib-q value="${esc(lib.q)}" aria-label="搜索文件名或文件夹" placeholder="搜索文件名或文件夹" autocomplete="off"></label><div id="lib-body">${libResults()}</div></div></div>`;
}
function libRefresh(){
  const box = document.getElementById('lib-body');
  if(box) box.innerHTML = libResults();
  for(const b of document.querySelectorAll('.lb-dir')) b.setAttribute('aria-pressed',String(b.dataset.id===lib.dir));
}
document.addEventListener('input',event=>{
  if(!event.target.matches?.('[data-lib-q]')) return;
  lib.q = event.target.value;
  libRefresh();
});
function generalSrc(){return `/tools/drawings/${GENERAL_DRAWINGS}/`;}
function generalView(){
  const tabs = [['lib','部门标准资料'],...(canSearchGeneral() ? [['search','通用图检索']] : [])];
  if(!tabs.some(([id])=>id===gl.tab)) gl.tab = 'lib';
  const tabsHtml = tabs.length > 1 ? `<div class="pp-tabs gl-tabs" role="tablist" aria-label="标准图库">${tabs.map(([id,label])=>`<button type="button" role="tab" data-action="view-gl-tab" data-id="${id}" aria-selected="${gl.tab===id}"><span>${label}</span></button>`).join('')}</div>` : '';
  if(gl.tab==='lib') return `${pageHead('标准图库')}${tabsHtml}<p class="gl-lead">部门标准、表格和模板。PDF 可以预览，其余下载后打开。</p>${libView()}`;
  queueMicrotask(generalProbe);
  return `${pageHead('标准图库','',btn('重新加载','general-reload',{icon:'refresh'}))}${tabsHtml}
  <section class="panel general-panel" aria-label="通用图检索" data-state="checking">
    <div class="gl-wait" role="status"><span class="spinner" aria-hidden="true"></span><span>正在连接通用图检索</span></div>
    <iframe id="generalFrame" title="通用图检索" referrerpolicy="no-referrer" hidden></iframe>
    <div class="gl-down" hidden>${quiet('alert','连不上通用图检索','通用图检索在办公室内网，这台电脑现在连不上。部门标准资料在另一个页签，照常可用。')}
      <ol class="gl-steps"><li>在办公室网络里打开工程协同台，再点「重新加载」。</li><li>图纸服务换了电脑或地址时，请管理员在主机上设置 <code>GENERAL_DRAWINGS_URL</code>，然后重启后台。</li></ol>
      <p class="gl-why"><code data-gl-why></code></p>
      <button type="button" class="button primary" data-action="general-reload">${icon('refresh')}重新加载</button></div>
  </section>`;
}
async function generalProbe(){
  const panel = document.querySelector('.general-panel');
  if(!panel) return;
  const token = ++gl.token, frame = panel.querySelector('#generalFrame');
  const show = (name,why='') => {
    if(token!==gl.token || !panel.isConnected) return;
    panel.dataset.state = name;
    panel.querySelector('.gl-wait').hidden = name!=='checking';
    panel.querySelector('.gl-down').hidden = name!=='down';
    frame.hidden = name!=='ready';
    if(why) panel.querySelector('[data-gl-why]').textContent = why;
    if(name==='ready' && frame.getAttribute('src')!==generalSrc()) frame.src = generalSrc();
  };
  show('checking');
  // 后台转发要等上游 25 秒才放弃；这里 6 秒没回应就先说连不上，回应来了再换成正常的页面。
  const slow = setTimeout(()=>show('down','图纸服务 10.1.15.111:8787 在 6 秒内没有回应'),6000);
  try{
    const response = await fetch(generalSrc(),{credentials:'same-origin',cache:'no-store'});
    clearTimeout(slow);
    if(response.ok) return show('ready');
    show('down',`图纸服务 10.1.15.111:8787 没有回应（HTTP ${response.status}）`);
  }catch(error){clearTimeout(slow);show('down',error.message);}
}

/* ---------- 这几块的操作（由 project.js 的 pageAction 先交到这里） ---------- */
function dashAction(button,action,id){
  if(action.startsWith('notif')) return notifAction(action,id);
  if(typeof coverAction==='function' && coverAction(button,action,id)) return true;
  if(typeof hoverAction==='function' && hoverAction(button,action,id)) return true;
  if(typeof threadAction==='function' && threadAction(button,action,id)) return true;
  if(typeof customAction==='function' && customAction(button,action,id)) return true;
  if(typeof funAction==='function' && funAction(button,action,id)) return true;
  switch(action){
    case 'dash-status': viewState.ptab = 'tasks';viewState.ptasks = 'list';Object.assign(filters.ptasks,{q:'',status:id,who:''});render();return true;
    case 'dash-stage': viewState.ptab = 'drawings';viewState.pdrawings = id==='stamped' ? 'list' : 'board';Object.assign(filters.pdrawings,{q:'',status:id==='stamped' ? 'stamped' : ''});render();return true;
    case 'dash-table': {
      const card = button.closest('.dc'), on = button.getAttribute('aria-pressed')!=='true';
      button.setAttribute('aria-pressed',String(on));
      card.querySelector('.dc-table').hidden = !on;
      card.querySelector('.ch').hidden = on;
      if(!on) drawCharts();
      return true;
    }
    case 'gl-tab': gl.tab = id;render();document.querySelector(`.gl-tabs [data-id="${id}"]`)?.focus({preventScroll:true});return true;
    case 'lib-dir': lib.dir = id;libRefresh();return true;
    case 'lib-type': lib.type = id;libRefresh();return true;
    case 'lib-find': {
      const leaf = id.slice(id.lastIndexOf('/')+1);
      if(typeof closeFind==='function') closeFind(true);
      Object.assign(lib,{q:leaf,type:'',dir:''});gl.tab = 'lib';
      go('general');
      return true;
    }
    case 'lib-clear': Object.assign(lib,{q:'',type:'',dir:''});render();return true;
    case 'home-pfilter': board.pfilter = id;render();return true;
    case 'noop': return true;
    case 'sort': tt.dir = tt.sort===id ? -tt.dir : 1;tt.sort = id;render();return true;
    case 'row-toggle': {const key = Number(id);if(tt.closed.has(key)) tt.closed.delete(key);else tt.closed.add(key);render();return true;}
    case 'cell-edit': cellEdit(button,id,button.dataset.field);return true;
    case 'status-menu': statusMenu(button,id);return true;
    case 'nudge': nudgeSend(button,button.dataset.kind,id);return true;
    case 'dispatch-ok': dispatchApprove(id,button);return true;
    case 'sub-add': subAdd(id);return true;
    case 'sub-mode': subSetMode(id,button.dataset.mode || '');return true;
    case 'sub-del-yes': taskDelete(id,button);return true;
    case 'doc-link': docLink(button,button.dataset.kind,id,button.dataset.task);return true;
    case 'person': showPerson(id,button.dataset.project ?? (typeof projectCtx==='function' && projectCtx() && !button.closest('dialog') ? projectCtx() : ''));return true;
    case 'person-scope': personView.pid = id;{const m = dialog.dataset.view?.startsWith('person:') ? dialog.dataset.view.slice(7) : '';if(m) showPerson(m);}return true;
    case 'person-tasks': {
      const m = member(Number(id));
      closeDialog();
      Object.assign(filters.tasks,{q:'',status:'',project:'',scope:'all',who:m ? String(m.id) : ''});
      viewState.tasks = 'list';
      go('tasks');
      return true;
    }
    case 'home-all': board.allOpen = !board.allOpen;render();document.querySelector('[data-action="view-home-all"]')?.focus({preventScroll:true});return true;
  }
  return false;
}

/* ---------- 多层弹窗：从一个弹窗里打开另一个，关掉后回到上一个 ----------
   页面上只有一个 <dialog>，新内容会换掉旧内容。这里记一个栈：
   · 每个「记录」弹窗（任务、项目、图纸、图纸包、成员、跨组申请）打开后用 markDialog 标上自己是谁；
   · 在一个记录弹窗里又打开别的（另一条记录、一个表单、一个结果提示），就把原来那条压进栈；
   · 用户点关闭、点取消、按 Esc 或点弹窗外面，回到栈顶那一条；栈空了才真的关掉。
   · 代码自己调用 closeDialog()（保存成功之后等）还是整个关掉，和以前一样。 */
const dstack = {list:[], pending:null, returning:''};
function dialogDepth(){return dstack.list.length;}
function dialogStackClear(){dstack.list = [];dstack.pending = null;dstack.returning = '';delete dialog.dataset.view;}
function dialogLeaving(){
  if(!dialog.open || !dialog.dataset.view) return null;
  return {view:dialog.dataset.view, title:dialog.querySelector('#dialog-title')?.textContent.trim() || ''};
}
function dialogEntered(prev,isForm){
  delete dialog.dataset.view;
  dstack.pending = prev;
  if(isForm) return dialogSettle('');
  // 不是表单：等一下看调用方会不会用 markDialog 说明这是哪条记录；没说就是加载中、结果提示这一类。
  queueMicrotask(()=>{if(dstack.pending) dialogSettle('');else dialogCrumb();});
}
function markDialog(kind,id){
  dialog.dataset.view = `${kind}:${id}`;
  dialogSettle(dialog.dataset.view);
  if(kind==='drawing' || kind==='package') docLinkBar(kind,id);
  if(kind==='task') taskDialogEdit(id);
}
function dialogSettle(view){
  const prev = dstack.pending;
  dstack.pending = null;
  if(view && dstack.list.at(-1)?.view===view) dstack.list.pop();          // 回到了栈顶那一条（返回，或者同一条记录刷新）
  else if(prev && prev.view!==view && !dstack.returning) dstack.list.push(prev);
  if(view && view===dstack.returning) dstack.returning = '';
  dialogCrumb();
}
// 有上一层时，在标题前面放一个「返回 ×××」，让人知道关掉之后会回到哪里。
function dialogCrumb(){
  const head = dialog.querySelector('.dialog-head');
  head?.querySelector('.dialog-crumb')?.remove();
  const back = dstack.list.at(-1);
  if(!head || !back || head.querySelector('.dialog-back')) return;
  head.insertAdjacentHTML('afterbegin',`<button type="button" class="dialog-crumb" data-action="close" title="返回上一级" aria-label="返回上一级">${icon('back')}<span>${esc(back.title)}</span></button>`);
}
function dialogReopen(view){
  const at = view.indexOf(':'), kind = view.slice(0,at), id = view.slice(at+1);
  if(kind==='task') return showTask(existing(state.tasks,id));
  if(kind==='project') return showProject(existing(state.projects,id));
  if(kind==='drawing') return showDrawing(existing(state.drawings,id));
  if(kind==='package') return showPackage(existing(packages(),id));
  if(kind==='dispatch') return showDispatch(id);
  if(kind==='person') return showPerson(id);
  if(kind==='plan') return planCardOpen(id);
  if(kind==='cover') return coverPicker(id);
  if(kind==='sidenav') return sideCustomize();
  if(kind==='settings') return showSettings();
  if(kind==='homeset') return homeSettings();
  if(kind==='member'){const m = existing(state.members,id);return asyncDetail(m.name,()=>api(`members/${encodeURIComponent(m.id)}`),renderMember,'member',m.id);}
  throw new Error('这条记录已不可见，请刷新后重试。');
}
function dismissDialog(){
  const back = dstack.list.at(-1);
  if(!back) return closeDialog();
  dstack.returning = back.view;
  delete dialog.dataset.view;
  try{dialogReopen(back.view);}
  catch(error){closeDialog();showToast(error.message,true);}
}
document.addEventListener('DOMContentLoaded',()=>{
  // 放在 app.js 自己的 cancel 处理之后：它拦下了（表单正在提交等），这里就不动。
  dialog.addEventListener('cancel',event=>{
    if(event.defaultPrevented) return;
    // 按 Esc 和点关闭按钮走同一条路：有上一层就回上一层，没有就带着关闭的动作关掉。
    event.preventDefault();
    dismissDialog();
  });
  dialog.addEventListener('close',()=>dialogStackClear());
});

/* ---------- 成员页：一个人手上有什么 ----------
   从分工表、人员负荷、任务和图纸详情里的人名都能点进来。里面的每一条任务、图纸、项目又可以点开，
   关掉后回到这一页（见上面的多层弹窗）。
   数量用项目汇总（p.stats.load），所以普通成员看到的数量也是准的；下面的任务和图纸只列看得到的那些。 */
const personView = {pid:''};
function personData(id){
  const projects = state.projects.map(p=>({p,row:(p.stats?.load || []).find(r=>r.id===id)})).filter(e=>e.row).sort((a,b)=>b.row.late-a.row.late || b.row.open-a.row.open || a.p.name.localeCompare(b.p.name,'zh-CN'));
  const sum = key => projects.reduce((n,e)=>n+(e.row[key] || 0),0);
  const tasks = state.tasks.filter(t=>t.assignee_id===id);
  const held = flowUnits().filter(e=>inFlight(e) && holdersOf(e).includes(id)).sort(byWait);
  return {projects,tasks,held,open:sum('open'),late:sum('late'),done:sum('done')};
}
function personHtml(id){
  const m = member(id), d = personData(id);
  const scoped = d.projects.some(e=>String(e.p.id)===personView.pid) ? personView.pid : '';
  const openTasks = d.tasks.filter(t=>t.status!=='done' && (!scoped || String(t.project_id)===scoped)).sort((x,y)=>Number(isLate(y))-Number(isLate(x)) || byDue(x,y));
  const doneTasks = d.tasks.filter(t=>t.status==='done' && (!scoped || String(t.project_id)===scoped));
  const stat = (label,value,tone='') => `<div class="pg-stat ${tone}"><dt>${label}</dt><dd>${value}</dd></div>`;
  const chips = d.projects.filter(e=>e.row.open).length > 1 ? `<div class="chips pg-scope" role="group" aria-label="按项目筛选">${[['','全部项目',d.open],...d.projects.filter(e=>e.row.open || String(e.p.id)===scoped).map(e=>[String(e.p.id),e.p.name,e.row.open])].map(([pid,label,n])=>`<button type="button" data-action="view-person-scope" data-id="${esc(pid)}" aria-pressed="${scoped===pid}"><span>${esc(label)}</span><b>${n}</b></button>`).join('')}</div>` : '';
  const hidden = Math.max(0,(scoped ? d.projects.find(e=>String(e.p.id)===scoped).row.open : d.open)-openTasks.length);
  const taskList = openTasks.length ? `<ul class="pk-list">${openTasks.slice(0,12).map(taskRowHtml).join('')}</ul>${openTasks.length > 12 ? `<p class="pg-note">另有 ${openTasks.length-12} 条未列出。</p>` : ''}` : quiet('check',hidden ? '没有你看得到的未完成任务' : '没有未完成的任务');
  const note = hidden ? `<p class="pg-note">另有 ${hidden} 条任务你没有查看权限，只计入数量。</p>` : '';
  const projectRow = ({p,row}) => {
    const total = row.open+row.done;
    return `<li><button type="button" class="pg-proj" data-action="project" data-id="${p.id}" data-hc-project="${p.id}">${projectTile(p,'sm')}<span class="pl-name"><strong>${esc(p.name)}</strong><span class="mono">${esc(p.code)}</span></span><span class="pg-meter"><span class="pl-num"><b>${row.done}</b>/${total}${row.late ? `<span class="wait stall">逾期 ${row.late}</span>` : ''}</span>${taskBarHtml(row.done,total)}</span></button></li>`;
  };
  const unit = e => `<li><button type="button" class="pk-unit" data-action="${e.pack ? 'package' : 'drawing'}" data-id="${e.id}"><i class="ty ${e.pack ? 'pack' : 'sheet'}" aria-hidden="true"></i><span class="ht-text"><span class="ht-title">${esc(e.title)}</span><span class="ht-sub">${FLOW_LABEL[e.status]} · ${esc(projectName(e.project_id))}</span></span>${waitChip(e)}</button></li>`;
  const block = (title,count,body) => `<section class="pk-block"><h3><span>${title}</span>${count ? `<b>${count}</b>` : ''}</h3>${body}</section>`;
  return `<dl class="pg-stats">${stat('未完成任务',d.open)}${stat('其中逾期',d.late,d.late ? 'late' : '')}${stat('已完成任务',d.done)}${stat('在手图纸',d.held.length)}</dl>
    <div class="pk pg-body">${block('未完成任务',openTasks.length,`${chips}${taskList}${note}${doneTasks.length ? `<details class="pg-done"><summary>已完成 ${doneTasks.length} 条</summary><ul class="pk-list">${doneTasks.slice(0,20).map(taskRowHtml).join('')}</ul></details>` : ''}`)}
    <div class="pk-col">${block('参与的项目',d.projects.length,d.projects.length ? `<ul class="pk-list">${d.projects.map(projectRow).join('')}</ul>` : `<p class="pk-none">没有派给这个人的任务</p>`)}${block('在手图纸',d.held.length,d.held.length ? `<ul class="pk-list">${d.held.slice(0,6).map(unit).join('')}</ul>` : `<p class="pk-none">没有等这个人处理的图纸</p>`)}</div></div>`;
}
function showPerson(id,pid){
  const m = member(Number(id));
  if(!m) return showToast('这位成员已不可见。',true);
  if(pid !== undefined) personView.pid = pid ? String(pid) : '';
  const footer = `${canViewDirectory() && state.org?.nodes.some(n=>n.id===m.id) ? btn('成员档案','member',{id:m.id,icon:'user'}) : ''}<button type="button" class="button" data-action="view-person-tasks" data-id="${m.id}">${icon('task')}在任务页查看</button>${btn('关闭','close')}`;
  openDialog(m.name,personHtml(m.id),{wide:true,footer});
  dialog.classList.add('peek','person-dialog');
  const title = dialog.querySelector('#dialog-title');
  title.insertAdjacentHTML('beforebegin',`<span class="pg-face">${avatar(m)}</span>`);
  title.insertAdjacentHTML('afterend',`<span class="pg-role">${esc(roles[m.role]?.[0] || '')}${m.team ? ` · ${esc(m.team)}` : ''}</span>`);
  markDialog('person',m.id);
}

/* ---------- 提醒 ---------- */
async function nudgeSend(button,kind,id){
  button.disabled = true;
  try{
    const out = await api(`${kind}/${encodeURIComponent(id)}/nudge`,{method:'POST',body:button.hasAttribute('data-ack-reminder') ? {acknowledgment:true} : {}});
    state = await api('state');
    todoBaseline = todoMap(state);
    const shown = dialog.open && dialog.dataset.view;
    render();
    if(shown?.startsWith('task:')){const t = fromId(state.tasks,shown.slice(5));if(t) showTask(t);}
    showToast(out.renewed ? `已请 ${out.to.map(memberName).join('、')} 重新签收` : `已提醒 ${out.to.map(memberName).join('、')}`);
  }catch(error){
    if(button.isConnected) button.disabled = false;
    showToast(error.message,true);
  }
}

/* ---------- 页签可以拖动换位置 ----------
   任务、图纸的视图页签（清单、表格、看板……）和项目页的页签都可以拖。顺序按页面存在这台电脑的浏览器里。
   键盘：焦点在页签上时按 Alt + 左右方向键。 */
function tabSaved(key){try{const list = JSON.parse(localStorage.getItem(`desk.tabs.${key}`));return Array.isArray(list) ? list : [];}catch{return [];}}
function tabOrder(key,items){
  const saved = tabSaved(key);
  if(!saved.length) return items;
  const rank = id => {const i = saved.indexOf(id);return i < 0 ? saved.length+items.findIndex(item=>item[0]===id) : i;};
  return [...items].sort((a,b)=>rank(a[0])-rank(b[0]));
}
function tabMove(bar,id,target,after){
  const ids = [...bar.querySelectorAll('[role=tab]')].map(b=>b.dataset.id).filter(x=>x!==id);
  const at = target ? ids.indexOf(target)+(after ? 1 : 0) : ids.length;
  ids.splice(Math.max(0,at),0,id);
  try{localStorage.setItem(`desk.tabs.${bar.dataset.tabs}`,JSON.stringify(ids));}catch{/* 存不了就只在这一次有效 */}
  render();
  document.querySelector(`[data-tabs="${bar.dataset.tabs}"] [role=tab][data-id="${id}"]`)?.focus({preventScroll:true});
}
const tabDrag = {bar:null,id:''};
function tabDropAt(event){
  const bar = event.target.closest?.('[data-tabs]');
  if(!bar || bar!==tabDrag.bar) return null;
  const tabs = [...bar.querySelectorAll('[role=tab]')].filter(b=>b.dataset.id!==tabDrag.id);
  const hit = tabs.find(b=>{const r = b.getBoundingClientRect();return event.clientX < r.left+r.width/2;});
  return {bar,target:hit ? hit.dataset.id : tabs.at(-1)?.dataset.id,after:!hit,el:hit || tabs.at(-1)};
}
function tabMarks(clear=true){for(const b of document.querySelectorAll('.tab-before,.tab-after,.tab-dragging')) b.classList.remove('tab-before','tab-after',...(clear ? ['tab-dragging'] : []));}
document.addEventListener('keydown',event=>{
  if(!event.altKey || !['ArrowLeft','ArrowRight'].includes(event.key)) return;
  const tab = event.target.closest?.('[data-tabs] [role=tab]');
  if(!tab) return;
  event.preventDefault();
  const bar = tab.closest('[data-tabs]'), tabs = [...bar.querySelectorAll('[role=tab]')], i = tabs.indexOf(tab), to = i+(event.key==='ArrowLeft' ? -1 : 1);
  if(to < 0 || to >= tabs.length) return;
  tabMove(bar,tab.dataset.id,tabs[to].dataset.id,event.key==='ArrowRight');
});

/* ---------- 图纸和任务的关联 ----------
   图纸属于项目；可以（不是必须）挂在项目里的一个任务名下。挂上以后，这份图纸的审签和盖章进度记在那个任务里，
   最后一张盖章时任务自动完成。三种挂法：从任务里上传、从任务里「关联已有图纸」、在图纸详情里选任务。
   图纸包里的图纸跟着图纸包走。 */
function docTask(e){return e.task_id ? state.tasks.find(t=>t.id===e.task_id) || {id:e.task_id,title:e.task_title || '',hidden:true} : null;}
// 能往里挂图纸的任务：同一个项目里还没完成、我负责或我派发的；管理员是项目里全部没完成的任务。
function linkableTasks(pid){
  const uid = state.user.id;
  return state.tasks.filter(t=>t.project_id===pid && t.status!=='done' && (isAdmin() || [t.assignee_id,t.created_by].includes(uid))).sort((a,b)=>Number(taskMine(b))-Number(taskMine(a)) || a.title.localeCompare(b.title,'zh-CN'));
}
function taskRefChip(e){
  const t = docTask(e);
  if(!t) return '';
  return t.hidden ? `<span class="chip tref" title="关联任务：${esc(t.title)}">${icon('task')}<span>T-${t.id}</span></span>` : `<button type="button" class="chip tref" data-action="task" data-id="${t.id}" title="关联任务：${esc(t.title)}">${icon('task')}<span>T-${t.id}</span></button>`;
}
function docLinkBar(kind,id){
  const pack = kind==='package', e = pack ? packages().find(s=>s.id===Number(id)) : state.drawings.find(x=>x.id===Number(id));
  const body = dialog.querySelector('.dialog-body');
  if(!e || !body || body.querySelector('.tl-bar')) return;
  // 图纸包里的单张图纸：关联的是图纸包，这里只读显示。
  const parent = !pack && e.set_id ? packages().find(s=>s.id===e.set_id) : null, owner = parent || e;
  const t = docTask(owner), uid = state.user.id, tasks = parent ? [] : linkableTasks(e.project_id);
  // 第五十五版：也可以归到计划里的一个图纸步骤。任务和步骤只归一处，这一条写的是它现在归在哪。
  const card = owner.plan_card_id && typeof planOf==='function' ? planOf(owner.plan_card_id) : null;
  const steps = parent || typeof planLinkable!=='function' ? [] : planLinkable(e.project_id);
  const insider = isAdmin() || e.author_id===uid || Boolean(t && !t.hidden && [t.assignee_id,t.created_by].includes(uid)) || Boolean(card?.can_update);
  const open = project(e.project_id)?.status!=='closed';
  const value = card ? `<button type="button" class="tl-task" data-action="view-plan-card" data-id="${card.id}" title="打开计划步骤">${icon('gantt')}<span class="tl-title">${esc(planTitle(card))}</span>${planTag(card)}</button>` : t ? (t.hidden ? `<span class="tl-task is-plain" title="这个任务不是派给你的，所以只显示名称"><span class="mono">T-${t.id}</span><span class="tl-title">${esc(t.title || '任务')}</span></span>` : `<button type="button" class="tl-task" data-action="task" data-id="${t.id}" title="打开任务"><span class="mono">T-${t.id}</span><span class="tl-title">${esc(t.title)}</span>${taskTag(t)}</button>`)
    : `<span class="tl-none">${parent ? '所在的图纸包没有归到任务或计划步骤' : '未关联。归到计划步骤或任务后，图纸全部盖章，它就自动完成。'}</span>`;
  const stepItem = x => `<button type="button" class="menu-item" role="menuitem" data-action="view-doc-link" data-kind="${pack ? 'sets' : 'drawings'}" data-id="${e.id}" data-task="s:${x.id}"${x.id===e.plan_card_id ? ' disabled' : ''}>${icon('gantt')}<span>${esc(planTitle(x))}</span></button>`;
  const head = label => steps.length && tasks.length ? `<p class="tl-group">${label}</p>` : '';
  const item = x => `<button type="button" class="menu-item" role="menuitem" data-action="view-doc-link" data-kind="${pack ? 'sets' : 'drawings'}" data-id="${e.id}" data-task="${x.id}"${x.id===e.task_id ? ' disabled' : ''}><span class="mono tl-code">T-${x.id}</span><span>${esc(x.title)}</span></button>`;
  const off = (t || card) && insider ? `<button type="button" class="menu-item" role="menuitem" data-tone="danger" data-action="view-doc-link" data-kind="${pack ? 'sets' : 'drawings'}" data-id="${e.id}" data-task="">${icon('close')}<span>取消关联</span></button>` : '';
  const menu = !parent && open && (tasks.length || steps.length || off) ? `<details class="menu tl-menu"><summary class="button compact">${t || card ? '更改' : '选择'}</summary><div class="menu-list" role="menu">${steps.length ? head('计划步骤')+steps.map(stepItem).join('') : ''}${tasks.length ? head('我的任务')+tasks.map(item).join('') : ''}${tasks.length || steps.length ? '' : '<p class="tl-empty">这个项目里没有你能归过去的计划步骤或任务</p>'}${off}</div></details>` : '';
  body.insertAdjacentHTML('afterbegin',`<div class="tl-bar"><span class="tl-k">${icon('link')}<span>归到</span></span>${value}${parent ? '<span class="tl-note">跟随图纸包</span>' : ''}${menu}</div>`);
}
async function docLink(button,kind,id,task){
  button.disabled = true;
  try{
    await api(`${kind}/${encodeURIComponent(id)}/link`,{method:'POST',body:{task_id:task || null}});
    state = await api('state');
    todoBaseline = todoMap(state);
    const shown = dialog.open && dialog.dataset.view;
    render();
    if(shown) dialogReopen(shown);
    showToast(!task ? '已取消关联' : String(task).startsWith('s:') ? '已归到计划步骤，图纸全部盖章后它自动完成' : '已关联到任务，审签进度会记在任务里');
  }catch(error){
    if(button.isConnected) button.disabled = false;
    showToast(error.message,true);
  }
}
// 任务清单里「等我审签的图纸」的一行：点开就是这份图纸，右边的按钮写明要我做哪一步。
function signRow(e){
  const open = `data-action="${e.pack ? 'package' : 'drawing'}" data-id="${e.id}"`;
  const verb = e.status==='draft' ? '去提交' : e.status==='returned' ? '去修改' : `去${FLOW_LABEL[e.status]}`;
  return `<li class="ck-row sg-row"><button type="button" class="sg-open" ${open}><i class="ty ${e.pack ? 'pack' : 'sheet'}" aria-hidden="true"></i><span class="ht-text"><span class="ht-title">${esc(e.title)}</span><span class="ht-sub">${e.pack ? `${e.count} 张` : esc(e.code)} · ${esc(projectName(e.project_id))}</span></span></button>${taskRefChip(e)}${tag(drawingStatus,e.status)}${waitChip(e)}<button type="button" class="mini-act sg-go" ${open}>${verb}</button></li>`;
}

/* ---------- 第二十六版：表格里直接改、可以折叠和排序；条形都说明自己数的是什么 ---------- */
// 一个人的姓名：点开是这个人的成员页。不可见的人只写文字。
function personName(id,tagName='span'){
  const m = member(id);
  return m ? `<${tagName} class="pn" role="button" tabindex="0" data-action="view-person" data-id="${m.id}">${esc(m.name)}</${tagName}>` : `<${tagName}>${esc(memberName(id))}</${tagName}>`;
}
/* 条形：只在有东西可数的时候出现，鼠标停上去说明数的是什么；多段的每一段各有说明。 */
// 鼠标提示是拼出来的一句话，界面是英文时逐词取英文再拼。
const trw = text => window.I18N ? I18N.t(text) : text;
const SHEET_WORD = {draft:'设计中',returned:'已退回',checking:'待标准化',reviewing:'待审核',approving:'待批准',awaiting_stamp:'待盖章',stamped:'已盖章'};
function sheetBarHtml(counts){
  const parts = SHEET_ORDER.filter(key=>counts[key]);
  if(!parts.length) return '';
  const text = `${trw('图纸')}: ${parts.map(key=>`${trw(SHEET_WORD[key])} ${counts[key]}`).join(' · ')}`;
  return `<span class="dv-bar" role="img" aria-label="${esc(text)}" title="${esc(text)}">${parts.map(key=>`<i class="f-${key}" style="flex:${counts[key]}"></i>`).join('')}</span>`;
}
function taskBarHtml(done,total){
  if(!total) return '';
  const text = `${trw('任务')}: ${trw('已完成')} ${done} · ${trw('未完成')} ${total-done}`;
  return `<span class="dv-bar" role="img" aria-label="${esc(text)}" title="${esc(text)}">${done ? `<i class="f-stamped" style="flex:${done}"></i>` : ''}${total > done ? `<i class="f-rest" style="flex:${total-done}"></i>` : ''}</span>`;
}

/* 可以收起的段落：图纸库里的「图纸包」「单张图纸」、任务清单里的分组。收起的状态在这一次使用期间记着。 */
const tt = {sort:'', dir:1, closed:new Set(), folded:new Set()};
function foldClosed(key){return tt.folded.has(key);}
function foldHead(key,label,count){return `<p class="list-caption">${label} · ${count}</p>`;}
function foldSection(key,label,count,html){
  return `<details class="tsec" data-sec="${esc(key)}"${foldClosed(key) ? '' : ' open'}><summary class="list-caption">${icon('chevron')}<span>${label}</span><b>${count}</b></summary>${html}</details>`;
}
document.addEventListener('toggle',event=>{
  const box = event.target;
  if(!box.matches?.('details.tsec[data-sec]')) return;
  if(box.open) tt.folded.delete(box.dataset.sec);else tt.folded.add(box.dataset.sec);
},true);

/* 任务表格：
   · 有子任务的行前面有一个箭头，点一下收起或展开子任务；子任务缩进排在父任务下面。
   · 点列名排序，再点一次倒过来。
   · 名称和截止日期：派发人和管理员把鼠标移到格子上会出现一支笔，点了就在格子里改；回车或点别处保存，Esc 取消。
   · 状态：我能改的任务，状态是一个按钮，点开列出现在能做的几步。别人不能改的，鼠标停上去写明谁能改。 */
function taskMoves(t){
  const open = taskKids(t).filter(k=>k.status!=='done').length, done = t.status==='done', mine = t.assignee_id===state.user.id;
  return [
    mine && !t.received_at && !done ? ['receive','签收任务',''] : null,
    t.can_update && t.status==='pending' ? ['start','开始','progress'] : null,
    t.can_update && t.status==='progress' ? ['finish','完成','done',Boolean(open)] : null,
    t.can_update && t.status==='progress' ? ['back','改回待开始','pending'] : null,
    (t.can_reopen ?? (t.can_update && done)) ? ['reopen',mine || !('can_reopen' in t) ? '重新打开' : '退回重做','progress'] : null
  ].filter(Boolean);
}
function statusCell(t){
  if(!taskMoves(t).length) return `<span class="tt-fixed" title="${esc(`状态由负责人 ${memberName(t.assignee_id)} 或管理员更新`)}">${taskTag(t)}</span>`;
  return `<button type="button" class="tt-st" data-action="view-status-menu" data-id="${t.id}" aria-haspopup="menu" title="更改状态">${taskTag(t)}${icon('down')}</button>`;
}
const TASK_SORT = {
  title:(a,b)=>a.title.localeCompare(b.title,'zh-CN'),
  project:(a,b)=>projectName(a.project_id).localeCompare(projectName(b.project_id),'zh-CN'),
  assignee:(a,b)=>memberName(a.assignee_id).localeCompare(memberName(b.assignee_id),'zh-CN'),
  creator:(a,b)=>memberName(a.created_by).localeCompare(memberName(b.created_by),'zh-CN'),
  due:(a,b)=>String(a.due_at || '9999').localeCompare(String(b.due_at || '9999')),
  status:(a,b)=>['pending','progress','done'].indexOf(a.status)-['pending','progress','done'].indexOf(b.status)
};
function taskTableX(items,compact=false){
  const ids = new Set(items.map(t=>t.id)), kidsOf = new Map();
  for(const t of items) if(t.parent_id != null && ids.has(t.parent_id)){if(!kidsOf.has(t.parent_id)) kidsOf.set(t.parent_id,[]);kidsOf.get(t.parent_id).push(t);}
  const order = list => TASK_SORT[tt.sort] ? [...list].sort((a,b)=>tt.dir*TASK_SORT[tt.sort](a,b)) : list;
  const roots = order(items.filter(t=>t.parent_id == null || !ids.has(t.parent_id)));
  const pen = (t,field,label) => t.can_edit ? `<button type="button" class="cell-edit" data-action="view-cell-edit" data-field="${field}" data-id="${t.id}" aria-label="${label}" title="${label}">${icon('edit')}</button>` : '';
  const rows = [];
  const walk = (t,depth) => {
    const kids = kidsOf.get(t.id) || [], closed = tt.closed.has(t.id), done = kids.filter(k=>k.status==='done').length;
    const toggle = kids.length ? `<button type="button" class="tt-toggle" data-action="view-row-toggle" data-id="${t.id}" aria-expanded="${!closed}" aria-label="${closed ? '展开子任务' : '收起子任务'}" title="${closed ? '展开子任务' : '收起子任务'}">${icon('chevron')}</button>` : '<i class="tt-pad" aria-hidden="true"></i>';
    rows.push(`<tr class="row-link${depth ? ' is-sub' : ''}" data-action="task" data-id="${t.id}"><td class="wrap tt-title" style="--depth:${depth}"><span class="tt-line">${toggle}${taskKeyHtml(t)}${actionText(t.title,'task',t.id)}${kids.length ? `<span class="tt-kids" title="${esc(`${trw('子任务')}: ${trw('已完成')} ${done} / ${kids.length}`)}">${done}/${kids.length}</span>` : ''}${t.parent_id != null && !depth && !compact ? ` ${chip('子任务')}` : ''}${typeof typeChip==='function' ? typeChip(t) : ''}${pen(t,'title','改名称')}${t.can_delegate && t.status!=='done' ? `<button type="button" class="cell-edit cell-add" data-action="view-sub-add" data-id="${t.id}" aria-label="添加子任务" title="添加子任务">${icon('plus')}</button>` : ''}</span></td>${compact ? '' : `<td class="wrap">${projectChip(t.project_id)}</td>`}<td>${who(t.assignee_id)}</td>${compact ? '' : `<td>${who(t.created_by)}</td>`}<td class="nowrap"><span class="tt-line">${isLate(t) ? dueLabel(t) : time(t.due_at)}${pen(t,'due','改截止日期')}</span></td><td>${statusCell(t)}</td></tr>`);
    if(!closed) for(const kid of order(kids)) walk(kid,depth+1);
  };
  for(const t of roots) walk(t,0);
  const cols = compact ? [['任务','title'],['负责人','assignee'],['截止日期','due'],['状态','status']] : [['任务','title'],['项目','project'],['负责人','assignee'],['派发人','creator'],['截止日期','due'],['状态','status']];
  const head = cols.map(([label,key])=>`<th scope="col" class="th-sort" aria-sort="${tt.sort===key ? (tt.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" data-action="view-sort" data-id="${key}" title="按这一列排序">${headIcon(label)}<span>${label}</span><i class="th-arrow" aria-hidden="true"></i></button></th>`).join('');
  // 列宽固定、名称一列吃掉剩下的宽度：窗口窄的时候名称被截断，截止日期和状态始终看得到。
  const widths = compact ? ['',160,150,190] : ['',160,128,136,150,190];
  const colgroup = `<colgroup>${widths.map(w=>w ? `<col style="width:${w}px">` : '<col>').join('')}</colgroup>`;
  return `<div class="table-scroll" tabindex="0" role="region" aria-label="任务列表"><table class="table tt${compact ? ' is-compact' : ''}" aria-label="任务列表">${colgroup}<thead><tr>${head}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}
// 状态菜单浮在页面最上层，不会被表格的滚动区域裁掉。点别处、按 Esc、滚动时收起。
function closeFloat(){document.getElementById('tt-float')?.remove();}
function statusMenu(button,id){
  const t = fromId(state.tasks,String(id));
  const existing = document.getElementById('tt-float');
  closeFloat();
  if(!t || existing?.dataset.for===String(id)) return;
  const menu = document.createElement('div');
  menu.id = 'tt-float';menu.className = 'menu-list tt-float';menu.dataset.for = String(id);menu.setAttribute('role','menu');
  menu.innerHTML = taskMoves(t).map(([key,label,to,off])=>`<button type="button" class="menu-item" role="menuitem" data-action="view-task-step" data-id="${t.id}" data-step="${key}"${off ? ' disabled title="还有子任务没完成"' : ''}><span>${label}</span>${to ? `<span class="st-to">${icon('arrow')}${tag(taskStatus,to)}</span>` : ''}</button>`).join('');
  (button.closest('dialog') || document.body).append(menu);
  const r = button.getBoundingClientRect(), w = menu.offsetWidth, h = menu.offsetHeight;
  menu.style.left = `${Math.max(8,Math.min(innerWidth-w-8,r.left))}px`;
  menu.style.top = `${r.bottom+h+8 > innerHeight ? Math.max(8,r.top-h-4) : r.bottom+4}px`;
  menu.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
}
document.addEventListener('pointerdown',event=>{if(!event.target.closest?.('#tt-float, .tt-st')) closeFloat();},true);
document.addEventListener('keydown',event=>{if(event.key==='Escape' && document.getElementById('tt-float')){event.stopPropagation();event.preventDefault();closeFloat();}},true);
document.addEventListener('scroll',closeFloat,true);
document.addEventListener('click',event=>{if(event.target.closest?.('#tt-float .menu-item')) queueMicrotask(closeFloat);},true);

/* 在原地改：名称、截止日期、说明。保存后左下角提示，可以撤销。 */
function refreshViews(){
  const shown = dialog.open && dialog.dataset.view, top = dialog.querySelector('.dialog-body')?.scrollTop || 0;
  render();
  if(!shown) return;
  dialogReopen(shown);
  // 在弹窗里改完一格，弹窗重画以后滚动位置留在原处。
  const body = dialog.querySelector('.dialog-body');
  if(body) body.scrollTop = top;
}
async function taskEdit(t,field,value,old,undo=false){
  const key = {due:'due_at',title:'title',description:'description',assignee:'assignee_id'}[field], what = {due:'截止日期',title:'任务名称',description:'任务说明',assignee:'负责人'}[field];
  try{
    await api(`tasks/${encodeURIComponent(t.id)}`,{method:'PATCH',body:{[key]:value}});
    state = await api('state');
    todoBaseline = todoMap(state);
    refreshViews();
    if(undo) showToast(`已恢复原来的${what}`);
    else toastAction(`${what}已修改`,'撤销',()=>taskEdit(t,field,old,value,true));
  }catch(error){
    refreshViews();
    showToast(error.message,true);
  }
}
function cellEdit(button,id,field){
  const t = fromId(state.tasks,String(id)), host = button.closest('.tt-line, .ie-host');
  if(!t || !host) return;
  if(field==='assignee'){
    // 负责人：在可以直接派发的人里选一个；选了就保存，可以撤销。
    const people = directPeople();
    if(!people.some(m=>m.id===t.assignee_id) && member(t.assignee_id)) people.unshift(member(t.assignee_id));
    host.classList.add('is-editing');
    host.innerHTML = `<span class="ie-wrap"><select class="ie" aria-label="负责人">${people.map(m=>`<option value="${m.id}"${m.id===t.assignee_id ? ' selected' : ''}>${esc(m.name)} · ${esc(m.team || roles[m.role][0])}</option>`).join('')}</select></span>`;
    const select = host.querySelector('select');
    select.focus({preventScroll:true});
    let over = false;
    const done = save => {
      if(over) return;
      over = true;
      const value = Number(select.value);
      if(!save || value===t.assignee_id) return refreshViews();
      taskEdit(t,'assignee',value,t.assignee_id);
    };
    select.addEventListener('change',()=>done(true));
    select.addEventListener('blur',()=>done(false));
    select.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();done(false);}});
    return;
  }
  const old = field==='due' ? String(t.due_at).slice(0,10) : field==='description' ? t.description : t.title;
  const limit = field==='due' && t.parent_id != null ? String(fromId(state.tasks,String(t.parent_id))?.due_at || '').slice(0,10) : '';
  const control = field==='due' ? `<input class="ie" type="date" value="${esc(old)}"${limit ? ` max="${esc(limit)}"` : ''} aria-label="截止日期">` : field==='description' ? `<textarea class="ie" rows="4" maxlength="4000" aria-label="任务说明">${esc(old)}</textarea>` : `<input class="ie" type="text" maxlength="160" value="${esc(old)}" aria-label="任务名称">`;
  host.classList.add('is-editing');
  host.innerHTML = `<span class="ie-wrap">${control}${field==='description' ? `<span class="ie-acts"><button type="button" class="button compact primary" data-ie="save">保存</button><button type="button" class="button compact" data-ie="cancel">取消</button></span>` : ''}</span>`;
  const input = host.querySelector('.ie');
  input.focus({preventScroll:true});
  if(field!=='due') input.select();
  let closed = false;
  const finish = save => {
    if(closed) return;
    closed = true;
    const value = input.value.trim();
    if(!save || value===old || !value && field!=='description') return refreshViews();
    taskEdit(t,field,value,old);
  };
  input.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();finish(false);}
    else if(event.key==='Enter' && (field!=='description' || event.metaKey || event.ctrlKey)){event.preventDefault();finish(true);}
  });
  if(field==='description'){
    host.querySelector('[data-ie=save]').onclick = () => finish(true);
    host.querySelector('[data-ie=cancel]').onclick = () => finish(false);
  }else input.addEventListener('blur',()=>finish(true));
}
// 正在格子里改的时候，点输入框不能触发这一行本身的「打开任务」。
document.addEventListener('click',event=>{if(event.target.closest?.('.ie-wrap')) event.stopPropagation();},true);

/* 任务详情里也在原地改：标题旁边、截止日期旁边、说明下面各有一支笔。不能改的人，鼠标停在截止日期上写明谁能改。 */
function taskDialogEdit(id){
  const t = fromId(state.tasks,String(id)), head = dialog.querySelector('.dialog-head'), title = dialog.querySelector('#dialog-title');
  if(!t || !head || !title) return;
  if(typeof taskTypeRow==='function') taskTypeRow(t);
  const pen = (field,label,cls='cell-edit') => `<button type="button" class="${cls}" data-action="view-cell-edit" data-field="${field}" data-id="${t.id}" aria-label="${label}" title="${label}">${icon('edit')}</button>`;
  const due = [...dialog.querySelectorAll('.fr > div')].find(row=>row.querySelector('dt span')?.textContent.trim()==='截止日期')?.querySelector('dd');
  if(!t.can_edit){
    if(due && t.status!=='done') due.title = `截止日期由派发人 ${memberName(t.created_by)} 或管理员修改`;
    return;
  }
  title.classList.add('ie-host');
  title.insertAdjacentHTML('beforeend',pen('title','改名称'));
  if(due){due.classList.add('ie-host');due.insertAdjacentHTML('beforeend',pen('due','改截止日期'));}
  // 负责人：派发人和管理员可以改派给能直接派发的人；下面已有子任务的不能换。
  const owner = [...dialog.querySelectorAll('.fr > div')].find(row=>row.querySelector('dt span')?.textContent.trim()==='负责人')?.querySelector('dd');
  if(owner && t.can_delete && !state.tasks.some(k=>k.parent_id===t.id) && directPeople().some(m=>m.id!==t.assignee_id)){owner.classList.add('ie-host');owner.insertAdjacentHTML('beforeend',pen('assignee','改负责人'));}
  // 删除：收在标题栏的「更多」里，点了以后在面板里再确认一次。
  if(t.can_delete) head.querySelector('[data-action=close]')?.insertAdjacentHTML('beforebegin',`<details class="menu tk-more"><summary class="button icon" aria-label="更多操作" title="更多操作">${icon('more')}</summary><div class="menu-list" role="menu"><button type="button" class="menu-item is-danger" role="menuitem" data-action="view-sub-mode" data-id="${t.id}" data-mode="self">${icon('trash')}<span>删除任务</span></button></div></details>`);
  const desc = dialog.querySelector('.dl-main > .description');
  if(desc){desc.classList.add('ie-host');desc.insertAdjacentHTML('beforeend',pen('description','改说明'));}
  else dialog.querySelector('.tk-head')?.insertAdjacentHTML('afterend',`<p class="description ie-host is-empty"><button type="button" class="text-button" data-action="view-cell-edit" data-field="description" data-id="${t.id}">${icon('plus')}添加说明</button></p>`);
}

/* 甘特图：拖条形右端改截止日期（派发人和管理员）。松手保存，可以撤销。 */
const gdrag = {on:null, at:0};
document.addEventListener('pointerdown',event=>{
  const grip = event.target.closest?.('.gt-grip');
  if(!grip || event.button!==0) return;
  event.preventDefault();event.stopPropagation();
  const bar = grip.closest('.gt-bar'), dw = GANTT_DAY[viewState.scale] || GANTT_DAY.month;
  gdrag.on = {grip,bar,dw,x:event.clientX,w:bar.offsetWidth,days:0,id:grip.dataset.grip,end:grip.dataset.end,label:bar.querySelector('span')?.textContent || ''};
  bar.classList.add('is-drag');
  try{grip.setPointerCapture(event.pointerId);}catch{/* 旧内核没有指针捕获也能拖 */}
},true);
document.addEventListener('pointermove',event=>{
  const g = gdrag.on;
  if(!g) return;
  const least = 1-Math.round(g.w/g.dw);
  g.days = Math.max(least,Math.round((event.clientX-g.x)/g.dw));
  g.bar.style.width = `${g.w+g.days*g.dw}px`;
  const to = addDays(dayOf(g.end),g.days);
  g.bar.dataset.to = `${to.getMonth()+1}-${String(to.getDate()).padStart(2,'0')}`;
});
document.addEventListener('pointerup',()=>{
  const g = gdrag.on;
  if(!g) return;
  gdrag.on = null;gdrag.at = Date.now();
  g.bar.classList.remove('is-drag');
  const t = fromId(state.tasks,String(g.id));
  if(!g.days || !t) return render();
  taskEdit(t,'due',dayKey(addDays(dayOf(g.end),g.days)),g.end);
});
// 拖完松手会带出一次点击，不能当成「打开任务」。
document.addEventListener('click',event=>{if(Date.now()-gdrag.at < 350 && event.target.closest?.('.gt-bar')){event.stopPropagation();event.preventDefault();}},true);

/* 记住每个页面上次用的视图（清单、表格、看板……）和甘特图的刻度，下次打开还是它。存在这台电脑的浏览器里。 */
const VIEW_KEYS = ['tasks','drawings','ptasks','pdrawings','scale','group'];
function persistViews(){
  try{
    const now = JSON.stringify(Object.fromEntries(VIEW_KEYS.map(key=>[key,viewState[key]])));
    if(now!==persistViews.last){localStorage.setItem('desk.views',now);persistViews.last = now;}
  }catch{/* 存不了就只在这一次有效 */}
}
(()=>{
  try{
    const saved = JSON.parse(localStorage.getItem('desk.views') || '{}');
    for(const key of VIEW_KEYS){
      const ok = VIEWS[key] ? VIEWS[key].some(([id])=>id===saved[key]) : key==='scale' ? ['week','month','quarter'].includes(saved[key]) : typeof saved[key]==='string';
      if(ok) viewState[key] = saved[key];
    }
  }catch{/* 读不到就用默认视图 */}
})();
