'use strict';

const prepCards=[['brief','方案交底','inbox'],['dfmea','DFMEA','file'],['cost','项目成本分析','package'],['longlead','长周期物料请购','contract'],['interface','提资图纸','layers']];
const productionCards=[['purchase','预请购文件','contract'],['drawings','项目图纸','layers'],['bom','项目 BOM','package'],['output','项目输出文件','file']];
const fileCategories=[...prepCards,...productionCards];
const uploadOnly=category=>['brief','dfmea','cost'].includes(category);
const drawingCategory=category=>category==='drawings'||category==='interface';
const approvalCategory=category=>['longlead','purchase','bom','output'].includes(category);
const fileCategoryName = key => fileCategories.find(([category])=>category===key)?.[1] || '历史输入资料';
const stageLabel=f=>f.stage==='draft'&&uploadOnly(f.category)?(f.category==='brief'?'共享草稿':'已交付'):fileStages[f.stage]||f.stage;
const fileStages = {draft:'私人草稿',checking:'待标准化',reviewing:'待审核',approving:'待批准',awaiting_stamp:'待受控盖章',completed:'已闭环',returned:'已退回'};
const fileBase = pid => `projects/${pid}/file-cards`;
const fileFrames = (pid,st=state) => st.file_boards?.[pid] || [];
const drawingFoldStorage='project-drawing-branches-folded';
const foldedDrawingBranches=(()=>{
  try{return new Set(JSON.parse(sessionStorage.getItem(drawingFoldStorage)||'[]'));}catch{return new Set();}
})();
const branchKey=(uid,pid,owner)=>`${uid}-${pid}-${owner}`;

function setDrawingFold(key,folded){
  if(folded)foldedDrawingBranches.add(key);else foldedDrawingBranches.delete(key);
  try{sessionStorage.setItem(drawingFoldStorage,JSON.stringify([...foldedDrawingBranches]));}catch{}
  for(const button of document.querySelectorAll(`[data-drawing-fold="${key}"]`)){
    button.setAttribute('aria-expanded',String(!folded));
    button.querySelector('.fold-verb').textContent=folded?'展开':'收起';
    document.getElementById(button.getAttribute('aria-controls')).hidden=folded;
  }
}

// The visible type cards can move independently of their parent when the row scrolls.
class ProjectDrawingBranches extends HTMLElement {
  connectedCallback(){
    this.schedule=()=>{
      if(this.frame)return;
      this.frame=requestAnimationFrame(()=>{this.frame=0;this.drawLinks();});
    };
    this.row=this.querySelector('.drawing-type-row');
    this.source=this.previousElementSibling.querySelector(`[data-category="${this.dataset.category}"]`);
    this.observer=new ResizeObserver(this.schedule);
    this.observer.observe(this);this.observer.observe(this.source);
    this.row.addEventListener('scroll',this.schedule,{passive:true});
    this.schedule();
  }
  disconnectedCallback(){
    this.observer.disconnect();this.row.removeEventListener('scroll',this.schedule);
    cancelAnimationFrame(this.frame);this.frame=0;
  }
  drawLinks(){
    const svg=this.querySelector('svg'), band=svg.getBoundingClientRect();
    if(!band.width||!band.height)return;
    const scale=band.width/svg.clientWidth;
    const center=element=>{const r=element.getBoundingClientRect();return Math.round((r.left+r.width/2-band.left)/scale);};
    const start=center(this.source), width=svg.clientWidth, end=svg.clientHeight-2, middle=Math.round(end/2);
    const targets=Array.from(this.row.children,center).filter(x=>x>=4&&x<=width-4);
    const left=this.row.scrollLeft>1?0:Math.min(start,...targets);
    const right=this.row.scrollLeft+this.row.clientWidth<this.row.scrollWidth-1?width:Math.max(start,...targets);
    const path=[`M${start} 0V${middle}`,`M${left} ${middle}H${right}`];
    for(const x of targets)path.push(`M${x} ${middle}V${end}m-3.5 -4 3.5 4 3.5 -4`);
    svg.firstElementChild.setAttribute('d',path.join(' '));
  }
}
customElements.define('project-drawing-branches',ProjectDrawingBranches);

