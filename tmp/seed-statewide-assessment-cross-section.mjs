import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false},resolve:{alias:{"@":process.cwd()+"/src"}}});
try{
 const {fetchParcelTownDirectory}=await vite.ssrLoadModule("/src/lib/parcels.server.ts");
 const {refreshMassGisAssessments}=await vite.ssrLoadModule("/src/lib/massgis-assessment-import.server.ts");
 const towns=await fetchParcelTownDirectory();
 for(const name of ["Pittsfield","Barnstable","Nantucket","Cambridge"]){
    const id=towns.find(x=>x.name.toLowerCase()===name.toLowerCase())?.id;
    if(!id) throw Error("Missing official town identifier for "+name);
    try {console.log(JSON.stringify({name,id,...await refreshMassGisAssessments(id)}));}
    catch(error){console.error(name,error.message);process.exitCode=1;}
 }
}finally{await vite.close();}
