/* ---------- 任务里的附件和评论 ----------
   一条任务除了图纸还会有别的东西要放、要说：计算书、会议纪要、照片；「这里按 2.0 还是 2.5？」。
   这两块放在任务面板的最下面，看得到这条任务的人都能用：
   · 附件：任何格式，单个不超过 50 MB。点「添加附件」或者把文件拖进这一块。本人或管理员可以删。
   · 评论：一条条按时间排。输入 @ 出名单，选了的人会收到通知；只能 @ 看得到这条任务的人。
     Ctrl+Enter（Mac 上是 ⌘+Enter）发送。本人或管理员可以删。
   内容是打开面板时另外取的（不跟着全量数据走），面板开着的时候每 20 秒看一次有没有新评论。 */
const threads = new Map();          // 任务 id -> 服务器返回的内容
const threadDraft = new Map();      // 任务 id -> {text, picks: Map(姓名 -> 成员 id)}
const threadUi = {ask:'', busy:new Map(), jump:'', pop:null, at:0, seq:0};
function threadOf(id){return threads.get(String(id));}
function threadDraftOf(id){
  const key = String(id);
  if(!threadDraft.has(key)) threadDraft.set(key,{text:'',picks:new Map()});
  return threadDraft.get(key);
}
function fileSymbol(name){return /\.(png|jpe?g|gif|webp|bmp|svg|heic)$/i.test(name) ? 'image' : /\.(dwg|dxf|pdf|step|stp|sldprt|sldasm|slddrw)$/i.test(name) ? 'file' : 'clip';}
function threadFilesHtml(id){
  const th = threadOf(id);
  if(!th) return '<p class="th-none">正在加载…</p>';
  const busy = threadUi.busy.get(String(id)) || [];
  const rows = th.files.map(f=>{
    if(threadUi.ask===`file:${f.id}`) return `<li class="th-file is-confirm"><span class="sub-ask">${icon('alert')}<span>删除「${esc(f.filename)}」？删除后不能恢复。</span></span><button type="button" class="button compact danger" data-action="view-thread-del" data-kind="files" data-id="${f.id}" data-task="${id}">删除</button><button type="button" class="button compact" data-action="view-thread-ask" data-id="">取消</button></li>`;
    return `<li class="th-file"><span class="type file">${icon(fileSymbol(f.filename))}</span><a class="th-name" href="/api/tasks/${encodeURIComponent(id)}/files/${encodeURIComponent(f.id)}" download="${esc(f.filename)}" title="下载">${esc(f.filename)}</a><span class="th-meta"><span>${size(f.size)}</span>${typeof personName==='function' ? personName(f.uploader_id) : `<span>${esc(memberName(f.uploader_id))}</span>`}${ago(f.created_at)}</span><span class="th-acts"><a class="cell-edit" href="/api/tasks/${encodeURIComponent(id)}/files/${encodeURIComponent(f.id)}" download="${esc(f.filename)}" aria-label="下载" title="下载">${icon('download')}</a>${f.can_delete ? `<button type="button" class="cell-edit" data-action="view-thread-ask" data-id="file:${f.id}" aria-label="删除附件" title="删除附件">${icon('trash')}</button>` : ''}</span></li>`;
  }).join('');
  const sending = busy.map(b=>`<li class="th-file is-busy"><span class="type file">${icon(fileSymbol(b.name))}</span><span class="th-name">${esc(b.name)}</span><span class="th-meta"><span>${b.error ? `<span class="late">${esc(b.error)}</span>` : `上传中 ${b.done}%`}</span></span><span class="th-acts"></span></li>`).join('');
  if(!rows && !sending) return `<p class="th-none">${th.can_write ? '还没有附件。可以把文件拖到这里。' : '没有附件。'}</p>`;
  return `<ul class="th-files">${rows}${sending}</ul>`;
}
function threadBody(c){
  let html = esc(c.body);
  // 把 @姓名 标出来：只标这条评论确实 @ 了的人，名字长的先换，免得「李组长」被「李组」截断。
  const names = c.mentions.map(mid=>member(mid)).filter(Boolean).sort((a,b)=>b.name.length-a.name.length);
  for(const m of names) html = html.split(`@${esc(m.name)}`).join(`<span class="mention is-link" role="button" tabindex="0" data-action="view-person" data-id="${m.id}">@${esc(m.name)}</span>`);
  return html.replace(/\n/g,'<br>');
}
function threadCommentsHtml(id){
  const th = threadOf(id);
  if(!th) return '<p class="th-none">正在加载…</p>';
  if(!th.comments.length) return `<p class="th-none">${th.can_write ? '还没有评论。有问题、有变更，在这里说，相关的人都看得到。' : '没有评论。'}</p>`;
  return `<ol class="th-list">${th.comments.map(c=>{
    const m = member(c.author_id);
    if(threadUi.ask===`comment:${c.id}`) return `<li class="th-item is-confirm"><span class="sub-ask">${icon('alert')}<span>删除这条评论？</span></span><button type="button" class="button compact danger" data-action="view-thread-del" data-kind="comments" data-id="${c.id}" data-task="${id}">删除</button><button type="button" class="button compact" data-action="view-thread-ask" data-id="">取消</button></li>`;
    return `<li class="th-item${threadUi.jump===`c${c.id}` ? ' is-new' : ''}" data-comment="${c.id}"><span class="th-face">${m ? avatar(m) : '<span class="avatar" aria-hidden="true">?</span>'}</span><div class="th-main"><p class="th-head">${typeof personName==='function' ? personName(c.author_id) : `<strong>${esc(memberName(c.author_id))}</strong>`}${ago(c.created_at)}${c.can_delete ? `<button type="button" class="cell-edit" data-action="view-thread-ask" data-id="comment:${c.id}" aria-label="删除评论" title="删除评论">${icon('trash')}</button>` : ''}</p><p class="th-text">${threadBody(c)}</p></div></li>`;
  }).join('')}</ol>`;
}
function threadSection(t,part=''){
  const id = t.id, th = threadOf(id), draft = threadDraftOf(id);
  const canWrite = th ? th.can_write : project(t.project_id)?.status!=='closed';
  // 第五十七版：任务里只留「交图纸」一处上传。图纸以外的文件从评论框旁边的「附件」传，清单排在评论下面。
  const add = canWrite ? `<label class="button compact th-add" title="图纸以外的文件附在这里，单个不超过 50 MB">${icon('clip')}<span>附件</span><input type="file" multiple data-thread-upload="${id}"></label>` : '';
  const form = canWrite ? `<form class="th-form" data-thread-form="${id}" novalidate><div class="th-box"><textarea name="body" rows="2" maxlength="2000" placeholder="写评论，输入 @ 提到某人" aria-label="评论">${esc(draft.text)}</textarea><div class="th-bar"><span class="th-tip"><kbd>Ctrl</kbd><kbd>Enter</kbd><span>发送</span></span>${add}<button type="submit" class="button primary compact">发送</button></div><p class="sub-error" role="alert" hidden></p></div></form>` : '';
  const n = (list,fallback) => {const count = th ? list(th).length : fallback;return count ? `<b class="th-n">${count}</b>` : '';};
  // 第三十八版：附件放在弹窗右边的资料栏里，评论留在左边主栏的最下面；part 指明要哪一块。
  const some = th ? th.files.length || (threadUi.busy.get(String(id)) || []).length : t.files;
  const files = `<div class="th-attached" data-thread-files="${id}"${some ? '' : ' hidden'}><h4><span>附件</span>${n(x=>x.files,t.files || 0)}</h4><div class="th-files-body">${threadFilesHtml(id)}</div></div>`;
  const talk = `<section class="detail-section th-sec th-talk" data-thread-talk="${id}"><h3><span>评论</span>${n(x=>x.comments,t.comments || 0)}</h3><div class="th-talk-body">${threadCommentsHtml(id)}</div>${form}${files}</section>`;
  return part==='files' ? '' : talk;
}
// 只重画两张清单和数量，不动输入框：正在写的评论和光标都留着。
function threadPaint(id){
  const key = String(id), th = threadOf(key);
  const files = dialog.querySelector(`[data-thread-files="${CSS.escape(key)}"]`), talk = dialog.querySelector(`[data-thread-talk="${CSS.escape(key)}"]`);
  if(!files || !talk) return;
  files.querySelector('.th-files-body').innerHTML = threadFilesHtml(key);
  talk.querySelector('.th-talk-body').innerHTML = threadCommentsHtml(key);
  const count = (box,n) => {
    const head = box.querySelector(':scope>h3,:scope>h4');
    let b = head.querySelector('.th-n');
    if(!n){b?.remove();return;}
    if(!b){b = document.createElement('b');b.className = 'th-n';head.querySelector('span').after(b);}
    b.textContent = n;
  };
  files.hidden = !(th ? th.files.length : 0) && !(threadUi.busy.get(key) || []).length;
  if(th){count(files,th.files.length);count(talk,th.comments.length);}
}
async function threadLoad(id,quiet=false){
  const key = String(id), seq = ++threadUi.seq;
  try{
    const th = await api(`tasks/${encodeURIComponent(key)}/thread`);
    const before = threadOf(key);
    threads.set(key,th);
    // 数量变了，页面上卡片和表格里的小数字跟着改。
    const t = fromId(state.tasks,key);
    if(t && (t.comments!==th.comments.length || t.files!==th.files.length)){t.comments = th.comments.length;t.files = th.files.length;}
    if(quiet && before && JSON.stringify(before.comments)===JSON.stringify(th.comments) && JSON.stringify(before.files)===JSON.stringify(th.files)) return;
    if(seq===threadUi.seq || quiet) threadPaint(key);
    if(threadUi.jump==='talk' || threadUi.jump.startsWith('c')){
      dialog.querySelector(`[data-thread-talk="${CSS.escape(key)}"]`)?.scrollIntoView({block:'nearest',behavior:'smooth'});
      setTimeout(()=>{threadUi.jump = '';},1600);
    }
  }catch(error){
    if(!quiet){
      const body = dialog.querySelector(`[data-thread-talk="${CSS.escape(key)}"] .th-talk-body`);
      if(body) body.innerHTML = `<p class="th-none late">${esc(error.message)}</p>`;
    }
  }
}
// showTask 每次画完面板都会调到这里：先用上次取到的内容画出来（不闪），再去取新的。
function threadMount(id){
  threadUi.ask = '';
  threadLoad(id);
}
window.setInterval(()=>{
  const view = dialog.open ? dialog.dataset.view : '';
  if(view?.startsWith('task:') && document.visibilityState==='visible' && !threadUi.ask) threadLoad(view.slice(5),true);
},20000);

