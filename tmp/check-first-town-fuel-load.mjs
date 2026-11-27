import assert from "node:assert/strict";
import { createServer, loadEnv } from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const vite=await createServer({ configFile:false,server:{middlewareMode:true},resolve:{alias:{"@":process.cwd()+"/src"}} });
try{
 const {readStoredPropertyCardPage}=await vite.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
 const {withPropertyCardFuel,checkPropertyCardFuel}=await vite.ssrLoadModule("/src/lib/parcel-fuel.server.ts");
 let newKnown=0;
 for(const [town,name,text] of [[347,"Woburn",""],[347,"Woburn","Abbott Ct"],[160,"Lowell","Central St"]]){
   const page=await readStoredPropertyCardPage(town,text,0);
   const before=await withPropertyCardFuel(page,town);
   const start=performance.now();
   const verification=await checkPropertyCardFuel(page,town);
   const after=await withPropertyCardFuel(page,town);
   const known=(page)=>page.cards.filter(x=>x.fuel&&x.fuel!=="unknown").length;
   const added=known(after)-known(before);
   newKnown+=added;
   assert.equal(verification.rows.filter(x=>x.fuel!=="unknown").length,known(after));
   console.log(JSON.stringify({name,text,cards:page.cards.length,savedBefore:known(before),checkedAutomatically:before.fuelPendingKeys.length,newlyVerified:added,unavailable:verification.unavailableKeys.length,seconds:Math.round((performance.now()-start)/100)/10}));
 }
 assert.ok(newKnown>0,"At least one eligible property should be verified without opening the map");
} finally {await vite.close();}
