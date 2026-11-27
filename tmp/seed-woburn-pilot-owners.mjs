import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const vite=await createServer({configFile:false,server:{middlewareMode:true},resolve:{alias:{"@":process.cwd()+"/src"}}});
try{
 const {refreshHouseholdCardOwners}=await vite.ssrLoadModule("/src/lib/household-card-refresh.server.ts");
 console.log(JSON.stringify({town:"Woburn pilot pages",...(await refreshHouseholdCardOwners(347,5))}));
}finally{await vite.close();}