/* ---------- 发评论、@ 人 ---------- */
function mentionClose(){
  threadUi.pop?.remove();
  threadUi.pop = null;
}
function mentionToken(area){
  const head = area.value.slice(0,area.selectionStart), hit = head.match(/@([^\s@]{0,20})$/);
  return hit ? {start:head.length-hit[0].length,query:hit[1]} : null;
}
function mentionOpen(area){
  const id = area.closest('form').dataset.threadForm, th = threadOf(id), token = mentionToken(area);
  if(!th || !token) return mentionClose();
  const people = th.people.map(mid=>member(mid)).filter(m=>m && m.id!==state.user.id && (!token.query || matches(token.query,m.name,m.team || ''))).slice(0,8);
  if(!people.length) return mentionClose();
  mentionClose();
  const pop = document.createElement('div');
  pop.className = 'combo-pop th-pop';
  pop.setAttribute('popover','manual');
  pop.innerHTML = `<p class="th-pop-head">提到谁</p><ul role="listbox">${people.map((m,i)=>`<li role="option" data-mention="${m.id}"${i ? '' : ' class="active"'}>${avatar(m)}<span>${esc(m.name)}</span><small>${esc(m.team || roles[m.role][0])}</small></li>`).join('')}</ul>`;
  dialog.append(pop);
  try{pop.showPopover();}catch{/* 旧浏览器没有 popover */}
  const box = area.getBoundingClientRect(), up = box.bottom+pop.offsetHeight+8 > innerHeight;
  pop.style.left = `${Math.round(Math.max(8,Math.min(innerWidth-pop.offsetWidth-8,box.left)))}px`;
  pop.style.top = `${Math.round(up ? box.top-pop.offsetHeight-4 : box.bottom+4)}px`;
  threadUi.pop = pop;
  pop.area = area;
}
function mentionPick(item){
  const area = threadUi.pop?.area, m = member(Number(item?.dataset.mention));
  if(!area || !m) return mentionClose();
  const token = mentionToken(area);
  if(token){
    const tail = area.value.slice(area.selectionStart), text = `@${m.name} `;
    area.value = area.value.slice(0,token.start)+text+tail;
    const caret = token.start+text.length;
    area.setSelectionRange(caret,caret);
    const draft = threadDraftOf(area.closest('form').dataset.threadForm);
    draft.picks.set(m.name,m.id);
    draft.text = area.value;
  }
  mentionClose();
  area.focus();
}
function threadGrow(area){
  area.style.height = 'auto';
  area.style.height = `${Math.min(220,Math.max(56,area.scrollHeight+2))}px`;
}
document.addEventListener('input',event=>{
  const area = event.target.closest?.('.th-form textarea');
  if(!area) return;
  threadDraftOf(area.closest('form').dataset.threadForm).text = area.value;
  threadGrow(area);
  mentionOpen(area);
});
document.addEventListener('keydown',event=>{
  const area = event.target.closest?.('.th-form textarea');
  if(!area) return;
  if(threadUi.pop){
    const items = [...threadUi.pop.querySelectorAll('li')], at = items.findIndex(li=>li.classList.contains('active'));
    if(event.key==='ArrowDown' || event.key==='ArrowUp'){
      event.preventDefault();
      items[at]?.classList.remove('active');
      items[(at+(event.key==='ArrowDown' ? 1 : items.length-1))%items.length].classList.add('active');
      return;
    }
    if(event.key==='Enter' || event.key==='Tab'){event.preventDefault();event.stopPropagation();return mentionPick(items[Math.max(0,at)]);}
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();return mentionClose();}
  }
  if(event.key==='Enter' && (event.metaKey || event.ctrlKey)){event.preventDefault();area.closest('form').requestSubmit();}
},true);
document.addEventListener('mousedown',event=>{
  const item = event.target.closest?.('.th-pop li');
  if(item){event.preventDefault();return mentionPick(item);}
  if(threadUi.pop && !event.target.closest?.('.th-form textarea')) mentionClose();
},true);
document.addEventListener('scroll',event=>{if(threadUi.pop && !threadUi.pop.contains(event.target)) mentionClose();},{capture:true,passive:true});
async function threadSend(form){
  const id = form.dataset.threadForm, area = form.elements.body, error = form.querySelector('.sub-error');
  const body = area.value.trim(), draft = threadDraftOf(id);
  if(!body){error.textContent = '请先写点内容。';error.hidden = false;area.focus();return;}
  error.hidden = true;
  // 只算正文里还留着的 @姓名：选了又删掉的不通知。
  const mentions = [...draft.picks].filter(([name])=>body.includes(`@${name}`)).map(([,mid])=>mid);
  const submit = form.querySelector('[type=submit]');
  submit.disabled = true;
  try{
    const out = await api(`tasks/${encodeURIComponent(id)}/comments`,{method:'POST',body:{body,mentions}});
    threadDraft.delete(String(id));
    area.value = '';
    threadGrow(area);
    threadUi.jump = `c${out.id}`;
    await threadLoad(id);
    if(typeof render==='function') render();
    showToast(out.mentions.length ? `评论已发送，已通知 ${out.mentions.map(memberName).join('、')}` : '评论已发送');
  }catch(problem){
    error.textContent = problem.message;
    error.hidden = false;
  }finally{
    if(submit.isConnected) submit.disabled = false;
  }
}
document.addEventListener('submit',event=>{
  if(!event.target.matches?.('.th-form')) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  threadSend(event.target);
},true);

