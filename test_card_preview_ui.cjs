// Supply a fresh demo server and ordinary document fixtures, including a multi-page file.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');

(async () => {
  const [origin, folder] = process.argv.slice(2);
  const browser = await chromium.launch({executablePath:process.env.BROWSER_EXE});
  try {
    const ctx = await browser.newContext({baseURL:origin});
    const page = await ctx.newPage();
    assert.equal((await (await ctx.request.get('/api/session')).json()).demo, true);
    const headers = {Origin:origin};
    assert.ok((await ctx.request.post('/api/demo-login', {headers,data:{userId:5}})).ok());
    const fixtures = [];
    for (const name of fs.readdirSync(folder)) {
      const upload = await ctx.request.post('/api/projects/1/file-cards/upload?owner=5&category=input', {
        headers:{...headers,'X-Filename':encodeURIComponent(name),'Content-Type':'application/octet-stream'},
        data:fs.readFileSync(path.join(folder,name))
      });
      assert.equal(upload.status(),200,await upload.text());
      fixtures.push({name,id:(await upload.json()).id});
    }
    await page.goto('/#projects');
    const board = page.locator('[data-board-project="1"]');
    await board.locator('[data-assignee-toggle][data-owner="5"]').click();
    const dialog = page.locator('#dialog');
    let retried = false;
    for (const {name,id} of fixtures) {
      const endpoint = `/api/projects/1/file-cards/${id}/versions/1/preview`;
      if (!retried) {
        await page.route(`**${endpoint}`, route => route.fulfill({
          status:422,contentType:'application/json',body:JSON.stringify({error:'Temporary conversion failure'})
        }),{times:1});
      }
      await board.locator(`[data-file-open="${id}"]`).click();
      if(/\.(xlsx?|xlsm)$/i.test(name))await dialog.getByRole('button',{name:'打印预览'}).click();
      if (!retried) {
        await dialog.getByRole('button',{name:'重新生成预览'}).click();
        retried = true;
      }
      const images = dialog.locator('[data-pdf-pages] img');
      await images.first().waitFor({timeout:300000});
      for (const image of [images.first(),images.last()]) {
        await image.scrollIntoViewIfNeeded();
        assert.ok(await image.evaluate(async el => {await el.decode();return el.naturalWidth > 0;}));
      }
      console.log(`PASS ${name}: ${await images.count()} page(s)`);
      await dialog.getByRole('button',{name:'关闭',exact:true}).first().click();
    }
    assert.ok(fixtures.length);
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error);process.exitCode=1;});
