import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const v=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false},resolve:{alias:{"@":process.cwd()+"/src"}}});
try{
 const {readStoredPropertyCardPage}=await v.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
 const {withPropertyCardDetails}=await v.ssrLoadModule("/src/lib/parcel-fuel.server.ts");
 const {isUnbuiltParcel}=await v.ssrLoadModule("/src/lib/parcel-fuel.ts");
 const {backfillTownAssessorFuel}=await v.ssrLoadModule("/src/lib/assessor-fuel-backfill.server.ts");
 for(const [id,name] of [[160,"Lowell"],[57,"Chelsea"]]){
   const pages=await Promise.all([0,24].map(async offset=>withPropertyCardDetails(await readStoredPropertyCardPage(id,"",offset),id)));
   const addresses=pages.flatMap(p=>p.cards).filter(c=>c.properties.category==="residential"&&!isUnbuiltParcel(c.properties.useDescription)&&!c.heatingType).map(c=>c.properties.address);
   console.log({town:name,requested:addresses.length,...await backfillTownAssessorFuel(id,addresses,24)});
 }
}finally{await v.close();}
