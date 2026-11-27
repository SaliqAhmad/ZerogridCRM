import { build } from "vite";
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const root=resolve("tmp/mobile-qa/whole-town-live-qa");
mkdirSync(root,{recursive:true});
const input=resolve(root,"adapter.ts");
writeFileSync(input, 'export {readTownParcelSnapshot} from "@/lib/parcel-town-snapshot.server"; export {readTownSnapshotPages} from "@/lib/parcel-town-snapshot-download"; export {fetchParcelTownDirectory} from "@/lib/parcels.server";');
await build({configFile:false,root,publicDir:false,resolve:{alias:{"@":resolve("src")}},build:{ssr:input,outDir:resolve(root,"server")}});
const {readTownParcelSnapshot,readTownSnapshotPages,fetchParcelTownDirectory} = await import(pathToFileURL(resolve(root,"server/adapter.js")));
const directory=await fetchParcelTownDirectory();
assert.equal(directory.length,351);
for(const [id,name] of [[347,"Woburn"],[35,"Boston"]]){
  const start=Date.now();
  const snapshot=await readTownParcelSnapshot(id);
  const ids=new Set();
  let nextFile=0;
  await Promise.all(Array.from({length:Math.min(10,snapshot.urls.length)},async()=>{
    while(nextFile<snapshot.urls.length){
      const offset=nextFile++;
      const page=await readTownSnapshotPages(snapshot,offset,AbortSignal.timeout(25000),1,false);
      for(const feature of page.features){
        assert.equal(feature.properties.townId,id);
        ids.add(feature.properties.objectId);
      }
    }
  }));
  assert.equal(ids.size,snapshot.recordCount);
  console.log(JSON.stringify({name,assessments:ids.size,files:snapshot.urls.length,seconds:Math.round((Date.now()-start)/100)/10}));
}

