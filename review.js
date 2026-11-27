'use strict';
(() => {
  const $=id=>document.getElementById(id), sheet=$('sheet'), stage=$('stage'), ctx=sheet.getContext('2d');
  const query=new URL(location.href).searchParams, id=Number(query.get('id')), version=Number(query.get('v'));
  const base=`/api/drawings/${id}/versions/${version}`, embedded=parent!==window;
  let page=Number(query.get('page'))||1, data, image, mine=[], fixed=[], revision=0, undo=[], redo=[];
  const systemTheme=matchMedia('(prefers-color-scheme: dark)');
  function reviewAppearance(){
    let mode='system', material=50;
    if(data?.actor){
      const key=`engineering.appearance.${data.actor}`;
      try{
        mode=localStorage.getItem(key)||'light';const saved=localStorage.getItem(key+'.material');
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
    const edit=Boolean(data?.editable&&!loading);
    for(const [key] of tools){const b=$('r-'+key);b.hidden=key!=='hand'&&!edit;b.setAttribute('aria-pressed',String(tool===key));}
    $('history-tools').hidden=$('style-tools').hidden=!edit;
    $('r-undo').disabled=!undo.length;$('r-redo').disabled=!redo.length;$('r-save').disabled=!dirty||Boolean(saving);
    $('r-prev').disabled=loading||page<=1;$('r-next').disabled=loading||page>=(data?.pages||1);
    updateCursor();
  }
  for(const [key,label,i] of tools)button('drawing-tools',key,label,i,()=>{movableIndex=-1;tool=key;controls();});
  for(const key of ['color','width']) $(key).addEventListener('change',()=>{movableIndex=-1;updateCursor();});
  button('history-tools','undo','撤销','Undo2',()=>history(false));button('history-tools','redo','重做','Redo2',()=>history(true));
  button('history-tools','save','保存批注','Save',()=>flush());
  button('view-actions','out','缩小','ZoomOut',()=>resize(zoom/1.25));button('view-actions','in','放大','ZoomIn',()=>resize(zoom*1.25));
  button('view-actions','width','适应宽度','Maximize',()=>{fit='width';resize(1);});button('view-actions','fit','整页显示','Scan',()=>{fit='page';resize(1);});
  button('view-actions','full','全屏查阅','Expand',async()=>{
    if(document.fullscreenElement)return document.exitFullscreen();
    try{await document.documentElement.requestFullscreen();}catch{if(embedded)parent.postMessage({deskReview:'expand'},location.origin);else msg('请使用窗口最大化或 F11 全屏');}
  });
  const pop=button('view-actions','pop','新窗口打开 PDF','ExternalLink',async()=>{
    if(!await flush())return;
    if(embedded && parent.pywebview?.api){await parent.openReviewWindow(id,version,page);return;}
    window.open(`/review?id=${id}&v=${version}&page=${page}`,'_blank','noopener');
  });pop.hidden=!embedded;
  button('view-actions','reload','重新载入本页','RefreshCw',async()=>{
    if(saving)await saving;
    if(dirty&&!confirm('放弃本窗口尚未保存的修改，重新载入服务器版本？'))return;
    await load(page,true);
  });
  button('paging','prev','上一页','ChevronLeft',()=>load(page-1));const counter=document.createElement('span');$('paging').append(counter);button('paging','next','下一页','ChevronRight',()=>load(page+1));
  function resize(z=zoom){
    zoom=Math.min(6,Math.max(.25,z));if(!image)return;
    const w=Math.max(100,stage.clientWidth-26), h=Math.max(70,stage.clientHeight-26);
    const scale=(fit==='page'?Math.min(w/sheet.width,h/sheet.height):w/sheet.width)*zoom;
    sheet.style.width=`${Math.round(sheet.width*scale)}px`;$('scale').textContent=`${Math.round(scale*100)}%`;
  }
  new ResizeObserver(()=>resize()).observe(stage);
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
  async function load(n,discard=false){
    if(loading||(!discard&&!await flush()))return false;
    loading=true;const seq=++epoch;controls();msg('载入中…');
    try{
      const d=await request(`${base}/markups/${n}`), img=new Image();
      img.src=`${base}/pages/${n}?${d.controlled?'controlled=1&':''}stage=${encodeURIComponent(d.stage)}`;await img.decode();
      if(seq!==epoch)return false;
      page=n;data=d;reviewAppearance();image=img;sheet.width=img.naturalWidth;sheet.height=img.naturalHeight;sheet.hidden=false;
      const own=d.layers.find(l=>d.editable&&l.actor_id===d.actor&&l.stage===d.stage);
      fixed=d.layers.filter(l=>l!==own).flatMap(l=>l.marks);mine=own?.marks||[];revision=own?.revision||0;
      dirty=failed=false;undo=[];redo=[];gesture=null;movableIndex=-1;hoverPoint=null;if(!d.editable)tool='hand';
      document.title=`${d.title} · 图纸查阅`;$('title').textContent=d.title;$('code').textContent=`${d.code}  /  V${version}`;$('permission').textContent=d.editable?'可批注':'只读';$('permission').title=d.editable?'用上面的工具在图上画线、框选、写字，改动会自动保存':'轮到你审签这份图纸时可以批注';$('permission').classList.toggle('is-edit',Boolean(d.editable));
      counter.textContent=`${n} / ${d.pages}`;stage.scrollTo(0,0);resize();draw();msg(d.layers.length?'已载入批注':'');
      const u=new URL(location.href);u.searchParams.set('page',n);window.history.replaceState(null,'',u);return true;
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
  window.flushReview=flush;window.reviewDirty=()=>dirty||Boolean(saving)||Boolean(gesture&&gesture.mark)||$('word').open;
  window.addEventListener('beforeunload',e=>{if(window.reviewDirty()){e.preventDefault();e.returnValue='';}});
  channel?.addEventListener('message',e=>{if(e.data?.id===id&&e.data.version===version&&e.data.page===page&&!dirty&&!saving&&!gesture&&!$('word').open)load(page);});
  const position=e=>{const r=sheet.getBoundingClientRect();return [+(clamp((e.clientX-r.left)/r.width)).toFixed(5),+(clamp((e.clientY-r.top)/r.height)).toFixed(5)];};
  const pixels=m=>m.points.map(([x,y])=>[x*sheet.width,y*sheet.height]);
  const weight=m=>Math.max(1,sheet.width/1100*m.width);
  function paint(m){
    const pts=pixels(m),[x,y]=pts[0],[ex,ey]=pts.at(-1),dx=ex-x,dy=ey-y,w=weight(m);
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
        tmp.getContext('2d').drawImage(sheet,l,t,a,b,0,0,tmp.width,tmp.height);ctx.rect(l,t,a,b);ctx.clip();ctx.imageSmoothingEnabled=m.tool==='blur';if(m.tool==='blur')ctx.filter=`blur(${Math.max(3,w*2)}px)`;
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
  window.addEventListener('keydown',e=>{if($('word').open||!data?.editable||!(e.ctrlKey||e.metaKey))return;const k=e.key.toLowerCase();if(['s','z','y'].includes(k)){e.preventDefault();if(k==='s')flush();else history(k==='y'||e.shiftKey);}});
  // 单键切换工具：H 平移、V 移动标记、P 画笔、M 荧光笔、R 矩形、O 椭圆、L 直线、A 箭头、T 文字、N 序号、E 删除标记。
  const hotkeys={h:'hand',v:'select',p:'pen',m:'highlight',r:'rect',o:'ellipse',l:'line',a:'arrow',t:'text',n:'number',e:'eraser'};
  for(const [key,name] of Object.entries(hotkeys))$('r-'+name)?.setAttribute('aria-keyshortcuts',key.toUpperCase());
  window.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey||$('word').open||gesture||!data?.editable||e.target.closest?.('input,select,textarea'))return;
    const name=hotkeys[e.key.toLowerCase()];
    if(!name)return;
    e.preventDefault();movableIndex=-1;tool=name;controls();
  });
  controls();load(page);
})();
