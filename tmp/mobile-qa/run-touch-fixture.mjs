import { readFileSync, writeFileSync } from 'node:fs';
let source = readFileSync('scripts/check-mobile-layouts.mjs', 'utf8');
source = source.replace('import { createServer }', 'import { build }')
  .replace('import { chromium }', 'import { chromium, devices }')
  .replace('../tmp/mobile-qa/node_modules/', './node_modules/');
const task = { id:'qa-task', title:'Call back about the installation estimate', lead_id:'qa-household', lead_name:'Mobile Household', due_date:'2026-11-17', status:'open', assignee_ids:['qa-user'] };
source = source.replace('const values = {', `const values = {
  listSalesHouseholds: {rows:[{id:'qa-household',name:'Mobile Household',address:'123 Test Street',assigned_to:'qa-user',owner:{name:'QA Salesperson'},outreach_status:'not_contacted',is_prelead:true}],total:1},
  listMyTasks: {overdue:[${JSON.stringify(task)}],today:[],upcoming:[]},
  listLeadTasks: {tasks:[${JSON.stringify(task)}],unavailable:false},
  getLead: {lead:{id:'qa-household',name:'Mobile Household',status:'qualified',service_type:'hvac',source:'website',created_at:'2026-11-17T12:00:00Z'},workflow:{installation_stage:'not_started',stage_history:[]},stages:[],notes:[],activities:[],workflowOptions:[]},`);
