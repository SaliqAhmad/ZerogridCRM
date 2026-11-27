import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const v=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false},resolve:{alias:{"@":process.cwd()+"/src"}}});
try {
 const {readStoredPropertyCatalog}=await v.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
 const {fetchAssessorRecord}=await v.ssrLoadModule("/src/lib/assessor.server.ts");
 const {isUnbuiltParcel,assessorHeatingType,assessorFuel}=await v.ssrLoadModule("/src/lib/parcel-fuel.ts");
 const c=await readStoredPropertyCatalog(57);
 const seen=new Set();
 const candidates=c.rows.filter(x=>x[1]&&x[5]==="residential"&&/^\d+\s/.test(x[2])&&!isUnbuiltParcel(x[4])&&!seen.has(x[3])&&seen.add(x[3])).slice(0,8);
 for (let i=0;i<candidates.length;i+=2) await Promise.all(candidates.slice(i,i+2).map(async row=>{
  const [, ,propertyId]=JSON.parse(row[1]);
  const record=await fetchAssessorRecord({townId:57,address:row[2],propertyId});
  console.log({address:row[2],propertyId,status:record.status,heat:assessorHeatingType(record),fuel:assessorFuel(record)});
 }));
}finally{await v.close();}
