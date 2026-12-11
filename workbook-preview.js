'use strict';

// Keep original Excel coordinates, including gaps left by hidden rows and columns.
class WorksheetAxis {
  constructor(first,last,standard,overrides){
    const sizes=new Map(overrides);
    this.first=first;this.last=last;
    this.offsets=new Float64Array(last-first+2);
    for(let i=first;i<=last;i++)this.offsets[i-first+1]=this.offsets[i-first]+(sizes.get(i)??standard);
    this.length=this.offsets.at(-1);
  }
  at(index){return this.offsets[Math.min(this.offsets.length-1,Math.max(0,index-this.first))];}
  visible(start,end){
    let lo=this.first,hi=this.last+1;
    while(lo<hi){const mid=Math.floor((lo+hi)/2);if(this.at(mid+1)<=start)lo=mid+1;else hi=mid;}
    const indices=[];
    for(let i=lo;i<=this.last&&this.at(i)<end;i++)if(this.at(i+1)>this.at(i))indices.push(i);
    return indices;
  }
}
function worksheetColumn(col){
  let name='';
  for(let n=col+1;n;n=Math.floor((n-1)/26))name=String.fromCharCode(65+(n-1)%26)+name;
  return name;
}
class WorkbookPreview extends HTMLElement {
  open(url,loadPrint){
    this.loadPrint=loadPrint;this.serial=0;this.scale=1;
    this.innerHTML=`<div class="sheet-bar"><select aria-label="选择工作表" data-sheets hidden></select><span class="sheet-address"></span><span class="sheet-value"></span><div class="sheet-tools"><select aria-label="表格缩放" data-zoom><option value="fit">适应宽度</option>${[50,75,100,125,150,200].map(n=>`<option value="${n/100}" ${n===100?'selected':''}>${n}%</option>`).join('')}</select><button type="button" class="button compact" data-mode>打印预览</button></div></div>
      <p role="status" class="sheet-status">正在读取工作表…</p>
      <div class="sheet-layout" hidden><div class="sheet-corner"></div><div class="sheet-columns"><div></div></div><div class="sheet-rows"><div></div></div><div class="sheet-scroll" tabindex="0" role="region" aria-label="工作表内容"><div class="sheet-plane"></div></div></div>
      <div class="card-document-preview" data-pdf-pages hidden role="region" aria-label="打印预览" tabindex="0"></div>`;
    this.viewport=this.querySelector('.sheet-scroll');this.plane=this.querySelector('.sheet-plane');
    this.status=this.querySelector('.sheet-status');this.layout=this.querySelector('.sheet-layout');
    this.tabs=this.querySelector('[data-sheets]');this.zoom=this.querySelector('[data-zoom]');
    this.tabs.onchange=()=>this.chooseSheet();this.zoom.onchange=()=>this.resize();
    this.viewport.onscroll=()=>this.schedule();
    this.plane.onclick=event=>{
      const cell=event.target.closest('[data-address]');if(!cell)return;
      this.selection=cell.dataset.address;
      this.querySelector('.sheet-address').textContent=this.selection;
      this.querySelector('.sheet-value').textContent=cell.textContent;
      this.plane.querySelector('.sheet-selected')?.classList.remove('sheet-selected');cell.classList.add('sheet-selected');
    };
    this.querySelector('[data-mode]').onclick=()=>this.switchMode();
    this.observer=new ResizeObserver(()=>this.resize());this.observer.observe(this.viewport);
    this.dialog=this.closest('dialog');this.onClose=()=>{if(!this.dialog.open)this.stop();};
    this.dialog.addEventListener('close',this.onClose);
    try{
      this.worker=new Worker('/worksheet-worker.js?v=20261202-worksheet');
      this.worker.onmessage=({data})=>this.receive(data);
      this.worker.onerror=()=>this.fail('表格组件载入失败');
      this.worker.postMessage({type:'open',url});
    }catch(error){this.fail(error.message);}
  }
  disconnectedCallback(){this.stop();}
  stop(){this.worker?.terminate();this.worker=null;this.observer?.disconnect();cancelAnimationFrame(this.frame);this.dialog?.removeEventListener('close',this.onClose);}
  fail(message){this.message=`工作表未能显示：${message}。可切换到打印预览。`;this.status.textContent=this.message;this.status.hidden=!!this.print;this.layout.hidden=true;}
  switchMode(){
    this.print=!this.print;
    this.querySelector('[data-mode]').textContent=this.print?'工作表视图':'打印预览';
    const paper=this.querySelector('[data-pdf-pages]');paper.hidden=!this.print;
    this.layout.hidden=!!this.print||!this.columns||!!this.message;
    this.status.hidden=!!this.print||!this.layout.hidden;
    this.tabs.disabled=this.zoom.disabled=!!this.print;
    if(this.print&&!this.printLoaded){this.printLoaded=true;this.loadPrint(paper);}
    if(!this.print)this.resize();
  }
  chooseSheet(){
    this.serial++;this.key='';this.columns=null;this.selection='';this.message='';
    this.querySelector('.sheet-value').textContent='';this.querySelector('.sheet-address').textContent='';
    this.layout.hidden=true;this.status.textContent='正在读取工作表…';this.status.hidden=!!this.print;
    this.plane.replaceChildren();this.worker.postMessage({type:'sheet',index:Number(this.tabs.value)});
  }
  receive(data){
    if(data.type==='error'){this.fail(data.message);return;}
    if(data.type==='book'){
      this.tabs.replaceChildren(...data.sheets.map(s=>new Option(s.name,String(s.index))));
      if(data.sheets.some(s=>s.index===data.active))this.tabs.value=String(data.active);
      this.tabs.hidden=false;this.chooseSheet();return;
    }
    if(data.type==='layout'){
      if(Number(this.tabs.value)!==data.index)return;
      const r=data.range;
      if(!r){this.status.textContent='此工作表为空';return;}
      this.columns=new WorksheetAxis(r.s.c,r.e.c,72,data.columns);this.rows=new WorksheetAxis(r.s.r,r.e.r,20,data.rows);
      this.status.hidden=true;this.layout.hidden=!!this.print;
      this.viewport.scrollTo(0,0);this.resize();return;
    }
    if(data.type==='cells'&&data.serial===this.serial)this.paint(data);
  }
  resize(){
    if(!this.columns||this.layout.hidden||!this.viewport.clientWidth)return;
    const scale=this.zoom.value==='fit'?Math.max(.25,Math.min(2,this.viewport.clientWidth/Math.max(1,this.columns.length))):Number(this.zoom.value);
    const ratio=scale/this.scale;this.scale=scale;
    const left=this.viewport.scrollLeft*ratio,top=this.viewport.scrollTop*ratio;
    this.plane.style.width=`${Math.ceil(this.columns.length*scale)}px`;this.plane.style.height=`${Math.ceil(this.rows.length*scale)}px`;
    this.layout.style.setProperty('--cell-font',`${13*scale}px`);this.viewport.scrollTo(left,top);
    this.key='';this.schedule();
  }
  schedule(){
    if(this.frame)return;
    this.frame=requestAnimationFrame(()=>{
      this.frame=0;if(!this.columns||this.layout.hidden||!this.worker)return;
      const {scrollLeft:x,scrollTop:y,clientWidth:w,clientHeight:h}=this.viewport,k=this.scale;
      this.querySelector('.sheet-columns>div').style.transform=`translateX(${-x}px)`;
      this.querySelector('.sheet-rows>div').style.transform=`translateY(${-y}px)`;
      const rows=this.rows.visible(y/k-60,(y+h)/k+60),cols=this.columns.visible(x/k-96,(x+w)/k+96);
      const key=`${rows[0]}:${rows.at(-1)}:${cols[0]}:${cols.at(-1)}:${k}`;
      if(key===this.key)return;this.key=key;
      this.worker.postMessage({type:'cells',rows,cols,serial:++this.serial});
    });
  }
  paint({rows,cols,values,merges}){
    const k=this.scale,x=this.columns,y=this.rows;
    const position=(node,left,top,width,height)=>{
      Object.assign(node.style,{left:`${left*k}px`,top:`${top*k}px`,width:`${width*k}px`,height:`${height*k}px`});
    };
    const headers=(numbers,axis,horizontal)=>numbers.map(index=>{
      const label=document.createElement('span');label.textContent=horizontal?worksheetColumn(index):index+1;
      const offset=axis.at(index)*k,size=(axis.at(index+1)-axis.at(index))*k;
      if(horizontal){label.style.left=`${offset}px`;label.style.width=`${size}px`;}
      else{label.style.top=`${offset}px`;label.style.height=`${size}px`;}return label;
    });
    this.querySelector('.sheet-columns>div').replaceChildren(...headers(cols,x,true));
    this.querySelector('.sheet-rows>div').replaceChildren(...headers(rows,y,false));
    const cells=document.createDocumentFragment();
    const cell=(r,c,endRow,endCol,value,merged)=>{
      const item=document.createElement('div');item.className='sheet-cell';item.dataset.address=worksheetColumn(c)+(r+1);
      if(value){item.textContent=value[0];item.title=value[0];if(value[1])item.style.textAlign='right';if(value[2])item.style.backgroundColor=value[2];}
      if(this.selection===item.dataset.address)item.classList.add('sheet-selected');
      if(merged)item.classList.add('sheet-merge');
      position(item,x.at(c),y.at(r),x.at(endCol+1)-x.at(c),y.at(endRow+1)-y.at(r));cells.append(item);
    };
    rows.forEach((r,i)=>cols.forEach((c,j)=>{
      if(!merges.some(m=>r>=m.s.r&&r<=m.e.r&&c>=m.s.c&&c<=m.e.c))cell(r,c,r,c,values[i][j],false);
    }));
    for(const m of merges)cell(m.s.r,m.s.c,m.e.r,m.e.c,m.cell,true);
    this.plane.replaceChildren(cells);
  }
}
customElements.define('workbook-preview',WorkbookPreview);
