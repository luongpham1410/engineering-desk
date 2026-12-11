'use strict';

function editPersonalSignature(afterSave=showSettings){
  return asyncDetail('个人电子签名',()=>api('me/signature'),profile=>{
    openDialog('个人电子签名',`<p>请用鼠标或触笔签写「${esc(state.user.name)}」，也可以导入白底或透明底 PNG。</p>
      <canvas class="ink-pad" width="800" height="240" aria-label="手写签名区"></canvas>
      <div class="detail-actions"><button type="button" class="button" data-clear>清空重写</button><label class="button">导入 PNG<input type="file" accept="image/png" class="pet-folder" aria-label="导入签名 PNG"></label></div>
      <p class="subline" role="status">${profile.key?'已保存签名。更新后只用于新签署的图纸。':'签写后点击保存，审图时即可使用。'}</p>`,
      {footer:btn('返回设置','settings')+'<button type="button" class="button primary" data-save disabled>保存个人签名</button>'});
    const canvas=dialog.querySelector('.ink-pad'),ctx=canvas.getContext('2d');
    const save=dialog.querySelector('[data-save]'),status=dialog.querySelector('[role=status]');
    let pointer=null,generation=0,replace=Boolean(profile.key);
    const clear=()=>{generation++;replace=false;ctx.clearRect(0,0,canvas.width,canvas.height);save.disabled=true;};
    const point=e=>{const r=canvas.getBoundingClientRect();return [(e.clientX-r.left)*canvas.width/r.width,(e.clientY-r.top)*canvas.height/r.height];};
    const readPng=file=>new Promise((resolve,reject)=>{const reader=new FileReader();
      reader.onload=()=>typeof reader.result==='string'?resolve(reader.result):reject(new Error('PNG读取失败'));
      reader.onerror=()=>reject(reader.error||new Error('PNG读取失败'));reader.onabort=()=>reject(new Error('PNG读取已取消'));reader.readAsDataURL(file);});
    async function paintImage(src,existing){
      const current=++generation,img=new Image();img.src=src;await img.decode();
      if(current!==generation||!canvas.isConnected)return;
      const scale=Math.min(760/img.width,210/img.height),w=img.width*scale,h=img.height*scale;
      ctx.clearRect(0,0,800,240);ctx.drawImage(img,(800-w)/2,(240-h)/2,w,h);replace=true;save.disabled=existing;
    }
    if(profile.key)paintImage('data:image/png;base64,'+profile.png,true).catch(()=>status.textContent='签名预览加载失败');
    dialog.querySelector('[data-clear]').onclick=clear;
    canvas.onpointerdown=e=>{if(e.button!==0||pointer!==null)return;if(replace)clear();generation++;pointer=e.pointerId;canvas.setPointerCapture(pointer);
      ctx.strokeStyle='#171c24';ctx.lineWidth=4;ctx.lineCap=ctx.lineJoin='round';ctx.beginPath();ctx.moveTo(...point(e));};
    canvas.onpointermove=e=>{if(e.pointerId!==pointer)return;ctx.lineTo(...point(e));ctx.stroke();save.disabled=false;};
    canvas.onpointerup=canvas.onpointercancel=()=>{pointer=null;};
    dialog.querySelector('[type=file]').onchange=async e=>{const f=e.target.files[0];if(!f)return;
      if(f.size>5*1024*1024){status.textContent='请选择 5 MB 以内的 PNG。';return;}
      try{await paintImage(await readPng(f),false);}catch{status.textContent='PNG 读取失败，请确认文件完整后重试。';}finally{e.target.value='';}};
    save.onclick=async()=>{save.disabled=true;try{await api('me/signature',{method:'POST',body:{png:canvas.toDataURL('image/png').split(',')[1]}});
      if(canvas.isConnected){showToast('个人电子签名已保存');afterSave();}}
      catch(e){save.disabled=false;status.textContent=e.message;}};
  },'my-signature');
}

