import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { createServer, loadEnv } from "vite";
Object.assign(process.env, loadEnv("production", process.cwd(), ""));
const vite = await createServer({configFile:false, server:{middlewareMode:true}, resolve:{alias:{"@":process.cwd()+"/src"}}});
try {
  const { getSupabaseAdmin } = await vite.ssrLoadModule("/src/integrations/supabase/client.server.ts");
  const { readTownParcelFuels } = await vite.ssrLoadModule("/src/lib/parcel-fuel.server.ts");
  const { propertyAddress } = await vite.ssrLoadModule("/src/lib/parcel-scope.ts");
  const db = getSupabaseAdmin();
  const {data: version, error} = await db.from("town_parcel_snapshots").select("version").eq("town_id",347).single();
  if (error) throw Error("Could not read Woburn snapshot version");
  const [catalog, town, html] = await Promise.all([
    db.storage.from("massgis-parcel-snapshots").download("catalog/v1/347/"+version.version+".json.gz").then(async ({data,error})=>{
      if(error) throw Error("Catalog file unavailable");
      return JSON.parse(gunzipSync(Buffer.from(await data.arrayBuffer())).toString());
    }),
    readTownParcelFuels(347),
    readFile(join(process.env.USERPROFILE,"Downloads","Woburn_Fuel_Map (4).html"),"utf8"),
  ]);
  if(town.unavailable)throw Error("Saved fuel unavailable");
  const source = JSON.parse(html.match(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/)[1]);
  const base = (address) => {
    const parsed = propertyAddress(address.replace(/\s*(?:#\s*|\b(?:APT|UNIT|SUITE)\s+)[A-Z0-9-]+\s*$/i,""));
    return parsed && parsed.number + " " + parsed.street;
  };
  const grouped = source.feat.filter(({n,fb})=>n!==1||Boolean(fb));
  const groupedBases = new Set(grouped.map(({a})=>base(a)).filter(Boolean));
  const saved = new Set(town.rows.filter(({fuel})=>fuel!=="unknown").map(({parcel_key})=>parcel_key));
  const residential = new Set(catalog.filter((row)=>row[1]&&row[5]==="residential").map((row)=>row[1]));
  const candidates = new Set(catalog.filter((row)=>row[1]&&row[5]==="residential"&&groupedBases.has(base(row[2]))).map((row)=>row[1]));
  const missing = (keys) => [...keys].filter((key)=>!saved.has(key)).length;
  console.log(JSON.stringify({residential:residential.size,residentialWithoutVerifiedFuel:missing(residential),groupedExportEntries:grouped.length,groupedCandidates:candidates.size,groupedCandidatesWithoutVerifiedFuel:missing(candidates)}));
}finally{await vite.close();}
