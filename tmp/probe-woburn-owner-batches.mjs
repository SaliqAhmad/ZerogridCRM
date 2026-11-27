import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const v=await createServer({configFile:false,server:{middlewareMode:true},resolve:{alias:{"@":process.cwd()+"/src"}}});
try {
 const {getSupabaseAdmin}=await v.ssrLoadModule("/src/integrations/supabase/client.server.ts");
 const {readCardSupplement}=await v.ssrLoadModule("/src/lib/property-card-supplements.ts");
 const {readStoredPropertyCatalog}=await v.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
 const {PARCEL_SERVICE}=await v.ssrLoadModule("/src/lib/parcels.ts");
 const catalog=await readStoredPropertyCatalog(347);
 const ids=catalog.rows.map(x=>x[0]).sort((a,b)=>a-b);
 const bucket=getSupabaseAdmin().storage.from("massgis-parcel-snapshots");
 console.log("private saved data counts", await Promise.all(["owners","heating","heating-bulk"].map(async kind=>[kind,Object.keys(await readCardSupplement(bucket,kind,347)).length])));
 const probes=[
 ["range", {where:"TOWN_ID=347 AND OBJECTID>"+(ids[0]-1)+" AND OBJECTID<="+ids[499], orderByFields:"OBJECTID ASC",resultRecordCount:"500"}],
 ["ids100", {objectIds:ids.slice(0,100).join(",")}],
 ["ids200", {objectIds:ids.slice(0,200).join(",")}],
 ["ids400", {objectIds:ids.slice(0,400).join(",")}],
 ];
 for (const [name,query] of probes){
  const start=Date.now();
  try {
   const p=new URLSearchParams({ f:"json",outFields:"OBJECTID,TOWN_ID,LOC_ID,PROP_ID,OWNER1",returnGeometry:"false",...query });
   const response=await fetch(PARCEL_SERVICE+"/query?"+p,{signal:AbortSignal.timeout(15000)});
   const data=await response.json();
   console.log(name,response.status,data.features?.length,data.error?.message,(Date.now()-start)/1000);
  }catch(err){console.log(name,err.name,(Date.now()-start)/1000);}
 }
}finally{await v.close();}