function openSigning(item,pack,mode='approval'){
  const design=mode==='design';
  const path=pack?'sets':'drawings',back=pack?'package':'drawing';
  return asyncDetail('图纸电子签名',()=>Promise.all([api('me/signature'),api(`${path}/${item.id}`)]),([profile,detail])=>{
    const current=pack?detail.set:detail.drawing;
    if(design ? current.author_id!==state.user.id || current.set_id || !['checking','reviewing','approving'].includes(current.status)
      : !current.can_decide||current.status!==item.status){openDialog('审批节点已变化',btn('重新打开',back,{id:item.id}));return;}
    if(!profile.key){
      openDialog('请先设置个人签名',`<p>当前账号为 ${esc(state.user.name)}。首次审签需要先保存本人的签名。</p>`,
        {footer:btn('返回',back,{id:item.id})+'<button class="button primary" type="button" data-setup>设置个人签名</button>'});
      dialog.querySelector('[data-setup]').onclick=()=>editPersonalSignature(()=>openSigning(item,pack,mode));return;
    }
    const sheets=pack?detail.drawings:[{...current,pdf_pages:detail.preview?.pages,pdf_state:detail.preview_state.state}];
    const unavailable=sheets.filter(s=>!s.pdf_pages||s.pdf_state!=='ready');
    if(unavailable.length){openDialog('等待可签署的 PDF',`<p>${unavailable.map(s=>esc(s.code)).join('、')} 尚无可用的 PDF，请转换完成后再审签。</p>`,{footer:btn('返回图纸',back,{id:item.id})});return;}
    const pages=sheets.flatMap(s=>Array.from({length:s.pdf_pages},(_,i)=>({sheet:s,page:i+1,box:null})));
    dialogForm(design?'补充设计签名位置':`${drawingStatus[current.status][0]} · 电子签名`,`<p>${esc(current.title||current.name)} · ${esc(state.user.name)} · 共 ${pages.length} 页</p>
      <div class="sign-controls"><label>图纸页 <select data-pages></select></label><button type="button" class="button" data-prev>上一页</button><button type="button" class="button" data-next>下一页</button><label>缩放 <select data-zoom><option value="100">100%</option><option value="150">150%</option><option value="200">200%</option><option value="300">300%</option></select></label><button type="button" class="button" data-batch>应用到全部页</button></div>
      <p class="subline">拖出签名框；点击可移动已有签名，重新拖框可调整大小。批量应用后可逐页修正。</p>
      <div class="sign-scroll" role="region" tabindex="0" aria-label="签名图纸连续预览"></div>
      <p data-progress role="status"></p>${design?'<p class="notice">仅补充设计人本人签名，不会改变当前审核节点。保存后请审核人重新确认通过。</p>':area('note','审签意见','',{max:2000})}`,{form:design?'drawing-signature-position':`${back}-approve`,id:item.id,stage:current.status,version:pack?current.revision:current.version,returnTo:back,wide:true,commit:design?'保存设计签名位置':'确认签字并通过'});
    const form=dialog.querySelector('form'),select=form.querySelector('[data-pages]'),scroll=form.querySelector('.sign-scroll');
    const submit=form.querySelector('[type=submit]'),batch=form.querySelector('[data-batch]'),progress=form.querySelector('[data-progress]');
    const prev=form.querySelector('[data-prev]'),next=form.querySelector('[data-next]');
    let index=0,gesture=null,placed=0,scrollFrame=0;
    const errors=new Set();
    scroll.style.setProperty('--signature-image',`url("data:image/png;base64,${profile.png}")`);

    function overlay(p,box){const ghost=p.ghost;ghost.hidden=!box||!p.ready;if(ghost.hidden)return;const [l,t,r,b]=box;
      Object.assign(ghost.style,{left:`${l*100}%`,top:`${t*100}%`,width:`${(r-l)*100}%`,height:`${(b-t)*100}%`});}
    function refresh(){
      const status=`已定位 ${placed} / ${pages.length} 页`+(errors.size?` · ${errors.size} 页预览载入失败`:'');
      if(progress.textContent!==status)progress.textContent=status;
      submit.disabled=placed!==pages.length||errors.size>0||Boolean(gesture)||!pages[index].ready;
      prev.disabled=index===0;next.disabled=index===pages.length-1;
      batch.disabled=!pages[index].ready||!pages[index].box||pages.length===1||Boolean(gesture);
      select.selectedIndex=index;
    }
    function jump(i){
      const folio=pages[i]?.folio;if(!folio||gesture)return;
      scroll.scrollTop+=folio.getBoundingClientRect().top-scroll.getBoundingClientRect().top-8;
      index=i;refresh();
    }
    select.onchange=()=>jump(select.selectedIndex);prev.onclick=()=>jump(index-1);next.onclick=()=>jump(index+1);
    form.querySelector('[data-zoom]').onchange=e=>{
      const surface=pages[index].surface, old=surface.getBoundingClientRect();
      const center=scroll.getBoundingClientRect().top+scroll.clientHeight/2;
      scroll.style.setProperty('--sign-width',e.target.value+'%');
      const rect=surface.getBoundingClientRect();
      if(old.height>0)scroll.scrollTop+=rect.top+(center-old.top)*rect.height/old.height-center;
    };
    function followScroll(){
      scrollFrame=0;if(gesture||!scroll.isConnected)return;
      const marker=scroll.getBoundingClientRect().top+scroll.clientHeight*.4;
      let lo=0,hi=pages.length-1;
      while(lo<hi){const mid=Math.floor((lo+hi)/2);if(pages[mid].folio.getBoundingClientRect().bottom<marker)lo=mid+1;else hi=mid;}
      if(index!==lo){index=lo;refresh();}
    }
    scroll.onscroll=()=>{if(!scrollFrame)scrollFrame=requestAnimationFrame(followScroll);};
    const bound=v=>Math.max(0,Math.min(1,v));
    function point(surface,e){const r=surface.getBoundingClientRect();return [bound((e.clientX-r.left)/r.width),bound((e.clientY-r.top)/r.height)];}
    function boxAt(p,start,end){const [x,y]=end,[a,b]=start;
      if(Math.abs(x-a)>=.008&&Math.abs(y-b)>=.003)return [Math.min(x,a),Math.min(y,b),Math.max(x,a),Math.max(y,b)];
      const old=p.box,w=old?old[2]-old[0]:.09,h=old?old[3]-old[1]:.035;
      const left=Math.max(0,Math.min(1-w,x-w/2)),top=Math.max(0,Math.min(1-h,y-h/2));return [left,top,left+w,top+h];}
    const fragment=document.createDocumentFragment();
    for(const [i,p] of pages.entries()){
      const label=`${p.sheet.code} · 第 ${p.page} / ${p.sheet.pdf_pages} 页`;
      select.add(new Option(label,i));
      const folio=document.createElement('figure'),caption=document.createElement('figcaption'),surface=document.createElement('div');
      folio.className='sign-folio';caption.textContent=label;surface.className='sign-page';
      const image=document.createElement('img'),ghost=document.createElement('span'),retry=document.createElement('button');
      Object.assign(image,{className:'sign-sheet',alt:label,draggable:false,loading:i?'lazy':'eager',decoding:'async'});
      ghost.className='ink-ghost';ghost.hidden=true;ghost.setAttribute('role','img');ghost.setAttribute('aria-label','本页签名位置');
      retry.type='button';retry.className='button sign-retry';retry.textContent='重新载入本页';retry.hidden=true;
      Object.assign(p,{folio,surface,ghost,ready:false});
      const src=`/api/drawings/${p.sheet.id}/versions/${p.sheet.version}/pages/${p.page}`;
      retry.onclick=()=>{retry.hidden=true;image.src=src;};
      image.onload=()=>{p.ready=true;errors.delete(i);retry.hidden=true;overlay(p,p.box);refresh();};
      image.onerror=()=>{p.ready=false;errors.add(i);retry.hidden=false;overlay(p,null);refresh();};
      image.src=src;surface.append(image,ghost,retry);folio.append(caption,surface);fragment.append(folio);
      surface.onpointerdown=e=>{
        if(!p.ready||e.button!==0||gesture)return;
        index=i;const start=point(surface,e);gesture={p,start,pointer:e.pointerId};surface.setPointerCapture(e.pointerId);
        overlay(p,boxAt(p,start,start));refresh();
      };
      const active=e=>gesture?.p===p&&gesture.pointer===e.pointerId;
      surface.onpointermove=e=>{if(active(e))overlay(p,boxAt(p,gesture.start,point(surface,e)));};
      surface.onpointerup=e=>{
        if(!active(e))return;
        if(!p.box)placed++;
        p.box=boxAt(p,gesture.start,point(surface,e)).map(v=>+v.toFixed(6));gesture=null;overlay(p,p.box);refresh();
      };
      surface.onpointercancel=surface.onlostpointercapture=e=>{if(active(e)){gesture=null;overlay(p,p.box);refresh();}};
    }
    scroll.append(fragment);
    batch.onclick=()=>{const box=pages[index].box;if(!box)return;for(const p of pages){p.box=box.slice();overlay(p,p.box);}placed=pages.length;refresh();};
    form.signaturePayload=()=>{if(!pages[index].ready||errors.size||gesture||pages.some(p=>!p.box))throw new Error('请先完成每页签名定位，并确认预览已载入。');
      const picked={};for(const p of pages){const s=p.sheet;(picked[s.id]??={version:s.version,pages:[]}).pages.push(p.box);}
      return {signature_key:profile.key,signature_sheets:picked};};
    refresh();
  },back,item.id);
}

function openDesignSignaturePositions(item){return openSigning(item,false,'design');}
