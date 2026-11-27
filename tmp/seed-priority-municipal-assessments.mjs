import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const v=await createServer({configFile:false,server:{middlewareMode:true,hmr:false},resolve:{alias:{"@":process.cwd()+"/src"}}});
try {
 const {backfillTownAssessorFuel}=await v.ssrLoadModule("/src/lib/assessor-fuel-backfill.server.ts");
 for(const [id,name] of [[160,"Lowell"],[57,"Chelsea"],[93,"Everett"]]){
   try {console.log(JSON.stringify({name,...await backfillTownAssessorFuel(id)}));}
   catch(error){console.error(name,error.message);process.exitCode=1;}
 }
}finally{await v.close();}
