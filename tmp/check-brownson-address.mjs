import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const v=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false},resolve:{alias:{"@":process.cwd()+"/src"}}});
try{
const {readStoredPropertyCatalog,readStoredExactPropertyMatch}=await v.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
const {searchLocation,PARCEL_SERVICE}=await v.ssrLoadModule("/src/lib/parcels.ts");
const input="2 BROWNSON TER, JAMAICA PLAIN, MA, 02130";
const catalog=await readStoredPropertyCatalog(35);
console.log(JSON.stringify({parsed:searchLocation(input),nearby:catalog.rows.filter(x=>/BROWNSON/.test(x[2])).map(x=>[x[2],x[1]]),exact:!!await readStoredExactPropertyMatch(35,"2 BROWNSON TER")}));
const p=new URLSearchParams({f:"json",where:"TOWN_ID=35 AND UPPER(SITE_ADDR) LIKE '%BROWNSON%'",outFields:"TOWN_ID,SITE_ADDR,PROP_ID,CITY,ZIP",returnGeometry:"false",resultRecordCount:"40"});
const response=await fetch(PARCEL_SERVICE+"/query?"+p,{signal:AbortSignal.timeout(16000)});
const data=await response.json();
console.log(JSON.stringify({sourceStatus:response.status,features:data.features?.map(x=>x.attributes),error:data.error?.message}));
}finally{await v.close();}
