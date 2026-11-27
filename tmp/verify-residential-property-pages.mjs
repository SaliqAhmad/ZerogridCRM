import assert from "node:assert/strict";
import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false},resolve:{alias:{"@":process.cwd()+"/src"}}});
try{
 const {readStoredPropertyCardPage}=await vite.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
 for(const [id,town] of [[347,"Woburn"],[35,"Boston"],[160,"Lowell"]]){
  const first=await readStoredPropertyCardPage(id,"",0,true);
  const second=await readStoredPropertyCardPage(id,"",first.next,true);
  assert.equal(first.cards.length,24);
  assert.equal(second.cards.length,24);
  const records=[...first.cards,...second.cards];
  assert.equal(new Set(records.map(c=>c.properties.objectId)).size,48);
  assert.ok(records.every(c=>c.properties.category==="residential"&&!/vacant|residential land|accessory land|mixed.use/i.test(c.properties.useDescription)));
  console.log(JSON.stringify({town,residentialCards:records.length,examples:[...new Set(records.map(c=>c.properties.useDescription))].slice(0,7)}));
 }
}finally{await vite.close();}