function filePicker(label,revision){
  const caption=revision?'上传修订版':'';
  return `<label class="${revision?'button compact':'card-plus'} file-picker" title="${esc(label)}">${icon(revision?'upload':'plus')}${caption}<input type="file" aria-label="${esc(label)}" data-card-upload ${revision?`data-revise="${revision.id}" data-version="${revision.version}"`:'multiple'} accept="${esc(state.file_extensions.join(','))}"></label>`;
}
function fileLocation(pid,owner,category,group){
  return `data-card-location data-pid="${pid}" data-owner="${owner}" data-category="${category}" data-group="${group||''}"`;
}
function fileEntry(f){
  if(f.legacy)return `<li><button class="card-file-link" type="button" data-card-drawing="${f.drawing_id}" data-version="${f.drawing_version}"><strong>${esc(f.filename)}</strong><small>${esc(f.edition)} · 已闭环</small></button></li>`;
  return `<li><button class="card-file-link" type="button" data-file-open="${f.id}" data-pid="${f.project_id}" data-version="${f.version}"><strong>${esc(f.filename)}</strong><small>${esc(f.edition)} · ${esc(stageLabel(f))}${f.reviewed_by_me?' · 我已审核':''}</small></button></li>`;
}
function fileList(files){return files.length?`<ul class="card-file-list">${files.map(fileEntry).join('')}</ul>`:'';}
function fileReviewBadge(files){
  const pending=files.filter(f=>f.handler_id===state.user.id).length;
  return pending?`<span class="card-review-badge" aria-label="${pending} 个文件待我处理">${pending} 待审</span>`:'';
}
function batchSubmitButton(pid,area,category,group,files){
  const count=files.filter(f=>f.stage==='draft'&&f.can_revise).length;
  if(!area.editable||!count||uploadOnly(category))return '';
  return `<button type="button" class="button compact card-batch-submit" data-batch-submit data-pid="${pid}" data-owner="${area.owner}" data-category="${category}" data-group="${group||''}" data-count="${count}">批量发起 · ${count}</button>`;
}
function fileCategory(pid,area,[category,label,symbol],key,branchId,fullFrame){
  const files=area.files.filter(f=>f.category===category);
  if(!fullFrame && !files.length)return '';
  const isDrawing=drawingCategory(category), hasGroups=isDrawing&&area.groups.length>0;
  const direct=files.filter(f=>!f.group_id);
  const folded=foldedDrawingBranches.has(key);
  const toggle=hasGroups?`<button type="button" class="drawing-fold" data-drawing-fold="${key}" aria-expanded="${!folded}" aria-controls="${branchId}">${icon('down')}<span><span class="fold-verb">${folded?'展开':'收起'}</span> ${area.groups.length} 个类型</span></button>`:'';
  const add=isDrawing&&area.editable?`<button type="button" class="text-button card-add-type" data-file-group title="新建图纸类型" aria-label="新建图纸类型">${icon('plus')}新建类型</button>`:'';
  const waiver=category==='dfmea'&&area.editable?`<label class="phase-waiver"><input type="checkbox" data-dfmea="${pid}" ${(project(pid).dfmea_skipped||[]).includes(area.owner)?'checked':''}>非必要流程</label>`:'';
  return `<section class="dispatch-file-card" aria-label="${label}" ${fileLocation(pid,area.owner,category,null)} ${area.editable?'data-card-drop':''}><header><span class="card-kind-icon">${icon(symbol)}</span><h4>${label}</h4>${fileReviewBadge(files)}${batchSubmitButton(pid,area,category,null,direct)}${area.editable?filePicker(`向${label}添加文件`):''}</header>${fileList(direct)}${!direct.length&&!hasGroups?`<p class="card-empty">${area.editable?'拖入文件':'暂无文件'}</p>`:''}${waiver}${toggle||add?`<div class="drawing-card-controls">${toggle}${add}</div>`:''}</section>`;
}
function drawingBranches(pid,area,key,branchId,category){
  if(!area.groups.length)return '';
  const drawings=area.files.filter(f=>f.category===category);
  const cards=area.groups.map(g=>{
    const files=drawings.filter(f=>f.group_id===g.id);
    const remove=area.editable?`<button type="button" class="button compact icon drawing-type-delete" data-delete-file-group aria-label="删除图纸类型 ${esc(g.name)}" title="删除图纸类型">${icon('trash-2')}</button>`:'';
    return `<section class="drawing-file-group" aria-label="${esc(g.name)}" ${fileLocation(pid,area.owner,category,g.id)} ${area.editable?'data-card-drop':''}><header><span class="card-kind-icon">${icon('folder')}</span><h4 tabindex="-1">${esc(g.name)}</h4>${fileReviewBadge(files)}${batchSubmitButton(pid,area,category,g.id,files)}${area.editable?filePicker(`向${g.name}添加文件`):''}${remove}</header>${fileList(files)||`<p class="card-empty">${area.editable?'拖入文件':'暂无文件'}</p>`}</section>`;
  }).join('');
  return `<project-drawing-branches data-category="${category}" id="${branchId}" ${foldedDrawingBranches.has(key)?'hidden':''}><svg class="drawing-branch-links" aria-hidden="true" focusable="false"><path/></svg><div class="drawing-type-row" role="group" aria-label="${fileCategoryName(category)}的类型卡片">${cards}</div></project-drawing-branches>`;
}
function phaseSection(p,area,cards,title,category,key,fullFrame){
  const part={...area,groups:area.groups.filter(g=>(g.category||'drawings')===category)};
  const id=`drawing-types-${key}`,body=cards.map(c=>fileCategory(p.id,part,c,key,id,fullFrame)).join('');
  if(!body)return '';
  const branches=fullFrame||area.files.some(f=>f.category===category)?drawingBranches(p.id,part,key,id,category):'';
  return `<section class="design-phase"><h4>${title}</h4><div class="dispatch-file-grid ${branches?'with-drawing-types':''}">${body}</div>${branches}</section>`;
}
function projectFileBoard(p,selected=null,placement='list'){
  const frames=fileFrames(p.id);
  const shared=frames.flatMap(a=>a.files.filter(f=>f.category==='brief'));
  return frames.filter(a=>!selected||a.owner===selected).map(area=>{
    const configured=p.drawing_groups?.[area.owner]||[];
    const groups=[...new Map([...configured,...area.groups].map(g=>[g.id,g])).values()];
    area={...area,groups};
    const person=member(area.owner), mine=area.owner===state.user.id;
    const fullFrame=mine||area.archive||area.review_frame||area.files.some(f=>f.handler_id===state.user.id);
    const key=`${placement}-${branchKey(state.user.id,p.id,area.owner)}`;
    const prepArea=mine?{...area,files:[...area.files.filter(f=>f.category!=='brief'),...shared]}:area;
    const prep=phaseSection(p,prepArea,prepCards,'设计准备','interface',key+'-interface',fullFrame);
    const locked=mine&&!p.production_ready?.[area.owner];
    const history=area.files.filter(f=>f.category==='input'||(locked&&productionCards.some(([k])=>k===f.category)));
    const production=locked?'<section class="design-phase phase-locked"><h4>设计生产</h4><small>完成五项设计准备后解锁</small></section>':phaseSection(p,area,productionCards,'设计生产','drawings',key+'-drawings',fullFrame);
    return `<section class="dispatch-file-area" aria-label="${esc(memberName(area.owner))}的项目文件" data-frame-owner="${area.owner}"><header class="card-person"><h3>${esc(memberName(area.owner))}</h3><span>${mine?'我的项目文件':'项目文件'}${person?.team?` · ${esc(person.team)}`:''}</span></header>${prep}${production}${history.length?`<details class="phase-history"><summary>已有项目资料 · ${history.length}</summary>${fileList(history)}</details>`:''}</section>`;
  }).join('');
}
function projectTimeline(p){
  const owners=Object.values(p.production_ready||{}), readyCount=owners.filter(Boolean).length;
  const phase=p.status==='closed'?'已归档':!owners.length?'待派工':readyCount===owners.length?'设计生产':readyCount?'准备与生产并行':'设计准备';
  const files=fileFrames(p.id).flatMap(a=>a.files);
  function nodes(cards){
    return cards.map(([category,title],i)=>{
      const outputs=files.filter(f=>f.category===category&&(uploadOnly(category)||f.stage!=='draft'));
      const pending=outputs.filter(f=>f.handler_id);
      const parts=Object.values(p.assignee_progress_parts||{});
      const weight=assignmentProgressCategories.find(([key])=>key===category)[2];
      const complete=parts.filter(part=>part[category]>=weight).length;
      const skipped=category==='dfmea'?p.dfmea_skipped?.length:0;
      const status=pending.length?`${pending.length} 份待处理`:complete&&prepCards===cards?`${complete}/${owners.length} 人已完成`:outputs.some(f=>f.stage==='returned')?'有退回':outputs.length?`${outputs.length} 份资料`:'待交付';
      const add=category==='brief'&&p.can_share_brief?`<div ${fileLocation(p.id,state.user.id,'brief',null)}>${filePicker('添加方案交底')}</div>`:'';
      return `<details class="phase-node"><summary><span class="phase-seq">${i+1}</span><b>${title}</b><small>${status}${skipped?` · ${skipped} 人非必要`:''}</small></summary>${fileList(outputs)||'<p class="card-empty">暂无交付文件</p>'}${add}</details>`;
    }).join('');
  }
  return `<section class="project-timeline" aria-label="项目流程"><header><h4>项目流程</h4><strong>${phase}</strong><small>${readyCount}/${owners.length} 人进入生产</small></header>
    <div class="phase-track"><h5>设计准备</h5><div>${nodes(prepCards)}</div></div><div class="phase-track"><h5>设计生产</h5><div>${nodes(productionCards)}</div></div></section>`;
}
function cardFile(pid,id,version){
  for(const a of fileFrames(pid)){
    const f=a.files.find(f=>f.id===Number(id)&&(!version||f.version===Number(version)));
    if(f)return f;
  }
  throw new Error('文件状态已变化，请刷新项目管理。');
}
function deleteDraftButton(file,editable,style='button compact'){
  if(!editable||file.stage!=='draft'||file.drawing_id)return '';
  return `<button type="button" class="${style}" data-delete-draft="${file.version}" data-edition="${esc(file.edition)}" data-filename="${esc(file.filename)}">删除草稿</button>`;
}
function fileCommands(f){
  const p=project(f.project_id), mine=f.owner_id===state.user.id;
  const action=(key,label,primary=false)=>`<button type="submit" class="button ${primary?'primary':''}" name="operation" value="${key}">${label}</button>`;
  const linked=f.drawing_id && state.drawings.some(d=>d.id===f.drawing_id);
  let controls=linked?`<button type="button" class="button" data-card-drawing="${f.drawing_id}" data-version="${f.drawing_version}">${icon('file')}打开图纸审签</button>`:'';
  let fields='';
  const locked=productionCards.some(([k])=>k===f.category)&&!p.production_ready?.[f.owner_id];
  if(f.can_revise&&!locked) controls+=filePicker(`${f.filename} 升版`,f);
  if(f.can_revise&&f.can_patch&&!locked)controls+=`<label class="button compact file-picker">${icon('upload')}上传变更页<input aria-label="上传变更页" type="file" accept=".pdf,.dwg" data-page-patch></label>`;
  if(f.can_revise && f.stage==='draft'){
    controls+=deleteDraftButton(f,mine);
    const inReview=fileFrames(p.id).some(a=>a.files.some(v=>v.id===f.id&&v.handler_id));
    if(inReview) fields='<p class="subline">在审版本处理结束后，可发起此版本。</p>';
    else if(!uploadOnly(f.category)&&!locked){
      fields=reviewRouteFields(p,drawingCategory(f.category) && /\.(dwg|pdf)$/i.test(f.filename),approvalCategory(f.category));
      controls+='<button type="button" class="button primary" data-prepare-route>发起流程</button>';
    }
  }else if(!mine && f.handler_id===state.user.id && !f.drawing_id){
    fields=area('note','审核意见（退回时必填）','',{max:2000});
    controls+=action('return','退回修改')+action('approve',f.stage==='checking'?'标准化通过':f.stage==='approving'?'批准通过':'审核通过',true);
  }
  return `<form data-card-form="file" ${fileLocation(p.id,f.owner_id,f.category,f.group_id)} data-file="${f.id}" data-version="${f.version}">${fields}<div class="detail-actions">${controls}</div></form>`;
}
async function loadCardPreview(container,path,file){
  container.innerHTML='<p role="status">正在生成并载入文件预览…</p>';
  try{
    const {pages,edition}=await api(path);
    if(!container.isConnected)return;
    if(!Array.isArray(pages)||!pages.length)throw new Error('服务器未返回可显示的页面。');
    container.innerHTML=pages.map(([width,height],i)=>{
      const page=edition?.pages?.[i];
      const caption=page?`${page.label} · ${page.changed?'变更':'沿用'}`:edition?.label||file.edition;
      return `<figure><img width="${width}" height="${height}" loading="${i?'lazy':'eager'}" decoding="async" src="/api/${path}/${i+1}" alt="第 ${i+1} 页"><figcaption>第 ${i+1} / ${pages.length} 页 · ${esc(caption)}</figcaption></figure>`;
    }).join('');
    for(const [index,image] of container.querySelectorAll('img').entries()){
      image.onerror=()=>{
        const retry=document.createElement('button');
        retry.type='button';retry.className='button';retry.textContent=`重新载入第 ${index+1} 页`;
        image.after(retry);image.hidden=true;
        retry.onclick=()=>{retry.remove();image.hidden=false;image.src=image.src;};
      };
    }
  }catch(error){
    if(!container.isConnected)return;
    container.innerHTML=`<p role="status">${esc(error.message)}</p>`;
    if([401,403,404,415].includes(error.status))return;
    const retry=document.createElement('button');
    retry.type='button';retry.className='button';retry.textContent='重新生成预览';
    retry.onclick=()=>loadCardPreview(container,path,file);
    container.append(retry);
  }
}
async function openCardFile(pid,id,version){
  const f=cardFile(pid,id,version);
  if(f.drawing_id && f.handler_id===state.user.id){
    return showDrawing({id:f.drawing_id,title:f.filename},false,f.drawing_version);
  }
  const seq=++dialogSeq;
  const path=`${fileBase(pid)}/${f.id}`;
  const previewPath=`${path}/versions/${f.version}/preview`;
  const isWorkbook=/\.(xlsx?|xlsm)$/i.test(f.filename)&&Boolean(customElements.get('workbook-preview'));
  const preview=isWorkbook?'<workbook-preview></workbook-preview>':'<div class="card-document-preview" data-pdf-pages role="region" aria-label="连续阅读" tabindex="0"></div>';
  const routeInfo=[['标准化',f.checker_id],['审核人',f.reviewer_id],['批准人',f.approver_id],['当前处理人',f.handler_id]].filter(([,id])=>id).map(([label,id])=>`${label}：${memberName(id)}`).join(' · ');
  openDialog(f.filename,`<p class="subline">${esc(projectName(f.project_id))} · ${esc(fileCategoryName(f.category))} · ${esc(memberName(f.owner_id))} · ${esc(f.edition)} · ${esc(stageLabel(f))}</p>${routeInfo?`<p class="subline">${esc(routeInfo)}</p>`:''}${f.note?description(f.note):''}<p><a class="text-button" href="/api/${path}/versions/${f.version}" download>下载原文件</a>${f.stage==='completed'&&f.drawing_id?`　<a class="text-button" href="/api/${path}/versions/${f.version}/controlled.pdf" download>下载受控 PDF</a>`:''}</p>${preview}${fileCommands(f)}<details class="file-history"><summary>版本记录</summary><div role="status">正在读取…</div></details>`,{wide:Boolean(preview)});
  const body=dialog.querySelector('.file-history div');
  if(isWorkbook)dialog.querySelector('workbook-preview').open(`/api/${path}/versions/${f.version}`,container=>loadCardPreview(container,previewPath,f));
  else loadCardPreview(dialog.querySelector('[data-pdf-pages]'),previewPath,f);
  try{
    const {versions}=await api(path);
    if(seq!==dialogSeq||!body.isConnected)return;
    const editable=fileFrames(pid).some(a=>a.owner===f.owner_id&&a.editable);
    body.innerHTML=versions.map(v=>`<p><b>${esc(v.edition)}</b> · ${esc(stageLabel(v))} · <a class="text-button" href="/api/${path}/versions/${v.version}" download>${esc(v.filename)}</a>${v.stage==='completed'&&v.drawing_id?` · <a class="text-button" href="/api/${path}/versions/${v.version}/controlled.pdf" download>受控 PDF</a>`:''} ${v.version!==f.version?deleteDraftButton(v,editable,'text-button'):''}<small class="subline">${esc(v.uploader)} · ${time(v.uploaded_at,true)} · ${size(v.size)}</small>${v.changes?`<small class="subline">${esc(v.source_name)} · ${v.changes.map(c=>`${c.action==='append'?'新增':'替换'}第 ${c.page} 页 ${esc(c.code)}`).join('，')}</small>`:''}</p>`).join('');
  }catch(e){if(body.isConnected)body.textContent=e.message;}
}

