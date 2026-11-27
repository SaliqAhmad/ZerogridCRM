import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const v=await createServer({configFile:false,server:{middlewareMode:true,hmr:false},resolve:{alias:{"@":process.cwd()+"/src"}}});
try {
 const {getSupabaseAdmin}=await v.ssrLoadModule("/src/integrations/supabase/client.server.ts");
 const {readCardSupplement,saveCardSupplement}=await v.ssrLoadModule("/src/lib/property-card-supplements.ts");
 const {readStoredPropertyCatalog}=await v.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
 const {date,rows}=JSON.parse(await readFile("tmp/woburn-official-owner-seed.json","utf8"));
 const catalog=await readStoredPropertyCatalog(347);
 const keys=new Set(catalog.rows.flatMap(([,key])=>key?[key]:[]));
 const conflict=new Set();
 const sourceUrl="https://s3.us-east-1.amazonaws.com/download.massgis.digital.mass.gov/shapefiles/l3parcels/L3_SHP_M347_WOBURN.zip";
 const updates={};
 for(const [loc,assessment,value] of rows){
   const key=JSON.stringify([347,loc,assessment]);
   if(!keys.has(key)||conflict.has(key))continue;
   if(updates[key]&&updates[key].value!==value){ conflict.add(key);delete updates[key];continue; }
   updates[key]={value,checkedAt:date,sourceUrl};
 }
 assert.ok(Object.keys(updates).length>=keys.size*0.95);
 const bucket=getSupabaseAdmin().storage.from("massgis-parcel-snapshots");
 const committed=await saveCardSupplement(bucket,"owners",347,updates);
 const saved=await readCardSupplement(bucket,"owners",347);
 console.log({saved:committed,owners:Object.values(saved).filter(x=>x.value).length,verifiedRecords:Object.keys(saved).length,totalAssessmentKeys:keys.size,conflicts:conflict.size});
}finally{await v.close();}
