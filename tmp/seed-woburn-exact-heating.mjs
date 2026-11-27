import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const vite=await createServer({configFile:false,server:{middlewareMode:true},resolve:{alias:{"@":process.cwd()+"/src"}}});
try{
 const {backfillTownAssessorFuel}=await vite.ssrLoadModule("/src/lib/assessor-fuel-backfill.server.ts");
 console.log(JSON.stringify({town:"Woburn",...(await backfillTownAssessorFuel(347,["2 Abbott Ct #A","2 Abbott Ct #B","1-3-5 Ellis Ct #3","1-3-5 Ellis Ct #5"]))}));
}finally{await vite.close();}