/* ---------- 附件：选文件或者拖进来 ---------- */
async function threadUpload(id,list){
  const key = String(id), th = threadOf(key), limit = th?.file_limit || 50*1024*1024;
  const queue = [...list].map(file=>({file,name:file.name,done:0,error:file.size > limit ? `超过 ${Math.round(limit/1048576)} MB` : file.size ? '' : '空文件'}));
  if(!queue.length) return;
  threadUi.busy.set(key,queue);
  threadPaint(key);
  let sent = 0;
  for(const item of queue){
    if(item.error) continue;
    try{
      await uploadRaw(`tasks/${encodeURIComponent(key)}/files`,item.file,{onProgress:(loaded,total)=>{item.done = Math.round(loaded/total*100);threadPaint(key);}});
      item.done = 100;
      sent += 1;
    }catch(problem){item.error = problem.message;}
    threadPaint(key);
  }
  const failed = queue.filter(item=>item.error);
  threadUi.busy.set(key,failed);
  await threadLoad(key);
  if(typeof render==='function') render();
  if(failed.length) setTimeout(()=>{threadUi.busy.delete(key);threadPaint(key);},6000);
  else threadUi.busy.delete(key);
  if(sent) showToast(failed.length ? `已上传 ${sent} 个附件，${failed.length} 个没有传上去` : `已上传 ${sent} 个附件`,Boolean(failed.length));
  else if(failed.length) showToast(`${failed[0].name}：${failed[0].error}`,true);
}
document.addEventListener('change',event=>{
  const input = event.target.closest?.('[data-thread-upload]');
  if(!input) return;
  const files = [...input.files];
  input.value = '';
  threadUpload(input.dataset.threadUpload,files);
});
const threadDrop = box => box?.closest?.('[data-thread-talk]');
document.addEventListener('dragover',event=>{
  const box = threadDrop(event.target);
  if(!box || !event.dataTransfer?.types?.includes('Files') || !box.querySelector('[data-thread-upload]')) return;
  event.preventDefault();
  box.classList.add('is-drop');
});
document.addEventListener('dragleave',event=>{
  const box = threadDrop(event.target);
  if(box && !box.contains(event.relatedTarget)) box.classList.remove('is-drop');
});
document.addEventListener('drop',event=>{
  const box = threadDrop(event.target);
  if(!box || !event.dataTransfer?.files?.length || !box.querySelector('[data-thread-upload]')) return;
  event.preventDefault();
  box.classList.remove('is-drop');
  threadUpload(box.dataset.threadTalk,event.dataTransfer.files);
});
async function threadDelete(button,kind,id,taskId){
  button.disabled = true;
  try{
    await api(`tasks/${encodeURIComponent(taskId)}/${kind}/${encodeURIComponent(id)}`,{method:'DELETE',body:{}});
    threadUi.ask = '';
    await threadLoad(taskId);
    if(typeof render==='function') render();
    showToast(kind==='files' ? '附件已删除' : '评论已删除');
  }catch(problem){
    threadUi.ask = '';
    threadPaint(taskId);
    showToast(problem.message,true);
  }
}
function threadAction(button,action,id){
  switch(action){
    case 'thread-ask': {
      threadUi.ask = id || '';
      const view = dialog.dataset.view?.startsWith('task:') ? dialog.dataset.view.slice(5) : '';
      if(view) threadPaint(view);
      return true;
    }
    case 'thread-del': threadDelete(button,button.dataset.kind,id,button.dataset.task);return true;
    default: return false;
  }
}
