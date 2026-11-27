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

function openSigning(item,pack){
  const path=pack?'sets':'drawings',back=pack?'package':'drawing';
  return asyncDetail('图纸电子签名',()=>Promise.all([api('me/signature'),api(`${path}/${item.id}`)]),([profile,detail])=>{
    const current=pack?detail.set:detail.drawing;
    if(!current.can_decide||current.status!==item.status){openDialog('审签环节已变化',btn('重新打开',back,{id:item.id}));return;}
    if(!profile.key){
      openDialog('请先设置个人签名',`<p>当前账号为 ${esc(state.user.name)}。首次审签需要先保存本人的签名。</p>`,
        {footer:btn('返回',back,{id:item.id})+'<button class="button primary" type="button" data-setup>设置个人签名</button>'});
      dialog.querySelector('[data-setup]').onclick=()=>editPersonalSignature(()=>openSigning(item,pack));return;
    }
    const sheets=pack?detail.drawings:[{...current,pdf_pages:detail.preview?.pages,pdf_state:detail.preview_state.state}];
    const unavailable=sheets.filter(s=>!s.pdf_pages||s.pdf_state!=='ready');
    if(unavailable.length){openDialog('等待可签署的 PDF',`<p>${unavailable.map(s=>esc(s.code)).join('、')} 尚无可用的 PDF，请转换完成后再审签。</p>`,{footer:btn('返回图纸',back,{id:item.id})});return;}
    const pages=sheets.flatMap(s=>Array.from({length:s.pdf_pages},(_,i)=>({sheet:s,page:i+1,box:null})));
    dialogForm(`${drawingStatus[current.status][0]} · 电子签名`,`<p>${esc(current.title||current.name)} · ${esc(state.user.name)} · 共 ${pages.length} 页</p>
      <div class="sign-controls"><label>图纸页 <select data-pages></select></label><button type="button" class="button" data-prev>上一页</button><button type="button" class="button" data-next>下一页</button><label>缩放 <select data-zoom><option value="100">100%</option><option value="150">150%</option><option value="200">200%</option><option value="300">300%</option></select></label><button type="button" class="button" data-batch>应用到全部页</button></div>
      <p class="subline">拖出签名框；点击可移动已有签名，重新拖框可调整大小。批量应用后可逐页修正。</p>
      <div class="sign-scroll"><div class="sign-page"><img class="sign-sheet" alt="待签图纸" draggable="false"><img class="ink-ghost" alt="本页签名位置" hidden draggable="false"></div></div>
      <p data-progress role="status"></p>${area('note','审签意见','',{max:2000})}`,{form:`${back}-approve`,id:item.id,stage:current.status,version:pack?current.revision:current.version,returnTo:back,wide:true,commit:'确认签字并通过'});
    const form=dialog.querySelector('form'),select=form.querySelector('[data-pages]'),sheet=form.querySelector('.sign-sheet'),ghost=form.querySelector('.ink-ghost');
    const display=form.querySelector('.sign-page'),submit=form.querySelector('[type=submit]'),batch=form.querySelector('[data-batch]'),progress=form.querySelector('[data-progress]');
    const prev=form.querySelector('[data-prev]'),next=form.querySelector('[data-next]');
    let index=0,start=null,activePointer=null,ready=false;
    ghost.src='data:image/png;base64,'+profile.png;
    for(const [i,p] of pages.entries())select.add(new Option(`${p.sheet.code} · 第 ${p.page} 页`,i));
    function overlay(box){ghost.hidden=!box;if(!box)return;const [l,t,r,b]=box;
      Object.assign(ghost.style,{left:`${l*100}%`,top:`${t*100}%`,width:`${(r-l)*100}%`,height:`${(b-t)*100}%`});}
    function refresh(){const n=pages.filter(p=>p.box).length;progress.textContent=`已定位 ${n} / ${pages.length} 页`;submit.disabled=n!==pages.length||!ready;
      prev.disabled=index===0;next.disabled=index===pages.length-1;batch.disabled=!ready||!pages[index].box||pages.length===1;overlay(ready&&pages[index].box);}
    function load(i){index=i;start=null;activePointer=null;ready=false;select.value=i;const p=pages[i];refresh();sheet.style.visibility='hidden';
      sheet.src=`/api/drawings/${p.sheet.id}/versions/${p.sheet.version}/pages/${p.page}`;}
    sheet.onload=()=>{ready=true;sheet.style.visibility='visible';refresh();};sheet.onerror=()=>{ready=false;refresh();progress.textContent='图纸预览加载失败，请重新打开。';};
    select.onchange=()=>load(Number(select.value));prev.onclick=()=>load(index-1);next.onclick=()=>load(index+1);
    form.querySelector('[data-zoom]').onchange=e=>{display.style.width=e.target.value+'%';};
    const bound=v=>Math.max(0,Math.min(1,v));
    function point(e){const r=display.getBoundingClientRect();return [bound((e.clientX-r.left)/r.width),bound((e.clientY-r.top)/r.height)];}
    function boxAt(end){const [x,y]=end,[a,b]=start;
      if(Math.abs(x-a)>=.008&&Math.abs(y-b)>=.003)return [Math.min(x,a),Math.min(y,b),Math.max(x,a),Math.max(y,b)];
      const old=pages[index].box,w=old?old[2]-old[0]:.09,h=old?old[3]-old[1]:.035;
      const left=Math.max(0,Math.min(1-w,x-w/2)),top=Math.max(0,Math.min(1-h,y-h/2));return [left,top,left+w,top+h];}
    display.onpointerdown=e=>{if(!ready||e.button!==0||start)return;activePointer=e.pointerId;start=point(e);display.setPointerCapture(activePointer);overlay(boxAt(start));};
    display.onpointermove=e=>{if(start&&e.pointerId===activePointer)overlay(boxAt(point(e)));};
    display.onpointerup=e=>{if(!start||e.pointerId!==activePointer)return;pages[index].box=boxAt(point(e)).map(v=>+v.toFixed(6));start=null;activePointer=null;refresh();};
    display.onpointercancel=()=>{start=null;activePointer=null;refresh();};
    batch.onclick=()=>{const box=pages[index].box;if(!box)return;for(const p of pages)p.box=box.slice();refresh();};
    form.signaturePayload=()=>{if(!ready||start||pages.some(p=>!p.box))throw new Error('请先完成每页签名定位。');
      const picked={};for(const p of pages){const s=p.sheet;(picked[s.id]??={version:s.version,pages:[]}).pages.push(p.box);}
      return {signature_key:profile.key,signature_sheets:picked};};
    load(0);
  },back,item.id);
}
