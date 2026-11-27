import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const vite=await createServer({configFile:false,server:{middlewareMode:true},resolve:{alias:{"@":process.cwd()+"/src"}}});
try{
 const {readStoredPropertyCardPage}=await vite.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
 const {withPropertyCardDetails}=await vite.ssrLoadModule("/src/lib/parcel-fuel.server.ts");
 const original=globalThis.fetch;
 const hosts=new Set();
 globalThis.fetch=(input,init)=>{
   const host=new URL(typeof input==="string"||input instanceof URL?input:input.url).hostname;
   hosts.add(host);
   assert.equal(host,new URL(process.env.SUPABASE_URL).hostname,"card load should only contact Supabase");
   return original(input,init);
 };
 const mobilePages={};
 for(const [text, offset] of [["",0],["",24],["2 Abbott Ct",0],["1-3-5 Ellis Ct",0]]){
   const start=performance.now();
   const page=await withPropertyCardDetails(await readStoredPropertyCardPage(347,text,offset),347);
   assert.ok(page.cards.length);
   if(!text) mobilePages[offset]={...page,cards:page.cards.map(card=>({...card,properties:{...card.properties,...(card.properties.owner?{owner:"Verified owner"}:{})}}))};
   if(text){
     const exact=page.cards.filter(({properties})=>/#(?:A|B|3|5)$/.test(properties.address));
     assert.equal(exact.length,2);
     for(const card of exact){
       assert.ok(card.properties.owner);
       assert.ok(card.fuel);
       assert.ok(card.heatingType);
     }
   }
   console.log(JSON.stringify({text,offset,cards:page.cards.length,owners:page.cards.filter(c=>c.properties.owner).length,systems:page.cards.filter(c=>c.heatingType).length,fuels:page.cards.filter(c=>c.fuel).length,elapsedMs:Math.round(performance.now()-start),sourceHosts:hosts.size}));
 }
 await writeFile("tmp/mobile-qa/woburn-prepared-pages.json", JSON.stringify(mobilePages));
}finally{await vite.close();}

