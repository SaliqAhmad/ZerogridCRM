import { build } from "../../node_modules/vite/dist/node/index.js";
import react from "../../node_modules/@vitejs/plugin-react/dist/index.js";
import tailwind from "../../node_modules/@tailwindcss/vite/dist/index.mjs";
import { chromium } from "./node_modules/playwright-core/index.mjs";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const root=resolve("tmp/mobile-qa"),out=resolve(root,"invitation-dist");
writeFileSync(resolve(root,"invitation.html"),'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/invitation.tsx"></script>');
writeFileSync(resolve(root,"invitation.tsx"),`
import React from 'react';import {createRoot} from 'react-dom/client';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {ManualInvitePage} from '@/components/app/manual-invite';
import '@/styles.css';
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><ManualInvitePage token={'a'.repeat(64)}/></QueryClientProvider>);
`);
const mocks={
  "@tanstack/react-start":"export const useServerFn=fn=>fn;",
  "@tanstack/react-router":`import React from 'react';export const Link=({to,...props})=>React.createElement('a',{href:to,...props});export const useNavigate=()=>async()=>{window.joined=true};`,
  "@/lib/auth.functions":"export const getPasswordResetRedirect=async()=> 'https://crm-preview.test/auth/reset-password';",
  "@/lib/manual-invitations.functions":`
    export const inspectManualInvitation=async()=>{if(location.search.includes('expired'))throw Error('Expired');return {email:'invited@example.test',fullName:'Patrick Cyr',expiresAt:'2099-01-01'}};
    export const registerFromInvitation=async()=>{window.registrations=(window.registrations??0)+1;const mode=new URL(location.href).searchParams.get('mode');if(mode==='new')return {email:'invited@example.test'};return {email:'invited@example.test',outcome:mode==='partial'?'acceptance_pending':'existing_account'};};
    export const acceptSignedInInvitation=async()=>{window.accepts=(window.accepts??0)+1;};
  `,
  "@/integrations/supabase/client":`
    let listener;
    export const supabase={auth:{
      getSession:async()=>({data:{session:location.search.includes('wrong')?{user:{email:'other@example.test'}}:null}}),
      onAuthStateChange:fn=>{listener=fn;return {data:{subscription:{unsubscribe(){}}}}},
      signInWithPassword:async params=>{window.login=params.email;window.signins=(window.signins??0)+1;if(window.failSignIn)return {error:{code:'invalid_credentials'}};listener?.('SIGNED_IN',{user:{email:params.email}});return {error:null};},
      signOut:async params=>{window.signoutScope=params.scope;listener?.('SIGNED_OUT',null);return {error:null};},
      resetPasswordForEmail:async(email,options)=>{window.recovery={email,options};return {error:window.failRecovery?{status:500,message:'Provider failed'}:null};}
    }};
  `,
};
const plugin={name:"invite-fixture",enforce:"pre",resolveId(id){const match=Object.keys(mocks).find(key=>key===id || (key.startsWith("@/") && id.replaceAll("\\","/").replace(/\.tsx?$/,"").endsWith("/src/"+key.slice(2))));if(match)return "\0invite:"+match;},load(id){if(id.startsWith("\0invite:"))return mocks[id.slice(8)];}};
await build({root,configFile:false,plugins:[plugin,react(),tailwind()],resolve:{alias:{"@":resolve("src")}},build:{outDir:out,rollupOptions:{input:resolve(root,"invitation.html")}}});
const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
try{
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:900},isMobile:width<500,hasTouch:width<500});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.hostname!=='crm-preview.test')return route.abort();
    if(!/\.(html|js|css)$/.test(url.pathname))return route.fulfill({status:404});
    return route.fulfill({path:out+url.pathname});
  });
  async function open(mode){await page.goto('https://crm-preview.test/invitation.html?mode='+mode+'#invite='+'a'.repeat(64));}
  async function create(){await page.getByLabel('Choose a password').fill('sample-password');await page.getByLabel('Confirm password').fill('sample-password');await page.getByRole('button',{name:'Create account and join'}).click();}
  await open('existing');await create();
  await page.getByText('An account already exists for this email.',{exact:false}).waitFor();
  assert.equal(await page.getByLabel('Your existing password').inputValue(),'');
  assert.equal(await page.getByLabel('Confirm password').count(),0);
  await page.getByRole('button',{name:'Forgot password? Send a reset link'}).click();
  await page.getByText('If this email can receive password recovery messages,',{exact:false}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.recovery),{email:'invited@example.test',options:{redirectTo:'https://crm-preview.test/auth/reset-password'}});
  assert(await page.evaluate(()=>location.hash.includes('invite=')));
  await page.evaluate(()=>{window.failRecovery=true});
  await page.getByRole('button',{name:'Forgot password? Send a reset link'}).click();
  await page.getByRole('alert').filter({hasText:'could not request a password reset'}).waitFor();
  assert.equal(await page.getByText('If this email can receive password recovery messages,',{exact:false}).count(),0);
  await page.evaluate(()=>{window.failSignIn=true});
  await page.getByLabel('Your existing password').fill('wrong-password');
  await page.getByRole('button',{name:'Sign in and join'}).click();
  await page.getByRole('alert').filter({hasText:'Sign-in failed'}).waitFor();
  assert.equal(await page.evaluate(()=>window.accepts??0),0);
  await page.evaluate(()=>{window.failSignIn=false});
  await page.getByLabel('Your existing password').fill('existing-password');
  await page.getByRole('button',{name:'Sign in and join'}).click();
  await page.waitForFunction(()=>window.joined);
  assert.equal(await page.evaluate(()=>window.login),'invited@example.test');
  assert.equal(await page.evaluate(()=>window.accepts),1);
  await open('wrong');await page.getByText('You are signed in as',{exact:false}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Accept invitation',exact:true}).count(),0);
  await page.getByRole('button',{name:'Switch account'}).click();
  await page.getByLabel('Choose a password').waitFor();
  assert.equal(await page.evaluate(()=>window.signoutScope),'local');
  await open('new');await create();
  await page.getByText('Your account is ready',{exact:false}).waitFor();
  assert.equal(await page.evaluate(()=>window.registrations),1);
  assert.equal(await page.evaluate(()=>location.hash),'');
  await open('partial');await create();
  await page.getByText('Your account was created, but joining could not be completed.',{exact:false}).waitFor();
  await page.getByLabel('Your existing password').fill('sample-password');
  await page.getByRole('button',{name:'Sign in and join'}).click();
  await page.waitForFunction(()=>window.joined);
  assert.equal(await page.evaluate(()=>window.registrations),1);
  await open('expired');
  await page.getByRole('alert').filter({hasText:'cannot be verified'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Create account and join'}).count(),0);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS invitation signup, existing account, recovery errors, password retry, account switching, partial signup and expired links at '+width+'px');
 }
}finally{await browser.close();}