source = source.replace('useSearch:()=>({view:', "useParams:()=>({leadId:'qa-household'}),useSearch:()=>({view:");
source = source.replace("view:'inquiries'", "view:location.search.includes('inbox-map')?'properties':location.search.includes('inbox-assigned')?'assigned':'inquiries'");
source = source.replace('export const useNavigate=', 'export const useLocation=({select})=>select({hash:""});export const useNavigate=');
source = source.replace('import {AssignExplorerHousehold}', `import {Route as TaskRoute} from '@/routes/_authenticated/tasks';
import {Route as LeadRoute} from '@/routes/_authenticated/leads/\$leadId';
import {Route as LeadsRoute} from '@/routes/_authenticated/leads/index';
import {AssignedHouseholds,AssignExplorerHousehold}`);
source = source.replace("mode==='new-lead'?<NewLeadDialog", "mode==='households'?<AssignedHouseholds/>:mode==='tasks'?<TaskRoute.component/>:mode==='lead'?<LeadRoute.component/>:mode==='leads'?<LeadsRoute.component/>:mode?.startsWith('inbox-')?<InboxRoute.component/>:mode==='new-lead'?<NewLeadDialog");
source = source.replace(/const server = await createServer\([\s\S]*?let browser;/, `
const out = resolve(root, 'touch-dist');
await build({configFile:false,root,publicDir:false,plugins:[plugin,react(),tailwind()],resolve:{alias:{'@':resolve('src')}},build:{outDir:out}});
let browser;`);
source = source.replace('  await server.listen();', '').replace('  await server.close();', '');
source = source.replace(/  await page.route\([\s\S]*?  const errors = \[\];/, `
  const serve = async route => {
    const url = new URL(route.request().url());
    if(url.hostname !== 'crm-preview.test') return route.abort();
    const file = url.pathname === '/' ? '/index.html' : url.pathname;
    if(!/\\.(html|js|css)$/.test(file)) return route.fulfill({status:404});
    return route.fulfill({path:out+file});
  };
  await page.route('**/*', serve);
  const errors = [];
  for (const model of ['iPhone 13', 'Pixel 7']) {
    const { defaultBrowserType, ...profile } = devices[model];
    const touch = await browser.newPage(profile);
    touch.setDefaultTimeout(8000);
    const touchErrors = [];
    touch.on('pageerror',error=> touchErrors.push(error.message));
    await touch.route('**/*', serve);
    await touch.goto('https://crm-preview.test/?mode=explorer-sales');
    const review = touch.getByRole('navigation',{name:'Assigned household navigation'});
    await review.getByRole('button',{name:'Start review',exact:true}).tap();
    await review.getByText('Follow-up due',{exact:true}).waitFor();
    const sheet = touch.getByRole('complementary',{name:'Property details and results'});
    await sheet.getByRole('heading',{name:'Remote Test Property'}).waitFor();
    const [sheetBox,reviewBox] = await Promise.all([sheet.boundingBox(),review.boundingBox()]);
    assert(reviewBox.y + reviewBox.height <= sheetBox.y);
    await review.getByRole('button',{name:'Next household'}).tap();
    await sheet.getByRole('heading',{name:'Gas Test Street'}).waitFor();
    assert(await touch.evaluate(() => document.documentElement.scrollWidth === innerWidth));
    await touch.goto('https://crm-preview.test/?mode=households');
    await touch.getByRole('heading',{name:'Mobile Household'}).waitFor();
    await touch.getByRole('button',{name:'Record outreach'}).tap();
    await touch.getByRole('dialog').waitFor();
    await touch.goto('https://crm-preview.test/?mode=tasks');
    const row = touch.getByRole('listitem').filter({hasText:'Call back about the installation estimate'});
    await row.waitFor();
    assert.equal(await touch.getByText('Upcoming', {exact:false}).filter({visible:true}).count(),0);
    await row.getByRole('button',{name:'Edit task'}).tap();
    await touch.getByRole('dialog',{name:'Edit task'}).waitFor();
    await touch.goto('https://crm-preview.test/?mode=lead');
    await touch.getByRole('button',{name:'Activity & tasks',exact:true}).tap();
    await touch.getByText('Activity timeline',{exact:true}).waitFor().catch(async error=> {
      console.log(model, await touch.evaluate(()=>[document.activeElement?.outerHTML.slice(0,180),[...document.querySelectorAll('[role="tab"],[role="tabpanel"]')].map(x=>[x.textContent.slice(0,140),x.getAttribute('data-state'),x.hidden]),document.body.innerText.slice(0,1800)]));
      throw error;
    });
    assert.equal(await touch.getByRole('tab',{name:'Activity & tasks'}).getAttribute('aria-selected'),'true');
    assert(await touch.evaluate(() => document.documentElement.scrollWidth === innerWidth));
    await touch.goto('https://crm-preview.test/?mode=leads');
    const filters = touch.getByRole('combobox',{name:'Installation stage'});
    await filters.tap();
    await touch.getByRole('option',{name:'All installation stages',exact:true}).tap();
    await touch.getByRole('button',{name:'New lead', exact:true}).tap();
    await touch.getByRole('dialog',{name:'New lead'}).waitFor();
    assert.deepEqual(touchErrors, []);
    await touch.close();
    console.log('PASS touch households, follow-ups, Lead actions and Explorer on Chrome with ' + model + ' profile');
  }
  const small = await browser.newPage({viewport:{width:320,height:568},isMobile:true,hasTouch:true});
  await small.route('**/*', serve);
  await small.goto('https://crm-preview.test/?mode=inbox-map');
  const shortMap = small.getByTestId('explorer-map');
  await shortMap.waitFor();
  assert((await shortMap.boundingBox()).height > 220);
  const shortNav = small.getByRole('navigation',{name:'Pre-Leads workspace'});
  assert(await shortNav.evaluate(el => el.scrollWidth > el.clientWidth && el.clientHeight < 58));
  await small.goto('https://crm-preview.test/?mode=inbox-assigned');
  await small.getByRole('heading',{name:'Mobile Household'}).waitFor();
  const currentTab = shortNav.getByRole('link',{name:'Households',exact:true});
  await currentTab.waitFor();
  await small.waitForFunction(() => {
    const nav = document.querySelector('nav[aria-label="Pre-Leads workspace"]');
    const active = nav.querySelector('[aria-current="page"]');
    return active.getBoundingClientRect().right <= nav.getBoundingClientRect().right + 1;
  }, null, {timeout:3000}).catch(async error => {
    console.log(await shortNav.evaluate(el=>[el.scrollLeft,el.clientWidth,el.scrollWidth,[...el.children].map(c=>[c.innerText,c.getAttribute('aria-current'),c.offsetWidth,c.getBoundingClientRect().right])]));
    throw error;
  });
  await small.close();
  console.log('PASS Pre-Leads navigation and map at 320 x 568');
  await page.setViewportSize({width:1440,height:900});
  await page.goto('https://crm-preview.test/?mode=lead');
  await page.getByRole('heading',{name:'Mobile Household'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Activity & tasks',exact:true}).count(),0);
  await page.getByRole('tab',{name:'Activity & tasks'}).click();
  await page.getByText('Activity timeline',{exact:true}).waitFor();
  await page.goto('https://crm-preview.test/?mode=tasks');
  await page.getByText('Call back about the installation estimate',{exact:true}).waitFor();
  assert(await page.getByText('Upcoming',{exact:false}).filter({visible:true}).first().isVisible());
  await page.goto('https://crm-preview.test/?mode=explorer-sales');
  await page.getByRole('button',{name:'Start review',exact:true}).click();
  const desktopSheet = page.getByRole('complementary',{name:'Property details and results'});
  await desktopSheet.getByRole('heading',{name:'Remote Test Property'}).waitFor();
  const [desktopSheetBox, desktopMap] = await Promise.all([desktopSheet.boundingBox(),page.getByTestId('explorer-map').boundingBox()]);
  assert(desktopSheetBox.x >= desktopMap.x + desktopMap.width - 1);
  assert.deepEqual(errors, []);
  console.log('PASS desktop Lead actions, task groups and side-by-side Property Explorer');
  if (process.env.CRM_QA_TOUCH_ONLY) exitFixture = true;
`);
source = source.replace('let browser;', 'let browser, exitFixture;').replace('  const viewports = [','  if (!exitFixture) {\n  const viewports = [').replace('} finally {','  }\n} finally {');
source = source.replace('  const errors = [];','  const errors = []; page.setDefaultTimeout(7000);');
source = source.replace('const closeFilters = () =>\n      page.getByRole("button", { name: "Close filters", exact: true }).click();',`const closeFilters = async () => {
      await page.getByRole("button",{name:"Close filters",exact:true}).click();
      await page.getByRole("dialog",{name:"Property filters"}).waitFor({state:"detached"});
    };`);
if(process.env.CRM_QA_DESKTOP_ONLY){
  source = source.replace('for (const width of newLeadOnly || process.env.CRM_QA_INQUIRIES_ONLY ? [] : [320, 768, 1440])', 'for (const width of [1440])');
}
source = source.replaceAll('http://127.0.0.1:5187', 'https://crm-preview.test');
writeFileSync('tmp/mobile-qa/touch-generated.mjs', source);
await import('./touch-generated.mjs');
