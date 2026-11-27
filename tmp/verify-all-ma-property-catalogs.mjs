import {createServer,loadEnv} from "vite";
import {promisify} from "node:util";
import {gunzip} from "node:zlib";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false},resolve:{alias:{"@":process.cwd()+"/src"}}});
try{
 const {getSupabaseAdmin}=await vite.ssrLoadModule("/src/integrations/supabase/client.server.ts");
 const {propertyCatalogPath,propertyCatalogRows}=await vite.ssrLoadModule("/src/lib/property-card-catalog.ts");
 const unzip=promisify(gunzip);
 const db=getSupabaseAdmin();
 const storage=db.storage.from("massgis-parcel-snapshots");
 const {data,error}=await db.from("town_parcel_snapshots").select("town_id,version,record_count").order("town_id");
 if(error)throw Error(error.message);
 const statuses=[];
 async function read(town){
   for(let attempt=0;attempt<2;attempt++) {
     try{
       const saved=await storage.download(propertyCatalogPath(town.town_id,town.version));
       if(saved.error||!saved.data)throw Error("catalog download");
       const bytes=await unzip(Buffer.from(await saved.data.arrayBuffer()));
       const rows=propertyCatalogRows.parse(JSON.parse(bytes.toString("utf8")));
       const first=rows.slice(0,24),next=rows.slice(24,48);
       if(!first.length||rows.length>town.record_count||next.some(n=>first.some(f=>f[0]===n[0])))throw Error("catalog pagination");
       statuses.push({town:town.town_id,rows:rows.length,page2:next.length>0});
       return;
     }catch(err){if(attempt===1) statuses.push({town:town.town_id,error:err.message.slice(0,90)});}
   }
 }
 for(let i=0;i<data.length;i+=14)await Promise.all(data.slice(i,i+14).map(read));
 console.log(JSON.stringify({checked:statuses.length,validCatalogs:statuses.filter(x=>!x.error).length,municipalitiesWithPage2:statuses.filter(x=>x.page2).length,errors:statuses.filter(x=>x.error),addressedAssessments:statuses.reduce((a,b)=>a+(b.rows??0),0)}));
}finally{await vite.close();}
