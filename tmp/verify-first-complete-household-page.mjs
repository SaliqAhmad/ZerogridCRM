import assert from "node:assert/strict";
import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const vite=await createServer({configFile:false,server:{middlewareMode:true},resolve:{alias:{"@":process.cwd()+"/src"}}});
try {
 const {readStoredPropertyCardPage}=await vite.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
 const {withPropertyCardOwners}=await vite.ssrLoadModule("/src/lib/property-card-owners.server.ts");
 const {withPropertyCardDetails}=await vite.ssrLoadModule("/src/lib/parcel-fuel.server.ts");
 for(const [id,name] of [[347,"Woburn"],[160,"Lowell"],[35,"Boston"],[57,"Chelsea"],[93,"Everett"]]){
  const page=await readStoredPropertyCardPage(id,"",0);
  const start=performance.now();
  const resolved=await withPropertyCardOwners(page,id);
  const count=resolved.cards.filter(c=>c.properties.owner).length;
  assert.ok(count>= (id===93 ? 6 : 24),name);
  console.log({name,cards:page.cards.length,owners:count,seconds:Math.round((performance.now()-start)/100)/10});
 }
 const start=performance.now();
 const details=await withPropertyCardDetails(await readStoredPropertyCardPage(347,"2 Abbott Ct #A",0),347);
 const card=details.cards.find(c=>c.properties.address==="2 ABBOTT CT #A");
 assert.ok(card.properties.owner);
 assert.equal(card.fuel,"gas");
 assert.equal(card.heatingType,"Ducted forced air");
 console.log({completeCard:"2 Abbott Ct #A",ownerPresent:true,system:card.heatingType,fuel:card.fuel,seconds:Math.round((performance.now()-start)/100)/10});
}finally{await vite.close();}
