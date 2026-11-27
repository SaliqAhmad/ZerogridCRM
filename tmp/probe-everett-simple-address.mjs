import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const v=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false},resolve:{alias:{"@":process.cwd()+"/src"}}});
try {
 const {readStoredPropertyCatalog}=await v.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
 const {isUnbuiltParcel}=await v.ssrLoadModule("/src/lib/parcel-fuel.ts");
 const c=await readStoredPropertyCatalog(93);
 const row=c.rows.find(x=>x[1]&&x[5]==="residential"&&/^\d+ [A-Z][A-Z ]+$/.test(x[2])&&/single family/i.test(x[4])&&!isUnbuiltParcel(x[4]));
 const [, ,propId]=JSON.parse(row[1]);
 const street=row[2].match(/^(\d+)\s+(.+)$/);
 const body=new URLSearchParams({SearchStreetNumber:street[1],SearchStreetName:street[2],PageSize:"10"});
 const r=await fetch("https://everett.patriotproperties.com/SearchResults.asp",{method:"POST",body,signal:AbortSignal.timeout(10000)});
 const html=await r.text();
 const link=[...html.matchAll(/href="(Summary\.asp\?AccountNumber=\d+&amp;Card=\d+)"/gi)].map(x=>x[1].replace("&amp;","&"))[0];
 console.log({address:row[2],propId,status:r.status,link});
 if(link){
  for(const path of [link,link.replace(/^Summary/i,"Interior")]){
    const req=await fetch(new URL(path,"https://everett.patriotproperties.com"),{signal:AbortSignal.timeout(10000)});
    const body=await req.text();
    for(const match of body.matchAll(/(?:parcel id|account number|heating type|heating fuel|heat type|heat fuel|heating system|property location)[\s\S]{0,55}/gi))console.log(match[0].replace(/\s+/g," "));
  }
 }
}finally{await v.close();}

