import { createServer, loadEnv } from "vite";
Object.assign(process.env, loadEnv("production", process.cwd(), ""));
const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false},resolve:{alias:{"@":process.cwd()+"/src"}}});
try {
  const {readStoredExactPropertyMatch}=await vite.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
  const {withSavedParcelAssessment}=await vite.ssrLoadModule("/src/lib/parcel-fuel.server.ts");
  const found=await readStoredExactPropertyMatch(35,"2 BROWNSON TE");
  const key=found.feature.properties.propertyId;
  const [saved, raw]=await Promise.all([
    withSavedParcelAssessment(found.feature,found.version,found.chunk),
    (async()=>{
      const endpoint="https://gisportal.boston.gov/arcgis/rest/services/Assessing/properties_boston_gov/MapServer/0/query";
      const params=new URLSearchParams({f:"json",where:"PID='"+key+"'",outFields:"PID,HEAT_TYPE,HEAT_SYSTEM,YR_BUILT",returnGeometry:"false"});
      const response=await fetch(endpoint+"?"+params,{signal:AbortSignal.timeout(12000)});
      return response.json();
    })().catch(error=>({error:error.name})),
  ]);
  console.log(JSON.stringify({assessment:key,storedSystem:saved.properties.savedAssessment?.heatingType??null,storedFuel:saved.properties.savedAssessment?.fuel??null,official:raw.features?.map(x=>x.attributes)??null,sourceError:raw.error??null}));
}finally{await vite.close();}
