import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const vite=await createServer({configFile:false,server:{middlewareMode:true},resolve:{alias:{"@":process.cwd()+"/src"}}});
try{
 const {readStoredPropertyCardPage}=await vite.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
 const {withPropertyCardFuel,parcelFuelObservation}=await vite.ssrLoadModule("/src/lib/parcel-fuel.server.ts");
 const {fetchAssessorRecord}=await vite.ssrLoadModule("/src/lib/assessor.server.ts");
 const {getSupabaseAdmin}=await vite.ssrLoadModule("/src/integrations/supabase/client.server.ts");
 const page=await readStoredPropertyCardPage(347,"Arlington Rd",0);
 const eligible=await withPropertyCardFuel(page,347);
 const observations=[];
 for(const c of page.cards.filter(c=>eligible.fuelPendingKeys.includes(c.properties.key))){
   const {key,address}=c.properties, [townId,,propertyId]=JSON.parse(key);
   const result=await fetchAssessorRecord({townId,propertyId,address});
   if(result.status!=="unavailable")observations.push(parcelFuelObservation(key,result)??{parcel_key:key,fuel:"unknown",source_url:null,checked_at:new Date().toISOString()});
 }
 for(const rows of [observations.filter(r=>r.fuel!=="unknown"),observations.filter(r=>r.fuel==="unknown")]){
   if(!rows.length)continue;
   const {data,error,status}=await getSupabaseAdmin().from("parcel_heating_fuel").upsert(rows,{onConflict:"parcel_key",ignoreDuplicates:true}).select("parcel_key");
   console.log({observations:rows.length,unique:new Set(rows.map(r=>r.parcel_key)).size,status,code:error?.code,message:error?.message,inserted:data?.length});
 }
} finally {await vite.close();}