async function refreshFileBoard(uid){
  const next=await api('state');
  if(state?.user.id!==uid||next.user.id!==uid)return;
  state=next;todoBaseline=todoMap(state);render();
}
async function uploadCardFiles(target,files,input){
  const {pid,owner,category,group}=target.dataset,uid=state.user.id;
  if((Number(owner)!==uid&&category!=='brief')||!files.length)return;
  const query=new URLSearchParams({owner,category});
  if(group)query.set('group',group);
  if(input?.dataset.revise){query.set('file',input.dataset.revise);query.set('version',input.dataset.version);}
  const errors=[];let savedVersion;
  for(const [index,file] of files.entries()){
    if(state?.user.id!==uid)return;
    try{
      if(!file.size||file.size>LIMITS.file)throw new Error(`文件须大于 0 字节且不超过 ${size(LIMITS.file)}`);
      showToast(`正在上传 ${index+1}/${files.length} · ${file.name}`);
      const saved=await uploadRaw(`${fileBase(pid)}/upload`,file,{query:query.toString()});
      savedVersion=saved.version;
    }catch(e){errors.push(`${file.name}：${e.message}`);}
  }
  if(state?.user.id!==uid)return;
  const versionForm=target.matches('[data-card-form="file"]') && target.isConnected;
  const detail=target.closest('#dialog .dispatch-file-area') && target.isConnected;
  await refreshFileBoard(uid);
  if(versionForm && target.isConnected && !errors.length) await openCardFile(pid,input.dataset.revise,savedVersion);
  if(detail && target.isConnected)showProject(project(Number(pid)));
  showToast([`已保存 ${files.length-errors.length}/${files.length} 份草稿`,...errors].join('；'),!!errors.length);
}
document.addEventListener('click',e=>{
  const batch=e.target.closest('[data-batch-submit]');
  if(batch){
    const {pid,owner,category,group,count}=batch.dataset,p=project(Number(pid));
    const route=reviewRouteFields(p,drawingCategory(category),approvalCategory(category));
    openDialog('批量发起流程',`<p class="notice">${esc(fileCategoryName(category))}卡片中有 ${esc(count)} 份草稿。</p><form data-card-form="batch-submit" data-pid="${esc(pid)}" data-owner="${esc(owner)}" data-category="${esc(category)}" data-group="${esc(group||'')}">${route}<div class="detail-actions"><button type="button" class="button primary" data-prepare-route>批量发起流程</button></div></form>`,{wide:true});
    return;
  }
  const prepare=e.target.closest('[data-prepare-route]');
  if(prepare){try{prepareCardRoute(prepare);}catch(err){showToast(err.message,true);}return;}
  const reviewButton=e.target.closest('[data-card-drawing]');
  if(reviewButton){showDrawing({id:Number(reviewButton.dataset.cardDrawing),title:'图纸审阅'},false,Number(reviewButton.dataset.version));return;}
  const discard=e.target.closest('[data-delete-draft]');
  if(discard){
    const {pid,file,version}=dialog.querySelector('form[data-card-form="file"]').dataset;
    const targetVersion=Number(discard.dataset.deleteDraft);
    openDialog('删除草稿',`<form data-card-form="delete" data-pid="${pid}" data-file="${file}" data-version="${targetVersion}"><p>确定删除「${esc(discard.dataset.filename)}」的 ${esc(discard.dataset.edition)} 草稿吗？删除后无法恢复该版本。</p><div class="detail-actions"><button type="button" class="button" data-file-open="${file}" data-pid="${pid}" data-version="${version}">取消</button><button type="submit" class="button" name="operation" value="delete">确认删除</button></div></form>`);
    return;
  }
  const fold=e.target.closest('[data-drawing-fold]');
  if(fold){setDrawingFold(fold.dataset.drawingFold,fold.getAttribute('aria-expanded')==='true');return;}
  const open=e.target.closest('[data-file-open]');
  if(open){open.closest('.notice-card')?.remove();openCardFile(open.dataset.pid,open.dataset.fileOpen,open.dataset.version).catch(err=>showToast(err.message,true));return;}
  const add=e.target.closest('[data-file-group]');
  if(add){
    const loc=add.closest('[data-card-location]').dataset;
    const placement=add.closest('#dialog')?'detail':add.closest('[data-workspace-project]')?'workspace':'list';
    openDialog('新建图纸类型',`<form data-card-form="group" data-category="${loc.category}" data-pid="${loc.pid}" data-owner="${loc.owner}" data-placement="${placement}">${field('name','类型名称','',{required:true,attrs:'maxlength="60"'})}<button class="button primary" type="submit">创建</button></form>`);
    return;
  }
  const remove=e.target.closest('[data-delete-file-group]');
  if(remove){
    const loc=remove.closest('[data-card-location]').dataset;
    const placement=remove.closest('#dialog')?'detail':remove.closest('[data-workspace-project]')?'workspace':'list';
    const name=remove.closest('.drawing-file-group').querySelector('h4').textContent.trim();
    openDialog('删除图纸类型',`<form data-card-form="group-delete" data-pid="${loc.pid}" data-owner="${loc.owner}" data-group="${loc.group}" data-placement="${placement}"><p>删除「${esc(name)}」后，该类型的排期也会移除。已有文件的类型不能删除。</p><div class="detail-actions"><button type="button" class="button" data-action="close">取消</button><button type="submit" class="button" name="operation" value="delete-group">删除类型</button></div></form>`);
  }
});
async function planPagePatch(input,file){
  const {pid,file:id,version}=input.closest('form').dataset,uid=state.user.id;
  const path=`${fileBase(pid)}/${id}/versions/${version}/changes`;
  showToast('正在识别变更页');
  const plan=await uploadRaw(path+'/auto',file);
  if(plan.version){
    await refreshFileBoard(uid);
    if(input.isConnected&&state.user.id===uid)await openCardFile(pid,id,plan.version);
    showToast('完整图册草稿已生成');return;
  }
  if(!input.isConnected||state.user.id!==uid)return;
  const options=plan.original.map((code,i)=>option(i+1,`替换第 ${i+1} 页${code?' · '+code:''}`)).join('');
  const selectors=plan.incoming.map((code,i)=>`<label class="field"><span>变更文件第 ${i+1} 页 · ${esc(code||'图号待确认')}</span><select aria-label="第 ${i+1} 页对应位置" required>${option('','请选择对应页')}${option(0,'追加到图册末尾')}${options}</select></label>`).join('');
  openDialog('核对图纸变更',`<form data-patch-plan><p>${esc(file.name)} · 原图册 ${plan.original.length} 页</p>${selectors}<p role="alert"></p><button type="submit" class="button primary">生成完整图册草稿</button></form>`,{wide:true});
  const form=dialog.querySelector('[data-patch-plan]'),selects=[...form.querySelectorAll('select')];
  selects.forEach((s,i)=>{s.value=plan.targets[i]??'';});
  form.onsubmit=async e=>{
    e.preventDefault();const button=form.querySelector('button');if(button.disabled)return;
    const targets=selects.map(s=>Number(s.value)),replaced=targets.filter(n=>n>0);
    if(new Set(replaced).size!==replaced.length){form.querySelector('[role=alert]').textContent='两张变更页选择了同一原页，请核对。';return;}
    button.disabled=true;
    try{const saved=await uploadRaw(path+'/apply',file,{pageTargets:targets});await refreshFileBoard(uid);
      if(form.isConnected&&state.user.id===uid)await openCardFile(pid,id,saved.version);
      showToast('完整图册草稿已生成');
    }catch(err){form.querySelector('[role=alert]').textContent=err.message;button.disabled=false;}
  };
}
document.addEventListener('change',e=>{
  if(e.target.matches('[data-dfmea]')){
    const input=e.target,pid=Number(input.dataset.dfmea),uid=state.user.id,inDialog=dialog.contains(input);
    input.disabled=true;
    api(`${fileBase(pid)}/dfmea`,{method:'POST',body:{skip:input.checked}}).then(()=>refreshFileBoard(uid))
      .then(()=>{if(inDialog&&dialog.open&&state.user.id===uid)showProject(project(pid),uid);})
      .catch(err=>{input.checked=!input.checked;input.disabled=false;showToast(err.message,true);});return;
  }
  if(e.target.matches('[data-page-patch]')){const file=e.target.files[0];e.target.value='';if(file)planPagePatch(e.target,file).catch(err=>showToast(err.message,true));return;}
  const input=e.target.closest('input[data-card-upload]');if(!input)return;
  const files=Array.from(input.files);input.value='';
  uploadCardFiles(input.closest('[data-card-location]'),files,input).catch(err=>showToast(err.message,true));
});
for(const kind of ['dragover','dragleave','drop'])document.addEventListener(kind,e=>{
  if(!e.target.closest('.dispatch-file-area'))return;
  const target=e.target.closest('[data-card-location]');
  if(!Array.from(e.dataTransfer.types).includes('Files'))return;
  e.preventDefault();
  if(!target?.hasAttribute('data-card-drop')){e.dataTransfer.dropEffect='none';return;}
  if(kind==='dragover'){e.dataTransfer.dropEffect='copy';target.classList.add('drag-active');return;}
  if(kind==='dragleave'&&target.contains(e.relatedTarget))return;
  target.classList.remove('drag-active');
  if(kind==='drop')uploadCardFiles(target,Array.from(e.dataTransfer.files)).catch(err=>showToast(err.message,true));
});
function prepareCardRoute(button){
  const form=button.form;
  if(!form.reportValidity()||form.getAttribute('aria-busy')==='true')return;
  const {pid,file,version,category,group,owner}=form.dataset;
  const route=reviewRouteData(new FormData(form));
  const designer=fileFrames(pid).find(frame=>String(frame.owner)===owner);
  const groupName=group&&designer?.groups.find(g=>String(g.id)===group)?.name;
  const draft=file?cardFile(pid,file,version):null;
  const subject=[projectName(Number(pid)),fileCategoryName(category),groupName,draft?`${draft.filename} · ${draft.edition}`:'本卡片内的全部待发草稿'].filter(Boolean).join(' · ');
  const recipient=name=>form.elements[name].selectedOptions[0].textContent;
  const steps=[route.checker_id&&`标准化：${recipient('checker_id')}`,`审核：${recipient('reviewer_id')}`];
  form.querySelector('[data-route-confirmation]')?.remove();
  const panel=document.createElement('section');
  panel.dataset.routeConfirmation='';
  panel.innerHTML=`<h3>核对发送信息</h3><p>${esc(subject)}</p><p>${esc(steps.filter(Boolean).join(' → '))}</p><div class="detail-actions"><button type="button" class="button" data-back>返回修改</button><button type="button" class="button primary" data-send>确认发送</button></div>`;
  form.append(panel);
  panel.querySelector('[data-back]').onclick=()=>{panel.remove();button.focus();};
  panel.querySelector('[data-send]').onclick=()=>saveCardForm(form,'submit',route);
  panel.querySelector('[data-back]').focus();
}
for(const eventName of ['input','change'])document.addEventListener(eventName,event=>{
  if(event.target.closest('[data-review-route]'))event.target.form?.querySelector('[data-route-confirmation]')?.remove();
});
document.addEventListener('submit',e=>{
  const form=e.target.closest('form[data-card-form]');if(!form)return;
  e.preventDefault();
  if(form.querySelector('[data-prepare-route]'))return;
  saveCardForm(form,e.submitter?.value);
});
async function saveCardForm(form,op,route){
  if(form.getAttribute('aria-busy')==='true')return;
  const uid=state.user.id,values=new FormData(form),{pid,owner,file,version,group,placement}=form.dataset;
  const base=fileBase(pid);
  if(op==='return'&&!String(values.get('note')||'').trim()){showToast('请填写退回原因。',true);form.elements.note.focus();return;}
  form.setAttribute('aria-busy','true');
  try{
    let createdGroup,batchResult,submitted;
    if(form.dataset.cardForm==='group'){
      const result=await api(`${base}/groups`,{method:'POST',body:{owner:Number(owner),category:form.dataset.category,name:values.get('name')}});
      createdGroup=result.id;
      setDrawingFold(`${form.dataset.placement}-${branchKey(uid,pid,owner)}-${form.dataset.category}`,false);
    }
    else if(form.dataset.cardForm==='group-delete'){
      await api(`${base}/groups/${group}?owner=${encodeURIComponent(owner)}`,{method:'DELETE'});
    }
    else if(form.dataset.cardForm==='delete'&&op==='delete')await api(`${base}/${file}/versions/${version}`,{method:'DELETE'});
    else if(form.dataset.cardForm==='batch-submit'){
      const query=new URLSearchParams({owner:form.dataset.owner,category:form.dataset.category});
      if(form.dataset.group)query.set('group',form.dataset.group);
      batchResult=await api(`${base}/batch-submit?${query}`,{method:'POST',body:route});
    }
    else if(op==='submit')submitted=await api(`${base}/${file}/submit`,{method:'POST',body:{version:Number(version),...route}});
    else if(op==='return'||op==='approve')await api(`${base}/${file}/decision`,{method:'POST',body:{version:Number(version),decision:op,note:values.get('note')}});
    else return;
    const returnToBoard=form.isConnected&&dialog.open;
    if(returnToBoard)closeDialog();
    await refreshFileBoard(uid);
    if((createdGroup||form.dataset.cardForm==='group-delete')&&returnToBoard&&state?.user.id===uid&&!dialog.open){
      const detail=placement==='detail';
      if(detail)showProject(project(Number(pid)),Number(owner));
      const board=detail?dialog:placement==='workspace'?document.querySelector(`[data-workspace-project="${pid}"]`):document.getElementById('results-projects');
      const card=board?.querySelector(`.drawing-file-group[data-group="${createdGroup}"]`);
      if(createdGroup){card?.querySelector('h4').focus({preventScroll:true});card?.scrollIntoView({block:'nearest',inline:'nearest'});}
    }
    if(batchResult&&state?.user.id===uid){
      if(batchResult.failed.length){
        const rows=batchResult.failed.map(item=>`<li><strong>${esc(item.filename)}</strong><small class="subline">${esc(item.message)}</small></li>`).join('');
        openDialog('批量发起结果',`<p class="notice">成功发起 ${batchResult.submitted.length} / ${batchResult.total} 份。</p>${rows?`<ul class="failure-list">${rows}</ul>`:''}`,{wide:true});
      }else showToast(batchResult.submitted.length?`已发起 ${batchResult.submitted.length} 份文件流程`:'当前卡片没有可发起的草稿');
      return;
    }
    if(state?.user.id===uid)showToast(submitted?`${submitted.filename} 已送交${memberName(route.checker_id||route.reviewer_id)}${route.checker_id?'标准化':'审核'}`:({delete:'草稿已删除',approve:'已记录通过意见',return:'已退回设计人员修改','delete-group':'图纸类型已删除'})[op]||(form.dataset.cardForm==='group-delete'?'图纸类型已删除':'已创建图纸类型'));
  }catch(err){if(form.isConnected)showToast(err.message,true);}finally{form.removeAttribute('aria-busy');}
}
