'use strict';

let wbsLibrary;
function wbsExcel(){
  if(!wbsLibrary)wbsLibrary=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='/sheetjs-0.20.3.min.js';s.onload=()=>resolve(window.XLSX);s.onerror=()=>{wbsLibrary=null;reject(new Error('无法载入工作簿读取组件'));};document.head.append(s);});
  return wbsLibrary;
}
async function wbsFinish(trade,result){
  const added=result.added,updated=result.updated||[];
  const batch=wbsUnique([...added,...updated.map(row=>({...row,supplemented:true}))],'id');
  closeDialog();await wbsSync();
  if(!batch.length){showToast('没有可新增或补录的分工');return;}
  Object.assign(wbsUI,{trade,batch,onlyNew:true,matrix:0,ids:new Set()});
  const summary=[added.length?`新增 ${added.length} 项`:'',updated.length?`补录 ${new Set(updated.map(r=>r.id)).size} 项`:''].filter(Boolean).join(' · ');
  go('projects/matrix/'+batch[0].project);showToast(`已导入 · ${summary}`);
}
function wbsManual(p){
  wbsForm('添加项目 WBS',`<p>${esc(p.name)}</p><label>专业<select name="trade">${wbsTrades.map(t=>option(t,t,wbsUI.trade)).join('')}</select></label><label>WBS 编号或连续区间<input name="wbs" maxlength="500" required></label><label>产品规格<input name="product" maxlength="240"></label>`,'添加并分配',async f=>{
    const result=await api('wbs/import',{method:'POST',body:{trade:f.trade,rows:[{name:p.name,code:p.code,wbs:f.wbs,product:f.product,confirmed:true}]}});
    if(result.rows[0].issue)throw new Error(result.rows[0].issue);await wbsFinish(f.trade,result);
  });
}
function wbsImportDialog(){
  openDialog('导入计划表','<div class="wb-import"><label>Excel 工作簿<input type="file" accept=".xlsx,.xlsm,.xls" data-wb-book></label><div data-wb-config></div><p role="alert" class="wb-error"></p></div>',{wide:true});
  const box=dialog.querySelector('.wb-import'),config=box.querySelector('[data-wb-config]'),error=box.querySelector('.wb-error');
  let X,book,sheet,sheetName,trade=wbsUI.trade,head=1,mapping={},prefix=true,rows=[],preview=null,choices=new Map(),selection=new Map(),busy=false,previewQuery='';
  const definitions=[['name','项目名称',/^项目(名称|名)$/],['code','项目编号',/^项目(编号|号|编码)$/],['wbs','WBS 编号',/^wbs(号|编号|编码|元素号)?$/i],['product','产品规格',/^(品名|产品名称|产品规格)$/],['designer','负责人',/^(姓名|设计人|设计人员|负责人)$/]];
  const dateAliases={purchase:/^预请购时间$/,bom:/^BOM搭建时间$/i,output:/^下发箱单时间$/};
  const nodeDefs=assignmentProgressCategories.map(([k,l])=>[k,l+' · 完成日期',dateAliases[k]||new RegExp('^'+l+'(时间|日期)?$')]);
  function cell(r,c,withMerges=false){
    if(c==null||c==='')return null;
    let row=r,col=+c;
    if(withMerges){const m=(sheet['!merges']||[]).find(m=>m.s.c===col&&m.e.c===col&&m.s.r<=row&&m.e.r>=row);if(m)row=m.s.r;}
    return sheet['!data']?.[row]?.[col]||null;
  }
  const value=(r,c)=>String(cell(r,c,true)?.w??cell(r,c,true)?.v??'').trim();
  function dateValue(c){
    if(!c || c.v==null || !String(c.v).trim() || ['/','—','-'].includes(String(c.v).trim()))return '';
    const serial=typeof c.v==='number'||/^\d{5}$/.test(String(c.v).trim());
    if(serial){const d=X.SSF.parse_date_code(Number(c.v),{date1904:!!book.Workbook?.WBProps?.date1904});if(d&&d.y>=1900)return `${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}`;}
    const text=String(c.v).trim(),m=/^(\d{4})[-年/.](\d{1,2})[-月/.](\d{1,2})日?$/.exec(text);
    return m?`${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`:text;
  }
  function columnNames(){
    const header=sheet['!data']?.[head-1]||[],next=sheet['!data']?.[head]||[];
    const hasSecond=next.some(c=>/^(GA图|结构详图|辅控详图|框架|底座)$/.test(String(c?.v||'').trim()));
    return Array.from({length:Math.max(header.length,hasSecond?next.length:0)},(_,i)=>{
      const name=String((hasSecond?next[i]?.v:undefined)??header[i]?.v??'').trim();return {i,name};
    }).filter(c=>c.name && !/^\d+$/.test(c.name));
  }
  function defaults(){
    const cols=columnNames();mapping={};for(const [k,,re] of [...definitions,...nodeDefs]){const hits=cols.filter(c=>re.test(c.name.replace(/\s/g,'')));if(hits.length===1)mapping[k]=String(hits[0].i);}
  }
  function setSheet(n){sheetName=n;sheet=book.Sheets[n];const idx=(sheet['!data']||[]).slice(0,40).findIndex(r=>r?.some(c=>/WBS/i.test(c?.v)));head=idx<0?1:idx+1;defaults();choices.clear();selection.clear();preview=null;}
  function paint(){
    const cols=columnNames(),fields=defs=>defs.map(([k,label])=>`<label>${esc(label)}<select data-map="${k}">${option('','跳过 / 未匹配',mapping[k])+cols.map(c=>option(c.i,X.utils.encode_col(c.i)+' · '+c.name,mapping[k])).join('')}</select></label>`).join('');
    config.innerHTML=`<div class="wb-map"><label>工作表<select data-sheet>${book.SheetNames.filter(n=>!book.Workbook?.Sheets?.[book.SheetNames.indexOf(n)]?.Hidden).map(n=>option(n,n,sheetName)).join('')}</select></label><label>专业<select data-trade>${wbsTrades.map(t=>option(t,t,trade)).join('')}</select></label><label>表头行<input data-header type="number" min="1" max="500" value="${head}"></label></div><fieldset><legend>项目信息</legend><div class="wb-map">${fields(definitions)}</div><label class="wb-check"><input data-prefix type="checkbox" ${prefix?'checked':''}> 无项目编号时，采用 WBS 第一个点前的编号，预览后确认</label></fieldset><details><summary>交付节点日期映射</summary><div class="wb-map">${fields(nodeDefs)}</div></details><button type="button" class="button" data-preview>筛选并预览</button><div data-wb-preview></div>`;
  }
  function collect(){
    if(mapping.name==null||mapping.name===''||mapping.wbs==null||mapping.wbs==='')throw new Error('请映射项目名称及 WBS 编号列。');
    const out=[];
    for(let i=head;i<(sheet['!data']?.length||0);i++){
      const name=value(i,mapping.name),wbs=value(i,mapping.wbs).normalize('NFKC');if(!name&&!wbs)continue;
      const code=value(i,mapping.code)||(prefix?/^([A-Z0-9][A-Z0-9_-]*)\s*\./i.exec(wbs)?.[1]||'':'');
      const dates={};for(const [k] of nodeDefs){const val=dateValue(cell(i,mapping[k],true));if(val)dates[k]=val;}
      const row={name,code,wbs,dates,product:value(i,mapping.product),designer:value(i,mapping.designer),source:i+1};
      out.push({...row,...(choices.get(i+1)||{})});
    }
    if(!out.length)throw new Error('所选列中没有项目数据。');return out;
  }
  function projectOptions(query='',selected=''){
    const q=String(query||'').normalize('NFKC').trim().toLocaleLowerCase();
    const list=state.projects.filter(p=>p.status==='active'&&!p.review_only)
      .sort((a,b)=>a.name.localeCompare(b.name,'zh-Hans-CN'))
      .filter(p=>!q||`${p.code} ${p.name}`.normalize('NFKC').toLocaleLowerCase().includes(q)||String(p.id)===String(selected));
    return list.map(p=>option(p.id,`${p.name} · ${p.code}`,selected)).join('');
  }
  function isImportable(row){return !row.issue&&!!(row.new_items||row.new_trade||row.supplemented);}
  function renderPreview(){
    const names=wbsNames(); const list=preview.rows;
    config.querySelector('[data-wb-preview]').innerHTML=`<div class="wb-import-count"><b>新增分工 ${preview.count}</b><span>补录分工 ${preview.updated_count}</span><span>新项目 ${list.reduce((n,r)=>n+r.new_project,0)}</span><span>新 WBS ${list.reduce((n,r)=>n+r.new_items,0)}</span><span>补专业 ${list.reduce((n,r)=>n+r.new_trade,0)}</span><span>已存在 ${list.reduce((n,r)=>n+r.duplicate,0)}</span><span>待确认 ${list.filter(r=>r.issue).length}</span></div><div class="wb-preview-filter"><label>筛选项目<input type="search" data-preview-filter value="${esc(previewQuery)}" placeholder="项目名称、编号或 WBS"></label><small data-preview-match-count></small></div><div class="wb-preview-rows">${list.map(r=>{
      const row=rows[r.index],importable=isImportable(r),include=selection.get(row.source)!==false;
      const search=[row.name,row.code,r.project_code,row.wbs,row.designer].join(' ').normalize('NFKC').toLocaleLowerCase();
      const status=[r.new_project?'新项目':'',r.new_trade?`新增${trade}分工`:'',r.new_items?`新增 ${r.new_items} 个项目 WBS`:'',r.supplemented?`补录 ${r.supplemented} 项${trade}分工`:'',r.duplicate&&!r.supplemented?`${r.duplicate} 项已存在`:''].filter(Boolean).join(' · ');
      const matched=r.project_code&&r.project_code!==row.code?`<small>关联项目 · ${esc(r.project_code)}</small>`:'';
      return `<div data-preview-row data-search="${esc(search)}"><label><input type="checkbox" data-include="${row.source}" ${importable&&include?'checked':''} ${importable?'':'disabled'}><span><b>${esc(row.name||'未填项目名称')}</b><small>第 ${row.source} 行 · ${esc(row.wbs||'缺 WBS')} · ${esc(row.code||'未填项目编号')}</small>${matched}${row.designer?`<small>计划负责人 · ${esc(row.designer)}</small>`:''}</span></label><span>${esc(r.issue||status)}</span>${r.issue?`<button class="text-button" type="button" data-resolve="${r.index}">核对</button>`:''}${r.changes.length?`<details><summary>${r.changes.length} 项差异 · 保留现值</summary>${r.changes.map(([code,k,a,b])=>`<p>${esc(code)} · ${esc(names[k]||k)} · ${esc(a||'未设')} / 表内 ${esc(b)}</p>`).join('')}${r.project&&project(r.project)?`<a href="#projects/matrix/${r.project}" data-wb-open-matrix>打开分配矩阵</a>`:''}</details>`:''}</div>`;
    }).join('')}</div><footer><button type="button" class="button primary" data-commit ${preview.count||preview.updated_count?'':'disabled'}>导入所选分工</button></footer>`;
    filterPreview(previewQuery);
  }
  function filterPreview(value){
    previewQuery=String(value||'');
    const q=previewQuery.normalize('NFKC').trim().toLocaleLowerCase(),items=[...config.querySelectorAll('[data-preview-row]')];let visible=0;
    for(const item of items){item.hidden=!!q&&!item.dataset.search.includes(q);if(!item.hidden)visible++;}
    const count=config.querySelector('[data-preview-match-count]');if(count)count.textContent=`显示 ${visible} / ${items.length} 行`;
  }
  async function preflight(){rows=collect();preview=await api('wbs/preview',{method:'POST',body:{rows,trade}});renderPreview();}
  box.onchange=async e=>{
    const t=e.target;error.textContent='';try{
      if(t.hasAttribute('data-wb-book')){
        const file=t.files[0];if(!file)return;config.innerHTML='正在读取工作簿…';if(file.size>40*1024*1024)throw new Error('文件超过 40 MB，请按工作表拆分。');
        X=await wbsExcel(); book=X.read(await file.arrayBuffer(),{type:'array',dense:true,cellHTML:false});
        const sheetNames=book.SheetNames.filter((n,i)=>!book.Workbook?.Sheets?.[i]?.Hidden);if(!sheetNames.length)throw new Error('没有可见工作表。');
        if(file.name.includes('电气'))trade=wbsTrades[1];else if(file.name.includes('机械'))trade=wbsTrades[0];setSheet(sheetNames[0]);paint();return;
      }
      if(t.hasAttribute('data-include')){selection.set(+t.dataset.include,t.checked);return;}
      if(t.hasAttribute('data-sheet'))setSheet(t.value);
      else if(t.hasAttribute('data-header')){head=Math.max(1,Math.min(500,Number(t.value)||1));defaults();}
      else if(t.hasAttribute('data-trade'))trade=t.value;
      else if(t.hasAttribute('data-map'))mapping[t.dataset.map]=t.value;
      else if(t.hasAttribute('data-prefix'))prefix=t.checked;
      else return;
      const keepDateFields=t.closest('details')?.open;choices.clear();selection.clear();preview=null;paint();
      if(keepDateFields)config.querySelector('details').open=true;
    }catch(err){error.textContent=err.message; if(t.hasAttribute('data-wb-book'))config.innerHTML='';}
  };
  box.oninput=e=>{
    const t=e.target;
    if(t.hasAttribute('data-preview-filter')){filterPreview(t.value);return;}
    if(t.hasAttribute('data-project-query')){
      const group=t.closest('.wb-resolution'),select=group?.querySelector('[data-known]');if(!select)return;
      const selected=select.value;select.innerHTML=`<option value="">选择已有项目</option>${projectOptions(t.value,selected)}`;select.value=selected;
    }
  };
  box.onclick=async e=>{
    const t=e.target.closest('button,a');if(!t||busy)return;error.textContent='';
    try{
      busy=true;
      if(t.hasAttribute('data-preview')){t.disabled=true;await preflight();}
      else if(t.hasAttribute('data-wb-open-matrix'))closeDialog();
      else if(t.hasAttribute('data-resolve')){
        const i=+t.dataset.resolve,row=rows[i];t.parentNode.insertAdjacentHTML('beforeend',`<div class="wb-resolution"><label>筛选已有项目<input type="search" data-project-query placeholder="项目名称或编号"></label><label>关联已有项目<select aria-label="关联已有项目" data-known><option value="">选择已有项目</option>${projectOptions()}</select></label><label>项目编号<input data-code value="${esc(row.code)}"></label><label>项目名称<input data-name value="${esc(row.name)}"></label><label>WBS<input data-number value="${esc(row.wbs)}"></label><label class="wb-check"><input type="checkbox" data-group> 将匹配应用到同名项目行</label><button type="button" class="button" data-confirm="${i}">确认匹配并复核</button></div>`);t.hidden=true;
        const group=t.parentNode.querySelector('.wb-resolution');
        const number=group.querySelector('[data-number]');
        number.parentNode.insertAdjacentHTML('afterend','<label hidden data-known-wbs-field>添加项目 WBS<select data-known-wbs></select></label>');
        for(const [key,original] of Object.entries(row.dates))group.querySelector('[data-confirm]').insertAdjacentHTML('beforebegin',`<label>${esc(wbsNames()[key])} · 原值 ${esc(original)}<input type="date" data-correct-date="${key}" value="${/^\d{4}-\d\d-\d\d$/.test(original)?esc(original):''}"></label>`);
        const knownWbs=group.querySelector('[data-known-wbs]');
        group.querySelector('[data-known]').onchange=event=>{
          const p=project(+event.target.value);
          if(p){group.querySelector('[data-code]').value=p.code;group.querySelector('[data-name]').value=p.name;}
          const items=wbsUnique(p?.wbs?.rows||[],'item_id');
          knownWbs.parentNode.hidden=!items.length;
          knownWbs.innerHTML='<option value="">选择现有 WBS</option>'+items.map(({code})=>option(code,code)).join('');
        };
        knownWbs.onchange=()=>{
          if(knownWbs.value&&!number.value.split(/[,、;\n]+/).map(x=>x.trim()).includes(knownWbs.value)){
            number.value=[number.value.trim(),knownWbs.value].filter(Boolean).join('、');
          }
          knownWbs.value='';
        };
      }else if(t.hasAttribute('data-confirm')){
        const i=+t.dataset.confirm,g=t.closest('.wb-resolution'),match={name:g.querySelector('[data-name]').value.trim(),code:g.querySelector('[data-code]').value.trim(),confirmed:true};
        for(const row of rows)if(row===rows[i]||(g.querySelector('[data-group]').checked&&row.name===rows[i].name))choices.set(row.source,{...choices.get(row.source),...match});
        const dates=Object.fromEntries([...g.querySelectorAll('[data-correct-date]')].filter(x=>x.value).map(x=>[x.dataset.correctDate,x.value]));
        choices.set(rows[i].source,{...choices.get(rows[i].source),wbs:g.querySelector('[data-number]').value.trim(),dates});await preflight();
      }else if(t.hasAttribute('data-commit')){
        const selected=preview.rows.filter(r=>isImportable(r)&&selection.get(rows[r.index].source)!==false).map(r=>rows[r.index]);
        if(!selected.length)throw new Error('请勾选要导入的分工。');t.disabled=true;
        const result=await api('wbs/import',{method:'POST',body:{trade,rows:selected,require_clean:true}});
        await wbsFinish(trade,result);
      }
    }catch(err){error.textContent=err.message;}finally{busy=false;if(t.isConnected)t.disabled=false;}
  };
}
