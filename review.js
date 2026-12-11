'use strict';
(() => {
  const $=id=>document.getElementById(id), sheet=$('sheet'), stage=$('stage'), ctx=sheet.getContext('2d');
  const query=new URL(location.href).searchParams, embedded=parent!==window, side=embedded&&query.get('pane')==='1';
  let id=Number(query.get('id')), version=Number(query.get('v'));
  const versionUrl=(i,v)=>`/api/drawings/${i}/versions/${v}`;
  const stageNames={historical:'历史版本',draft:'草稿',checking:'待标准化',reviewing:'待审核',approving:'待批准',awaiting_stamp:'待盖章',returned:'待修改',stamped:'等待受控下发'};
  const stageLabel=d=>d.historical?'历史版本':d.controlled?'已受控盖章':stageNames[d.stage]||'';
  let base=versionUrl(id,version);
  document.documentElement.classList.toggle('side-pane',side);
  let page=Number(query.get('page'))||1, data, image, mine=[], fixed=[], revision=0, undo=[], redo=[];
  const reader=$('reading');
  let reading=false, readingPage=page, pageObserver=null, scrollFrame=0;
  const visiblePage=()=>reading?readingPage:page;
  let catalogSheets=[],edition=null,changedPages=[],onlyChanges=false;
  function adjacent(delta){
    if(!onlyChanges)return visiblePage()+delta;
    return delta>0?changedPages.find(n=>n>visiblePage()):[...changedPages].reverse().find(n=>n<visiblePage());
  }
  const systemTheme=matchMedia('(prefers-color-scheme: dark)');
  function reviewAppearance(){
    let mode='system', material=50;
    if(data?.actor){
      const key=`engineering.appearance.${data.actor}`;
      try{
        mode=localStorage.getItem(key)||'dark';const saved=localStorage.getItem(key+'.material');
        if(saved && /^\d{1,3}$/.test(saved)) material=Math.min(100,Number(saved));
      }catch{/* Use system appearance. */}
    }
    document.documentElement.dataset.theme=mode==='system'?(systemTheme.matches?'dark':'light'):mode;
    document.documentElement.dataset.material=material===100?'opaque':'glass';
    document.documentElement.style.setProperty('--review-alpha',String(.55+.0045*material));
  }
  reviewAppearance();systemTheme.addEventListener('change',reviewAppearance);window.addEventListener('storage',reviewAppearance);
  let movableIndex=-1, hoverPoint=null;
  let tool='pen', zoom=1, fit='width', gesture=null, dirty=false, saving=null, timer, loading=false, failed=false, changed=0, epoch=0;
  const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('desk-review'):null;
  const clamp=n=>Math.min(1,Math.max(0,n)), copy=a=>JSON.parse(JSON.stringify(a));
  const msg=(s,bad=false)=>{$('message').textContent=s;$('message').classList.toggle('error',bad);};
  function button(box,key,label,icon,fn){
    const b=document.createElement('button');b.type='button';b.id='r-'+key;b.title=label;b.setAttribute('aria-label',label);
    b.innerHTML=`<svg aria-hidden="true"><use href="/review-icons.svg#${icon}"/></svg>`;
    b.onclick=()=>Promise.resolve().then(fn).catch(e=>msg(e.message,true));$(box).append(b);return b;
  }
  const tools=[['hand','平移','Hand'],['select','移动标记','MousePointer2'],['pen','画笔','Pencil'],['highlight','荧光笔','Highlighter'],['rect','矩形','RectangleHorizontal'],['ellipse','椭圆','Circle'],['line','直线','Minus'],['arrow','箭头','ArrowUpRight'],['text','文字','Type'],['number','序号','ListOrdered'],['mosaic','马赛克','Grid2X2'],['blur','模糊','Blend'],['eraser','删除标记','Eraser']];
  function controls(){
    const edit=Boolean(data?.editable&&!loading&&!reading);
    $('toolbar').hidden=reading;
    const mode=$('r-continuous');
    mode.hidden=side||!(data?.pages>1);mode.disabled=loading||comparisons.size>0;
    mode.setAttribute('aria-pressed',String(reading));
    mode.title=mode.ariaLabel=reading?'打开当前页':'连续阅读';
    for(const [key] of tools){const b=$('r-'+key);b.hidden=key!=='hand'&&!edit;b.setAttribute('aria-pressed',String(tool===key));}
    $('history-tools').hidden=$('style-tools').hidden=!edit;
    $('r-undo').disabled=!undo.length;$('r-redo').disabled=!redo.length;$('r-save').disabled=!dirty||Boolean(saving);
    $('r-prev').disabled=loading||!(adjacent(-1)>=1);$('r-next').disabled=loading||!(adjacent(1)<=(data?.pages||1));
    $('changed-only').disabled=loading||comparisons.size>0;
    updateCursor();
  }
  for(const [key,label,i] of tools)button('drawing-tools',key,label,i,()=>{movableIndex=-1;tool=key;controls();});
  for(const key of ['color','width']) $(key).addEventListener('change',()=>{movableIndex=-1;updateCursor();});
  button('history-tools','undo','撤销','Undo2',()=>history(false));button('history-tools','redo','重做','Redo2',()=>history(true));
  button('history-tools','save','保存批注','Save',()=>flush());
  button('view-actions','continuous','连续阅读','ListOrdered',()=>reading?editPage(readingPage):startReading());
  button('view-actions','out','缩小','ZoomOut',()=>resize(zoom/1.25));button('view-actions','in','放大','ZoomIn',()=>resize(zoom*1.25));
  button('view-actions','width','适应宽度','Maximize',()=>{fit='width';resize(1);});button('view-actions','fit','整页显示','Scan',()=>{fit='page';resize(1);});
  async function fullscreen(){
    if(document.fullscreenElement)return document.exitFullscreen();
    try{await document.documentElement.requestFullscreen();}catch{if(embedded)parent.postMessage({deskReview:'expand'},location.origin);else msg('请使用窗口最大化或 F11 全屏');}
  }
  button('view-actions','full','全屏审阅','Expand',()=>side?parent.fullReview():fullscreen());
  window.fullReview=fullscreen;
  async function openSheetWindow(target,pageNumber){
    const bridge=parent.pywebview?.api;
    let popup;
    try{
      if(!bridge?.open_review){
        // Reserve the window during the click, before a pending annotation save can consume user activation.
        popup=window.open('about:blank','_blank','popup,width=1320,height=840');
        if(!popup)throw new Error('浏览器已拦截新窗口，请允许此工作台打开弹出窗口。');
        popup.opener=null;
      }
      if(!await window.flushReview()){
        popup?.close();msg('请先完成并保存当前批注，再打开新窗口。',true);return;
      }
      if(popup){
        if(!popup.closed)popup.location.replace(`/review?id=${target.id}&v=${target.version}&page=${pageNumber}`);
      }else if(!await bridge.open_review(target.id,target.version,pageNumber)){
        throw new Error('未能打开审图窗口，请重试。');
      }
    }catch(error){popup?.close();msg(error.message||'审图窗口打开失败',true);}
  }
  const pop=button('view-actions','pop','新窗口打开 PDF','ExternalLink',()=>openSheetWindow({id,version},visiblePage()));
  pop.hidden=side;
  button('view-actions','reload','重新载入本页','RefreshCw',async()=>{
    if(saving)await saving;
    if(dirty&&!confirm('放弃本窗口尚未保存的修改，重新载入服务器版本？'))return;
    const continuous=reading;
    if(continuous)await editPage(readingPage);else await load(page,true);
    if(continuous&&!reading)await startReading();
  });
  const step=delta=>reading?scrollToPage(adjacent(delta)):load(adjacent(delta));
  button('paging','prev','上一页','ChevronLeft',()=>step(-1));const counter=document.createElement('span');$('paging').append(counter);button('paging','next','下一页','ChevronRight',()=>step(1));
  if(side){
    $('r-prev').hidden=$('r-next').hidden=true;
    const close=document.createElement('button');close.id='compare-close';close.textContent='移出对比';
    close.onclick=()=>parent.removeReviewPane(window);$('view-actions').append(close);
  }
  function resize(z=zoom){
    zoom=Math.min(6,Math.max(.25,z));if(!image)return;
    if(reading){
      const width=Math.max(100,reader.clientWidth-24), height=Math.max(70,reader.clientHeight-48);
      reader.style.setProperty('--page-width',`${width*zoom}px`);
      reader.style.setProperty('--page-height',fit==='page'?`${height*zoom}px`:'100000px');
      $('scale').textContent=`${Math.round(zoom*100)}%`;return;
    }
    const w=Math.max(100,stage.clientWidth-26), h=Math.max(70,stage.clientHeight-26);
    const scale=(fit==='page'?Math.min(w/sheet.width,h/sheet.height):w/sheet.width)*zoom;
    sheet.style.width=`${Math.round(sheet.width*scale)}px`;$('scale').textContent=`${Math.round(scale*100)}%`;
  }
  new ResizeObserver(()=>resize()).observe(stage);
  new ResizeObserver(()=>{if(reading)resize();}).observe(reader);
  sheet.addEventListener('wheel',event=>{
    if(!event.ctrlKey||!event.deltaY)return;
    event.preventDefault();
    if(!image||loading||gesture)return;

    const [anchorX,anchorY]=position(event);
    const unit=event.deltaMode===WheelEvent.DOM_DELTA_LINE?16:
      event.deltaMode===WheelEvent.DOM_DELTA_PAGE?stage.clientHeight:1;
    const steps=Math.max(-3,Math.min(3,-event.deltaY*unit/100));
    const previousWidth=stage.clientWidth,previousHeight=stage.clientHeight;
    resize(zoom*1.25**steps);
    // A newly visible scrollbar can change the available fit width or height.
    if(stage.clientWidth!==previousWidth||stage.clientHeight!==previousHeight)resize();
    const bounds=sheet.getBoundingClientRect();
    stage.scrollBy(bounds.left+anchorX*bounds.width-event.clientX,
                   bounds.top+anchorY*bounds.height-event.clientY);
    hoverPoint=position(event);
    updateCursor();
  },{passive:false});
  async function request(url,options={}){const r=await fetch(url,{cache:'no-store',...options});const obj=await r.json().catch(()=>({}));if(!r.ok)throw new Error(obj.error||`请求失败 (${r.status})`);return obj;}
  async function load(n,discard=false,target={id,version}){
    if(loading||gesture||$('word').open)return false;
    const peer=comparisons.get(sheetKey(target,n));
    if(peer){focusPane(peer);return false;}
    loading=true;const seq=++epoch;controls();
    try{
      if(!discard&&!await flush())return false;
      msg('载入中…');const nextBase=versionUrl(target.id,target.version);
      const d=await request(`${nextBase}/markups/${n}`), img=new Image();
      img.src=`${nextBase}/pages/${n}?${d.controlled?'controlled=1&':''}stage=${encodeURIComponent(d.stage)}`;await img.decode();
      if(seq!==epoch)return false;
      id=target.id;version=target.version;base=nextBase;
      page=n;data=d;reviewAppearance();image=img;sheet.width=img.naturalWidth;sheet.height=img.naturalHeight;sheet.hidden=false;
      const own=d.layers.find(l=>d.editable&&l.actor_id===d.actor&&l.stage===d.stage);
      fixed=d.layers.filter(l=>l!==own).flatMap(l=>l.marks);mine=own?.marks||[];revision=own?.revision||0;
      dirty=failed=false;undo=[];redo=[];gesture=null;movableIndex=-1;hoverPoint=null;if(!d.editable)tool='hand';
      const selected=catalogSheets.find(s=>s.id===id&&s.version===version)?.edition;
      document.title=`${d.title} · 图纸审阅`;$('title').textContent=d.title;$('code').textContent=[d.code,selected?.label||d.edition].filter(Boolean).join('  /  ');$('permission').textContent=d.editable?'可批注':'只读';
      $('workflow-stage').textContent=stageLabel(d);
      counter.textContent=`${n} / ${d.pages}`;stage.scrollTo(0,0);resize();draw();msg(d.layers.length?'已载入批注':'');
      const u=new URL(location.href);u.searchParams.set('id',id);u.searchParams.set('v',version);u.searchParams.set('page',n);window.history.replaceState(null,'',u);
      if(!side){highlightThumbs(true);if(embedded)parent.postMessage({deskReview:'selected',id,version,title:d.title},location.origin);}
      return true;
    }catch(e){msg(e.message||'图纸加载失败',true);return false;}finally{loading=false;controls();}
  }
  function history(forward){if(!data?.editable||loading||gesture)return;const from=forward?redo:undo,to=forward?undo:redo;if(!from.length)return;to.push(mine);mine=from.pop();movableIndex=-1;touch();}
  function commit(next,active=-1){if(next.length>200||new Blob([JSON.stringify(next)]).size>2000000){msg('本页标记已达上限，请先删减部分笔迹',true);draw();return;}undo.push(mine);if(undo.length>40)undo.shift();redo=[];mine=next;movableIndex=active;touch();}
  function addMark(mark){commit([...mine,mark],mine.length);}
  function touch(){dirty=true;changed++;draw();controls();if(!failed){msg('待保存');clearTimeout(timer);timer=setTimeout(flush,350);}}
  async function flush(){
    clearTimeout(timer);if(saving)return saving;if(!dirty)return true;
    saving=(async()=>{try{
      while(dirty){const generation=changed;msg('保存中…');
        const response=await request(`${base}/markups/${page}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision,stage:data.stage,marks:mine})});
        revision=response.revision;dirty=generation!==changed;channel?.postMessage({id,version,page});
      }failed=false;msg('批注已保存');return true;
    }catch(e){failed=true;msg(e.message,true);return false;}finally{saving=null;controls();}})();controls();return saving;
  }
  const unfinished=()=>Boolean(gesture?.mark)||$('word').open;
  const comparisons=new Map(), thumbs=new Map();
  const sheetKey=(d,n)=>`${d.id}/${d.version}/${n}`;
  const peerWindows=()=>Array.from(comparisons.values(),el=>el.querySelector('iframe').contentWindow);
  window.flushReview=async()=>!unfinished()&&await flush()&&(await Promise.all(peerWindows().map(w=>w.flushReview?.()??true))).every(Boolean);
  window.reviewDirty=()=>dirty||Boolean(saving)||unfinished()||peerWindows().some(w=>w.reviewDirty?.());
  function focusPane(pane){pane.scrollIntoView({block:'nearest',inline:'nearest'});pane.querySelector('iframe').focus();}
  window.removeReviewPane=async child=>{
    for(const [key,pane] of comparisons){
      if(pane.querySelector('iframe').contentWindow!==child)continue;
      if(child.reviewDirty?.()&&(!await child.flushReview()||child.reviewDirty()))return;
      comparisons.delete(key);thumbs.get(key)?.classList.remove('in-compare');pane.remove();$('panes').classList.toggle('comparing',comparisons.size>0);
      controls();highlightThumbs(false);thumbs.get(key)?.focus({preventScroll:true});return;
    }
  };
  async function addCompare(d,n){
    if(loading)return;
    if(reading&&!await editPage(readingPage))return;
    const key=sheetKey(d,n);if(key===sheetKey({id,version},page))return;
    if(comparisons.has(key))return focusPane(comparisons.get(key));
    const pane=document.createElement('section'),frame=document.createElement('iframe');
    pane.className='review-pane compare-pane';frame.title=`对比 · ${d.code} · 第 ${n} 页`;
    frame.allowFullscreen=true;frame.src=`/review?id=${d.id}&v=${d.version}&page=${n}&pane=1`;
    pane.append(frame);comparisons.set(key,pane);$('panes').classList.add('comparing');$('panes').append(pane);
    controls();thumbs.get(key)?.classList.add('in-compare');highlightThumbs(false);focusPane(pane);
  }
  let currentThumb=null,menuTarget=null;
  function highlightThumbs(scroll){
    currentThumb?.removeAttribute('aria-current');currentThumb=thumbs.get(sheetKey({id,version},visiblePage()));
    currentThumb?.setAttribute('aria-current','true');
    if(scroll&&currentThumb){const rail=$('thumb-list'),item=currentThumb.parentElement;
      const dx=item.getBoundingClientRect().left-rail.getBoundingClientRect().left;
      if(dx<0||dx+item.offsetWidth>rail.clientWidth)rail.scrollLeft+=dx-(rail.clientWidth-item.offsetWidth)/2;
    }
  }
  function hideMenu(){ $('thumb-menu').hidden=true;menuTarget=null; }
  function showMenu(d,n,x,y){
    const menu=$('thumb-menu'),add=$('compare-add');menuTarget={d,n};menu.hidden=false;
    add.disabled=loading||sheetKey(d,n)===sheetKey({id,version},visiblePage())||comparisons.has(sheetKey(d,n));
    menu.style.left=`${Math.max(0,Math.min(x,innerWidth-menu.offsetWidth))}px`;menu.style.top=`${Math.max(0,Math.min(y,innerHeight-menu.offsetHeight))}px`;$('thumb-open').focus({preventScroll:true});
  }
  $('thumb-open').onclick=()=>{
    const target=menuTarget;hideMenu();
    if(target)openSheetWindow(target.d,target.n);
  };
  $('compare-add').onclick=()=>{if(menuTarget)addCompare(menuTarget.d,menuTarget.n);hideMenu();};
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('#thumb-menu'))hideMenu();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&menuTarget){thumbs.get(sheetKey(menuTarget.d,menuTarget.n))?.focus();hideMenu();}});
  window.addEventListener('blur',hideMenu);
  const rail=$('thumb-list');rail.addEventListener('scroll',hideMenu,{passive:true});
  rail.addEventListener('wheel',e=>{if(!e.ctrlKey&&!e.shiftKey&&Math.abs(e.deltaY)>Math.abs(e.deltaX)&&rail.scrollWidth>rail.clientWidth){e.preventDefault();rail.scrollLeft+=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?rail.clientWidth:1);}}, {passive:false});
  function buildStrip(sheets){
    if(sheets.reduce((sum,d)=>sum+d.pages,0)<2){rail.replaceChildren();thumbs.clear();$('filmstrip').hidden=true;return;}
    const previousScroll=rail.scrollLeft, first=!thumbs.size;thumbs.clear();hideMenu();
    const fragment=document.createDocumentFragment();
    for(const d of sheets)for(let n=1;n<=d.pages;n++){
      const pageEdition=d.edition?.pages?.[n-1];if(onlyChanges&&!pageEdition?.changed)continue;
      const item=document.createElement('div'),b=document.createElement('button'),img=document.createElement('img'),label=document.createElement('span'),more=document.createElement('button');
      const status=document.createElement('small');status.textContent=stageLabel(d);
      item.className='thumb-item';b.className='thumb';b.title=`${d.code} · ${d.title} · ${pageEdition?.label||d.edition?.label||`V${d.version}`} · 第 ${n} 页 · ${status.textContent}`;
      if(pageEdition)status.textContent=`${pageEdition.label} · ${pageEdition.changed?'变更':'沿用'}`;
      img.alt='';img.loading='lazy';img.decoding='async';img.src=`${versionUrl(d.id,d.version)}/pages/${n}?thumb=1${d.controlled?'&controlled=1':''}`;
      label.textContent=`${d.code} · ${n}/${d.pages}`;b.append(img,label,status);b.setAttribute('aria-label',b.title);
      b.onclick=()=>{hideMenu();if(loading)return;if(reading){if(d.id===id&&d.version===version)scrollToPage(n);else editPage(n,d);return;}if(sheetKey(d,n)!==sheetKey({id,version},page))load(n,false,d);else $('primary-pane').scrollIntoView({block:'nearest',inline:'nearest'});};
      b.oncontextmenu=e=>{e.preventDefault();showMenu(d,n,e.clientX,e.clientY);};
      more.className='thumb-more';more.textContent='⋯';more.title='图纸操作';more.setAttribute('aria-label',`${b.title} 图纸操作`);
      more.onclick=()=>{const r=more.getBoundingClientRect();showMenu(d,n,r.left,r.bottom);};
      const key=sheetKey(d,n);b.classList.toggle('in-compare',comparisons.has(key));
      thumbs.set(key,b);item.append(b,more);fragment.append(item);
    }
    rail.replaceChildren(fragment);$('filmstrip').hidden=false;rail.scrollLeft=previousScroll;highlightThumbs(first);
  }
  window.addEventListener('beforeunload',e=>{if(window.reviewDirty()){e.preventDefault();e.returnValue='';}});
  channel?.addEventListener('message',e=>{
    if(e.data?.id!==id||e.data.version!==version)return;
    if(reading){const item=reader.children[e.data.page-1];if(item?.firstElementChild.querySelector('canvas'))renderReadingPage(item);}
    else if(e.data.page===page&&!dirty&&!saving&&!gesture&&!$('word').open)load(page);
  });
  const position=e=>{const r=sheet.getBoundingClientRect();return [+(clamp((e.clientX-r.left)/r.width)).toFixed(5),+(clamp((e.clientY-r.top)/r.height)).toFixed(5)];};
  const pixels=(m,canvas=sheet)=>m.points.map(([x,y])=>[x*canvas.width,y*canvas.height]);
  const weight=(m,canvas=sheet)=>Math.max(1,canvas.width/1100*m.width);
  function paint(m,canvas=sheet){
    const ctx=canvas.getContext('2d');
    const pts=pixels(m,canvas),[x,y]=pts[0],[ex,ey]=pts.at(-1),dx=ex-x,dy=ey-y,w=weight(m,canvas);
    ctx.save();ctx.strokeStyle=ctx.fillStyle=m.color;ctx.lineWidth=w;ctx.lineCap=ctx.lineJoin='round';ctx.beginPath();
    switch(m.tool){
      case 'pen':case 'highlight':case 'line':case 'arrow':{
        if(m.tool==='highlight'){ctx.globalAlpha=.34;ctx.lineWidth=w*4;}
        ctx.moveTo(x,y);for(const [px,py] of pts.slice(1))ctx.lineTo(px,py);if(pts.length===1)ctx.lineTo(x+.01,y+.01);ctx.stroke();
        if(m.tool==='arrow'){const a=Math.atan2(dy,dx),len=Math.min(Math.hypot(dx,dy)*.55,w*5+6);ctx.beginPath();ctx.moveTo(ex,ey);for(const s of [-.48,.48])ctx.lineTo(ex-len*Math.cos(a+s),ey-len*Math.sin(a+s));ctx.fill();}break;
      }
      case 'rect':ctx.strokeRect(x,y,dx,dy);break;
      case 'ellipse':ctx.ellipse(x+dx/2,y+dy/2,Math.abs(dx/2),Math.abs(dy/2),0,0,Math.PI*2);ctx.stroke();break;
      case 'text':ctx.font=`600 ${Math.max(12,w*4+4)}px "Microsoft YaHei",sans-serif`;ctx.textBaseline='top';m.text.split('\n').forEach((s,i)=>ctx.fillText(s,x,y+i*(w*4+8)));break;
      case 'number':{const r=w*2+8;ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();ctx.fillStyle='#fff';ctx.font=`bold ${r*1.3}px sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(m.text,x,y);break;}
      case 'blur':case 'mosaic':{
        const l=Math.min(x,ex),t=Math.min(y,ey),a=Math.abs(dx),b=Math.abs(dy);if(a<1||b<1)break;
        const tmp=document.createElement('canvas'),block=m.tool==='blur'?2:Math.max(6,w*3);tmp.width=Math.max(1,Math.ceil(a/block));tmp.height=Math.max(1,Math.ceil(b/block));
        tmp.getContext('2d').drawImage(canvas,l,t,a,b,0,0,tmp.width,tmp.height);ctx.rect(l,t,a,b);ctx.clip();ctx.imageSmoothingEnabled=m.tool==='blur';if(m.tool==='blur')ctx.filter=`blur(${Math.max(3,w*2)}px)`;
        ctx.drawImage(tmp,l,t,a,b);break;
      }
    }ctx.restore();
  }
  function draw(){if(!image)return;ctx.drawImage(image,0,0,sheet.width,sheet.height);for(const m of fixed)paint(m);
    for(const pin of data.pins)paint({tool:'text',width:3,color:'#d83142',points:[[pin.x,pin.y]],text:'＋ '+pin.note});
    mine.forEach((m,i)=>paint(gesture?.index===i&&gesture.mark?gesture.mark:m));if(gesture?.mark&&gesture.index==null)paint(gesture.mark);
  }
  function containsPoint(mark,pt){
    const x=pt[0]*sheet.width,y=pt[1]*sheet.height,tol=9*sheet.width/sheet.getBoundingClientRect().width;
    const points=pixels(mark),[a,b]=points[0],[c,d]=points.at(-1),w=weight(mark);
    switch(mark.tool){
      case 'number': return Math.hypot(x-a,y-b)<=w*2+8+tol;
      case 'text': {
        ctx.font=`600 ${Math.max(12,w*4+4)}px "Microsoft YaHei",sans-serif`;
        const lines=mark.text.split('\n'),width=Math.max(...lines.map(t=>ctx.measureText(t).width));
        return x>=a-tol&&x<=a+width+tol&&y>=b-tol&&y<=b+lines.length*(w*4+8)+tol;
      }
      case 'ellipse': return Math.hypot((x-(a+c)/2)/(Math.abs(c-a)/2+tol),(y-(b+d)/2)/(Math.abs(d-b)/2+tol))<=1;
      case 'rect': case 'mosaic': case 'blur':
        return x>=Math.min(a,c)-tol&&x<=Math.max(a,c)+tol&&y>=Math.min(b,d)-tol&&y<=Math.max(b,d)+tol;
      default:
        return points.some(([u,v],i)=>{
          const [s,t]=points[i+1]||points[i],dx=s-u,dy=t-v;
          const k=clamp(((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy||1));
          return Math.hypot(x-u-k*dx,y-v-k*dy)<=tol+(mark.tool==='highlight'?2*w:w);
        });
    }
  }
  function hit(pt){
    for(let i=mine.length-1;i>=0;i--)if(containsPoint(mine[i],pt))return i;
    return -1;
  }
  function onMovableMark(pt){return pt&&movableIndex>=0&&containsPoint(mine[movableIndex],pt);}
  function updateCursor(){
    let cursor='crosshair';
    if(gesture?.pan||gesture?.index!=null)cursor='grabbing';
    else if(tool==='hand')cursor='grab';
    else if(tool==='select')cursor='move';
    else if(!gesture&&onMovableMark(hoverPoint))cursor='grab';
    sheet.style.cursor=cursor;
  }
  let textMark=null;
  $('word').onclose=()=>{if(textMark&&$('word').returnValue==='ok'&&$('content').value.trim())addMark({...textMark,text:$('content').value.trim()});textMark=null;};
  sheet.onpointerdown=e=>{
    if(e.button!==0||gesture||loading||!image)return;const p=position(e);sheet.setPointerCapture(e.pointerId);
    if(tool==='hand'||!data.editable){gesture={pan:[e.clientX,e.clientY,stage.scrollLeft,stage.scrollTop],pointer:e.pointerId};return;}
    const manual=tool==='select'||tool==='eraser';
    const index=manual?hit(p):onMovableMark(p)?movableIndex:-1;
    if(index>=0){
      if(tool==='eraser'){commit(mine.filter((_,j)=>index!==j));return;}
      gesture={index,start:p,mark:copy(mine[index]),pointer:e.pointerId};updateCursor();return;
    }
    if(manual)return;
    const m={tool,color:$('color').value,width:Number($('width').value),points:[p]};
    if(tool==='text'){textMark=m;$('content').value='';$('word').returnValue='cancel';$('word').showModal();$('content').focus();return;}
    if(tool==='number'){m.text=String(Math.min(999,1+Math.max(0,...mine.filter(v=>v.tool==='number').map(v=>Number(v.text)))));addMark(m);return;}
    m.points.push(p);gesture={mark:m,pointer:e.pointerId};draw();
  };
  function move(e){const g=gesture;if(!g||g.pointer!==e.pointerId)return;if(g.pan){stage.scrollTo(g.pan[2]+g.pan[0]-e.clientX,g.pan[3]+g.pan[1]-e.clientY);return;}
    const p=position(e),m=g.mark;if(g.index!=null){const orig=mine[g.index].points;const shift=[0,1].map(k=>Math.max(-Math.min(...orig.map(a=>a[k])),Math.min(1-Math.max(...orig.map(a=>a[k])),p[k]-g.start[k])));m.points=orig.map(a=>a.map((n,k)=>+(n+shift[k]).toFixed(5)));}
    else if(['pen','highlight'].includes(m.tool)){if(m.points.length>=800)m.points=m.points.filter((_,i)=>i%2===0);if(p.some((n,k)=>n!==m.points.at(-1)[k]))m.points.push(p);}
    else m.points[1]=p;draw();
  }
  sheet.onpointermove=e=>{if(gesture){move(e);return;}hoverPoint=position(e);updateCursor();};
  sheet.onpointerleave=()=>{hoverPoint=null;updateCursor();};
  function cancelGesture(e){if(gesture?.pointer!==e.pointerId)return;gesture=null;hoverPoint=null;draw();updateCursor();}
  sheet.onpointercancel=sheet.onlostpointercapture=cancelGesture;
  sheet.onpointerup=e=>{
    if(!gesture||gesture.pointer!==e.pointerId)return;
    move(e);const g=gesture;gesture=null;hoverPoint=position(e);
    if(g.mark){
      if(g.index==null)addMark(g.mark);
      else if(g.mark.points.some(([x,y],i)=>x!==mine[g.index].points[i][0]||y!==mine[g.index].points[i][1])){
        commit(mine.map((mark,i)=>i===g.index?g.mark:mark),tool==='select'?-1:g.index);
      }
    }
    updateCursor();
  };
  window.addEventListener('keydown',e=>{if(reading||$('word').open||!data?.editable||!(e.ctrlKey||e.metaKey))return;const k=e.key.toLowerCase();if(['s','z','y'].includes(k)){e.preventDefault();if(k==='s')flush();else history(k==='y'||e.shiftKey);}});

  // Only pages near the reading viewport keep a full-resolution bitmap.
  function releaseReadingPage(item){
    item.request?.abort();item.request=null;
    item.firstElementChild.replaceChildren();
  }
  async function renderReadingPage(item){
    releaseReadingPage(item);
    const controller=new AbortController(), signal=controller.signal;
    item.request=controller;
    const n=Number(item.dataset.page), surface=item.firstElementChild, url=base;
    let bitmap;
    try{
      const marks=await request(`${url}/markups/${n}`,{signal});
      const response=await fetch(`${url}/pages/${n}?${marks.controlled?'controlled=1&':''}stage=${encodeURIComponent(marks.stage)}`,{signal});
      if(!response.ok)throw new Error(`无法载入第 ${n} 页`);
      bitmap=await createImageBitmap(await response.blob());
      if(signal.aborted)return;
      item.style.setProperty('--ratio',String(bitmap.width/bitmap.height));
      const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
      canvas.setAttribute('aria-label',`第 ${n} 页图纸与批注`);
      canvas.getContext('2d').drawImage(bitmap,0,0);
      for(const layer of marks.layers)for(const mark of layer.marks)paint(mark,canvas);
      for(const pin of marks.pins)paint({tool:'text',width:3,color:'#d83142',points:[[pin.x,pin.y]],text:'＋ '+pin.note},canvas);
      surface.replaceChildren(canvas);
    }catch(error){
      if(signal.aborted)return;
      const retry=document.createElement('button');retry.textContent=`第 ${n} 页载入失败，重试`;retry.onclick=()=>renderReadingPage(item);surface.replaceChildren(retry);
    }finally{bitmap?.close();}
  }
  function scrollToPage(n){
    const item=reader.children[n-1];
    if(item)reader.scrollTop+=item.getBoundingClientRect().top-reader.getBoundingClientRect().top;
    trackReadingPage();
  }
  function trackReadingPage(){
    if(!reading||!reader.children.length)return;
    const line=reader.getBoundingClientRect().top+reader.clientHeight*.4;
    const number=i=>onlyChanges?changedPages[i]:i+1;
    let low=0,high=(onlyChanges?changedPages.length:reader.children.length)-1;
    while(low<high){const mid=(low+high)>>1;if(reader.children[number(mid)-1].getBoundingClientRect().bottom<line)low=mid+1;else high=mid;}
    readingPage=number(low);counter.textContent=`${readingPage} / ${data.pages}`;controls();highlightThumbs(true);
  }
  reader.addEventListener('scroll',()=>{if(!scrollFrame)scrollFrame=requestAnimationFrame(()=>{scrollFrame=0;trackReadingPage();});},{passive:true});
  reader.addEventListener('wheel',e=>{
    if(!reading||!e.ctrlKey||!e.deltaY)return;
    e.preventDefault();const item=e.target.closest('.reading-page')||reader.children[readingPage-1];
    const r=item.getBoundingClientRect(), x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
    const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?reader.clientHeight:1);
    resize(zoom*1.25**Math.max(-3,Math.min(3,-delta/100)));
    const next=item.getBoundingClientRect();reader.scrollBy(next.left+x*next.width-e.clientX,next.top+y*next.height-e.clientY);
  },{passive:false});
  async function startReading(){
    if(reading||side||loading||comparisons.size||!(data?.pages>1)||!await window.flushReview()||reading||loading)return;
    reading=true;readingPage=page;stage.hidden=true;reader.hidden=false;
    const fragment=document.createDocumentFragment();
    for(let n=1;n<=data.pages;n++){
      const item=document.createElement('figure'),surface=document.createElement('div'),caption=document.createElement('figcaption'),label=document.createElement('span'),open=document.createElement('button');
      item.className='reading-page';item.dataset.page=n;item.style.setProperty('--ratio',String(image.naturalWidth/image.naturalHeight));
      const info=edition?.pages?.[n-1];item.hidden=onlyChanges&&!info?.changed;
      surface.className='reading-surface';label.textContent=`第 ${n} 页`+(info?` · ${info.label} · ${info.changed?'变更':'沿用'}`:'');
      open.textContent=data.editable?'批注本页':'打开本页';open.setAttribute('aria-label',`${open.textContent} · 第 ${n} 页`);open.onclick=()=>editPage(n);
      caption.append(label,open);item.append(surface,caption);fragment.append(item);
    }
    reader.replaceChildren(fragment);resize();scrollToPage(page);msg('');
    pageObserver=new IntersectionObserver(entries=>{
      for(const entry of entries){if(!reading||entry.target.parentElement!==reader)continue;if(entry.isIntersecting)renderReadingPage(entry.target);else releaseReadingPage(entry.target);}
    },{root:reader,rootMargin:'300px 0px'});
    for(const item of reader.children)pageObserver.observe(item);
  }
  async function editPage(n,target={id,version}){
    if(!reading||loading)return false;
    if(!await load(n,false,target))return false;
    pageObserver.disconnect();for(const item of reader.children)releaseReadingPage(item);
    reading=false;reader.hidden=true;reader.replaceChildren();stage.hidden=false;resize();controls();highlightThumbs(true);
    counter.textContent=`${page} / ${data.pages}`;return true;
  }
  $('changed-only').onchange=async e=>{
    const enabled=e.target.checked;
    const n=!enabled||changedPages.includes(visiblePage())?visiblePage():changedPages[0];
    if(!reading&&n!==page&&!await load(n)){e.target.checked=onlyChanges;return;}
    onlyChanges=enabled;buildStrip(catalogSheets);
    if(reading){for(const item of reader.children)item.hidden=enabled&&!edition.pages[Number(item.dataset.page)-1].changed;scrollToPage(n);}
    controls();
  };
  controls();
  async function openReview(){
    let catalogFailed=false,singleFile=true;
    if(!side){
      const catalogUrl=base+'/sheets';let previous='',delay=2500;
      async function refreshCatalog(){
        const catalog=await request(catalogUrl),signature=JSON.stringify(catalog.sheets);
        singleFile=catalog.scope==='file';
        if(signature!==previous){
          catalogSheets=catalog.sheets;edition=singleFile?catalogSheets[0]?.edition:null;
          changedPages=edition?.pages?.flatMap((p,i)=>p.changed?[i+1]:[])||[];
          $('change-filter').hidden=!changedPages.length;
          $('change-count').textContent=changedPages.length?`(${changedPages.length} / ${edition.pages.length})`:'';
          buildStrip(catalogSheets);previous=signature;
        }
        if(catalog.preparing)setTimeout(poll,delay);
      }
      async function poll(){
        try{await refreshCatalog();}
        catch{delay=Math.min(30000,delay*2);setTimeout(poll,delay);}
      }
      try{await refreshCatalog();}
      catch{catalogFailed=true;}
    }
    if(!await load(page))return;
    if(catalogFailed){
      buildStrip([{...data,id,version}]);
      msg('图纸目录载入失败，可重新打开后重试',true);
    }
    if(!side&&singleFile&&data.pages>1)await startReading();
  }
  openReview();
})();
