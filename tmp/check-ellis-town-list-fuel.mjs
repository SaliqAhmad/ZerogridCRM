import assert from "node:assert/strict";
import { createServer, loadEnv } from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const vite=await createServer({ configFile:false,server:{middlewareMode:true},resolve:{alias:{"@":process.cwd()+"/src"}} });
try{
 const {readStoredPropertyCardPage}=await vite.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
 const {withPropertyCardFuel,checkPropertyCardFuel,parcelFuelObservation,storeParcelFuels}=await vite.ssrLoadModule("/src/lib/parcel-fuel.server.ts");
 const {fetchAssessorRecord}=await vite.ssrLoadModule("/src/lib/assessor.server.ts");
 const page=await readStoredPropertyCardPage(347,"",0);
 const units=page.cards.filter(c=>/^1-3-5\s+ELLIS CT\s+#(?:3|5)$/.test(c.properties.address));
 assert.equal(units.length,2);
 for(const {properties:{key,address}} of units){
   const [, ,propertyId]=JSON.parse(key);
   const result=await fetchAssessorRecord({townId:347,address,propertyId});
   assert.equal(result.status,"found",address);
   const observation=parcelFuelObservation(key,result);
   assert.notEqual(observation.fuel,"unknown",address);
   assert.ok(await storeParcelFuels([observation],true));
   console.log(address, observation.fuel, observation.source_url);
 }
 const verifiedPage=await withPropertyCardFuel(page,347);
 assert.ok(verifiedPage.cards.filter(({properties})=>units.some(c=>c.properties.key===properties.key)).every(c=>c.fuel&&c.fuel!== "unknown"));
 console.log("Both Ellis Court units are present in the verified saved town list.");
 let newlyVerified=0;
 for(const [town,name,text] of [[347,"Woburn","Allen St"],[347,"Woburn","Arlington Rd"],[160,"Lowell","Market St"]]){
   const page=await readStoredPropertyCardPage(town,text,0);
   const before=await withPropertyCardFuel(page,town);
   const start=performance.now();
   const verification=await checkPropertyCardFuel(page,town);
   const after=await withPropertyCardFuel(page,town);
   const known=(page)=>page.cards.filter(x=>x.fuel&&x.fuel!=="unknown").length;
   const added=known(after)-known(before);
   newlyVerified+=added;
   assert.equal(verification.rows.filter(x=>x.fuel!=="unknown").length,known(after));
   console.log(JSON.stringify({name,text,cards:page.cards.length,savedBefore:known(before),checkedAutomatically:before.fuelPendingKeys.length,newlyVerified:added,unavailable:verification.unavailableKeys.length,seconds:Math.round((performance.now()-start)/100)/10}));
 }
 assert.ok(newlyVerified>0,"At least one eligible property should be verified without opening the map");
} finally {await vite.close();}
