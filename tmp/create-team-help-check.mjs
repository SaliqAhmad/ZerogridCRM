import {readFileSync,writeFileSync} from 'node:fs';
const base = readFileSync('tmp/mobile-qa/simple-team-ui-check.mjs','utf8');
const browserChecks = `try {
  for (const isMobile of [false, true]) {
    const page = await browser.newPage({viewport:{width:isMobile?390:1440,height:900},hasTouch:isMobile,isMobile});
    page.setDefaultTimeout(5000); const errors=[];
    page.on('pageerror', error=>errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.hostname === 'crm-preview.test' ? route.fulfill({path:out+url.pathname}) : route.abort();
    });
    await page.goto('https://crm-preview.test/coowner.html');
    for (const label of ['Support access','Proposal Tool']) {
      console.log('checking',label,isMobile); const button = page.getByRole('button',{name:'About '+label,exact:true});
      if (isMobile) {
        await button.tap();
      } else {
        await button.hover();
        await page.getByRole('tooltip').waitFor();
        await page.mouse.move(8,125); await page.mouse.move(9,135); await page.mouse.move(10,145);
        await page.keyboard.press('Escape'); await page.getByRole('tooltip').waitFor({state:'hidden'});
        await button.focus();
        await page.getByRole('tooltip').waitFor();
        await page.keyboard.press('Enter');
      }
      const panel = page.getByRole('dialog',{name:label,exact:true});
      await panel.waitFor();
      assert.match(await panel.textContent(),label==='Support access'?/private support requests/:/create customer proposals/);
      if (isMobile) await page.getByRole('heading',{name:'Team',exact:true}).tap();
      else await page.keyboard.press('Escape');
      await panel.waitFor({state:'hidden'});
    }
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('PASS contextual help on '+(isMobile?'mobile touch':'desktop hover and keyboard'));
  }
} finally {await browser.close();}
`;
writeFileSync('tmp/mobile-qa/team-help-check.mjs',base.slice(0,base.indexOf('try{'))+browserChecks);




