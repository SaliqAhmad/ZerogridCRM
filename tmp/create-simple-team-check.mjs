import {readFileSync,writeFileSync} from 'node:fs';
let source=readFileSync('tmp/mobile-qa/coowner-ui-check.mjs','utf8');
source=source.replaceAll('role_name:"Co-owner"','role_name:"Super Admin"');
source=source.slice(0,source.indexOf('try{\n for(const width'))+`try{
 for(const width of[390,1440]){
  const page=await browser.newPage({viewport:{width,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.hostname!=='crm-preview.test')return route.abort();if(!/\\.(html|js|css)$/.test(url.pathname))return route.fulfill({status:404});return route.fulfill({path:out+url.pathname});});
  for(const actor of['mohsin','patrick']){
   await page.goto('https://crm-preview.test/coowner.html?'+actor);
   const adminRow=page.getByRole('row').filter({hasText:'hanan@example.test'});
   await adminRow.getByRole('combobox').waitFor();
   assert.equal(await page.getByText('Ownership approvals',{exact:true}).count(),0);
   assert.equal(await page.getByText('Co-owner',{exact:true}).count(),0);
   for(const email of['mohsin@example.test','patrick@example.test']){
    const row=page.getByRole('row').filter({hasText:email});
    assert.equal(await row.getByText('Super Admin',{exact:true}).count(),1);
    assert.equal(await row.getByRole('combobox').count(),0);
    assert.equal(await row.getByRole('button',{name:'Remove',exact:true}).count(),0);
   }
   const select=adminRow.getByRole('combobox');
   assert.equal((await select.textContent()).trim(),'Admin');
   assert.equal(await select.locator('[data-slot="badge"]').count(),0);
   await select.click();
   await page.getByRole('option',{name:'Sales',exact:true}).waitFor();
   assert.equal(await page.getByRole('option',{name:'Admin',exact:true}).locator('[data-slot="badge"]').count(),0);
   await page.keyboard.press('Escape');
   assert.deepEqual(errors,[]);
  }
  await page.close();
  console.log('PASS matching protected Super Admins, no approvals panel, and plain role dropdowns at '+width+'px');
 }
}finally{await browser.close();}
`;
writeFileSync('tmp/mobile-qa/simple-team-ui-check.mjs',source);

