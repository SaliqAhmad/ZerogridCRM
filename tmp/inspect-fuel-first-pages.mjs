import { createServer,loadEnv } from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const vite=await createServer({configFile:false,server:{middlewareMode:true},resolve:{alias:{"@":process.cwd()+"/src"}}});
try{
 const {readStoredPropertyCardPage,readStoredPropertyCatalog}=await vite.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
 const {withPropertyCardFuel}=await vite.ssrLoadModule("/src/lib/parcel-fuel.server.ts");
 for(const [town,name] of [[347,"Woburn"],[160,"Lowell"]]){
   const first=await readStoredPropertyCardPage(town,"",0);
   const found=await withPropertyCardFuel(first,town);
   console.log(name,JSON.stringify(found.cards.map(({properties:p,fuel})=>[p.address,p.category,p.useDescription,fuel??"-",!!p.key])));
   const catalog=await readStoredPropertyCatalog(town);
   const list=catalog.rows.filter(row=>row[5]==="residential"&&/ #[A-Z0-9-]+$/i.test(row[2]));
   console.log("Unit streets candidates", [...new Set(list.map(row=>row[3]))].slice(0,10));
 }
}finally{await vite.close();}
