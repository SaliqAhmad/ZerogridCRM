import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false},resolve:{alias:{"@":process.cwd()+"/src"}}});
try{
const {readStoredPropertyCatalog}=await vite.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
const {isUnbuiltParcel}=await vite.ssrLoadModule("/src/lib/parcel-fuel.ts");
for(const [id,town] of [[347,"Woburn"],[35,"Boston"],[160,"Lowell"]]){
 const {rows}=await readStoredPropertyCatalog(id);
 const counts={}; for(const x of rows)counts[x[5]]=(counts[x[5]]??0)+1;
 const types=[...new Set(rows.filter(x=>x[5]==="residential"&&/land|mix|vacant|accessory|open space|forestry|camp|group|hotel/i.test(x[4])).map(x=>x[4]))].sort();
 console.log(JSON.stringify({town,counts,examples:rows.slice(0,24).filter(x=>x[5]!=="residential"||isUnbuiltParcel(x[4])).slice(0,8).map(x=>x[4]),residentialOutliers:types}));
}
}finally{await vite.close();}
