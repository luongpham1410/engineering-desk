// Compare actual Chromium pixels inside the shell's scan-line clip on two backings.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright');
const {PNG}=require('pngjs');
const origin=process.argv[2],atlas=process.argv[3];
function round(v){const lo=Math.floor(v);return v-lo===.5?lo+(lo%2!==0):Math.round(v);}
async function checkBadge(page,k,skin){
  let bounds;
  for(const count of [2,12,101,0]){
    await page.evaluate(({count,skin})=>window.__deskFeed({user:{id:500+count,pet_slug:skin},
      personal_tasks:Array.from({length:count},(_,id)=>({id,status:'progress',title:'Test'}))}),{count,skin});
    await page.waitForFunction(n=>!!window.latest.badge===(n>0),count);
    const badge=page.locator('#badge');
    if(!count){assert.equal(await badge.isVisible(),false);continue;}
    assert.equal(await badge.textContent(), count>99?'99+':String(count));
    const box=await badge.boundingBox();
    assert.ok(Math.abs(box.width-28*k)<.1 && Math.abs(box.height-box.width)<.1);
    if(bounds)assert.deepEqual(box,bounds);else bounds=box;
    const {cx,w,h,bottom}=await page.evaluate(()=>window.latest.badge);
    const image=PNG.sync.read(await page.screenshot());
    const r=Math.max(w,round(28*k))/2, x=cx*image.width,y=image.height-bottom-h/2;
    let rim=0,ink=0;
    for(let py=Math.floor(y-r);py<y+r;py++)for(let px=Math.floor(x-r);px<x+r;px++){
      const dist=Math.hypot(px+.5-x,py+.5-y),i=(py*image.width+px)*4;
      if(dist>=.86*r && dist<=r){
        assert.ok(Math.abs(image.data[i]-190)<10 && Math.abs(image.data[i+1]-52)<10 && Math.abs(image.data[i+2]-67)<10,
          `${skin||'default'} ${k} ${count}: backing exposed at ${px},${py}`);rim++;
      }else if(dist<.82*r && image.data[i+1]>150 && image.data[i+2]>150)ink++;
    }
    assert.ok(rim>50 && ink>4,'visible badge rim and numeral');
  }
  console.log(`${skin||'default'} ${k}: badge stays round, 2 / 12 / 99+ / hidden passed`);
}
async function check(page,label){
  const {mask,pet}=await page.evaluate(()=>window.latest);
  const shot=async color=>{
    await page.evaluate(bg=>{document.body.style.background=bg;},color);
    return PNG.sync.read(await page.screenshot());
  };
  const white=await shot('#fff'),dark=await shot('#181818');
  const {width,height}=white,coverage=new Uint8Array(width*height);
  const left=round(pet.cx*width-pet.w/2),top=height-pet.bottom-pet.h;
  const raw=Buffer.from(mask,'base64');
  for(let i=0;i<raw.length;i+=3){
    const y0=top+round(raw[i]*pet.h/208),y1=top+round((raw[i]+1)*pet.h/208);
    const x0=left+round(raw[i+1]*pet.w/192),x1=left+round(raw[i+2]*pet.w/192);
    for(let y=y0;y<y1;y++)coverage.fill(1,y*width+x0,y*width+x1);
  }
  let edges=0,leaks=0;
  for(let i=0;i<coverage.length;i++)if(coverage[i]&&(!coverage[i-1]||!coverage[i+1]||!coverage[i-width]||!coverage[i+width])){
    edges++;
    if(white.data[4*i]-dark.data[4*i]>16)leaks++;
  }
  assert.ok(edges>150,label+' empty outline');
  console.log(`${label}: ${leaks}/${edges} edge pixels expose backing`);
  assert.ok(leaks/edges<.012,label+' white fringe');
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.BROWSER_EXE});
  try{
    const page=await browser.newPage({reducedMotion:'reduce'});
    await page.addInitScript(()=>{window.pywebview={api:{pet_ready:async()=>true,
      pet_frame:async m=>{window.latest=m;},pet_size:async(_w,_h,m)=>{window.latest=m;}}};});
    if(atlas)await page.route('**/api/pets/test/atlas',r=>r.fulfill({body:fs.readFileSync(atlas),contentType:'image/webp'}));
    for(const k of [.8,1,1.25,1.5]){
      await page.setViewportSize({width:round(232*k),height:round(190*k)+round(4*k)});
      await page.goto(origin+'/pet?k='+k);
      await page.addStyleTag({content:'*,*::before,*::after{animation:none!important;transition:none!important}'});
      await page.waitForFunction(()=>window.latest?.mask && document.querySelector('.native-portrait'));
      await check(page,'default '+k);
      await checkBadge(page,k,'');
      if(!atlas)continue;
      await page.evaluate(()=>window.__deskFeed({user:{id:1,pet_slug:'test'}}));
      await page.waitForFunction(()=>window.latest?.mask && document.querySelector('.custom'));
      await check(page,'idle '+k);
      await page.evaluate(()=>window.__petDrag(-1));await check(page,'drag '+k);
      await checkBadge(page,k,'test');
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
