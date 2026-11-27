import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const v=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false},resolve:{alias:{"@":process.cwd()+"/src"}}});
try{
 const {getSupabaseAdmin}=await v.ssrLoadModule("/src/integrations/supabase/client.server.ts");
 const {readSourceRevision}=await v.ssrLoadModule("/scripts/refresh-town-parcels.mjs");
 const supabase=getSupabaseAdmin();
 const bucket=supabase.storage.from("massgis-parcel-snapshots");
 const [manifests,ownerFiles,assessmentFolders,heating,bulkHeating,revision]=await Promise.all([
   supabase.from("town_parcel_snapshots").select("town_id,version,record_count,checked_at,source_revision").order("town_id"),
   bucket.list("card-details/v1/owners",{limit:1000}),
   bucket.list("assessor/v1/massgis",{limit:1000}),
   bucket.list("card-details/v1/heating",{limit:1000}),
   bucket.list("card-details/v1/heating-bulk",{limit:1000}),
   readSourceRevision(fetch).catch(()=>null)
 ]);
 for(const result of [manifests,ownerFiles,assessmentFolders,heating,bulkHeating]) if(result.error) throw Error(result.error.message);
 const versions=manifests.data;
 const inFiles=(result)=>result.data.map(x=>Number(x.name.split(".")[0])).filter(x=>x>0).sort((a,b)=>a-b);
 const expected=Array.from({length:351},(_,i)=>i+1);
 const catalogMissing=[];
 for(let i=0;i<versions.length;i+=12){
   await Promise.all(versions.slice(i,i+12).map(async x=>{
      const exists=await bucket.info("catalog/v1/"+x.town_id+"/"+x.version+".json.gz");
      if(!exists.data||exists.error) catalogMissing.push({townId:x.town_id,error:exists.error?.message});
   }));
 }
 const folders=inFiles(assessmentFolders);
 const full=[];
 for(const id of folders){
  const version=versions.find(row=>row.town_id===id)?.version;
  const list=await bucket.list("assessor/v1/massgis/"+id+"/"+version,{limit:1000});
  full.push({id,assessmentChunks:list.data?.filter(x=>/^\d+\.json\.gz$/.test(x.name)).length,completed:list.data?.some(x=>x.name==="manifest.json.gz")});
 }
 console.log(JSON.stringify({expected:351,manifests:versions.length,missingManifests:expected.filter(id=>!versions.some(x=>x.town_id===id)),records:versions.reduce((a,b)=>a+b.record_count,0),oldestCheck:versions.map(x=>x.checked_at).sort()[0],newestCheck:versions.map(x=>x.checked_at).sort().at(-1),sourceRevision:revision,currentWithSourceRevision:revision?versions.filter(x=>x.source_revision>=revision).length:null,catalogMissing,owners:inFiles(ownerFiles),assessmentCoverage:full,municipalHeating:inFiles(heating),bulkHeating:inFiles(bulkHeating)}));
}finally{await v.close();}
