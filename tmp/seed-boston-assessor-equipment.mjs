import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const v=await createServer({configFile:false,server:{middlewareMode:true,hmr:false},resolve:{alias:{"@":process.cwd()+"/src"}}});
try {
 const {refreshBostonElectricFuel}=await v.ssrLoadModule("/src/lib/bulk-parcel-fuel.server.ts");
 console.log(JSON.stringify(await refreshBostonElectricFuel({apply:true})));
}finally{await v.close();}
