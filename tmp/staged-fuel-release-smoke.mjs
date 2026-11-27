import assert from "node:assert/strict";
import { loadEnv } from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const {default:app}=await import("./property-explorer-release/.vercel/output/functions/__server.func/index.mjs");
for(const [path,expected] of [["/",200],["/api/internal/household-refresh",401],["/api/internal/monthly-household-refresh/0",401]]) {
  const response=await app.fetch(new Request("http://localhost"+path));
  assert.equal(response.status,expected,path);
  console.log(path,response.status);
}
