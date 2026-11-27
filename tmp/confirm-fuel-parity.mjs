import { createServer, loadEnv } from "vite";
import assert from "node:assert/strict";
Object.assign(process.env, loadEnv("production", process.cwd(), ""));
const vite = await createServer({ configFile:false, server:{middlewareMode:true}, resolve:{alias:{"@":process.cwd()+"/src"}} });
try {
  const { backfillTownAssessorFuel } = await vite.ssrLoadModule("/src/lib/assessor-fuel-backfill.server.ts");
  const { readStoredPropertyCardPage } = await vite.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
  const { withPropertyCardFuel, readTownParcelFuels } = await vite.ssrLoadModule("/src/lib/parcel-fuel.server.ts");
  const result = await backfillTownAssessorFuel(347);
  console.log("Woburn scheduled backfill code:", JSON.stringify(result));
  for (const [id, name, text] of [[347,"Woburn","2 Abbott Ct"],[160,"Lowell","Central St"],[35,"Boston","Washington St"],[57,"Chelsea","Broadway"],[93,"Everett","Broadway"]]) {
    const stored = await readStoredPropertyCardPage(id,text,0);
    assert.ok(stored?.cards.length,name);
    const [page,town] = await Promise.all([withPropertyCardFuel(stored),readTownParcelFuels(id)]);
    assert.ok(!page.fuelUnavailable && !town.unavailable,name);
    const saved = new Map(town.rows.map(({parcel_key,fuel})=>[parcel_key,fuel]));
    for (const card of page.cards) assert.equal(card.fuel ?? "unknown",saved.get(card.properties.key) ?? "unknown",name);
    if (id===347) assert.equal(page.cards.find(c=>c.properties.address==="2 ABBOTT CT #B")?.fuel,"gas");
    console.log(name, page.cards.length, "list/map matches,",page.cards.filter(c=>c.fuel).length,"known");
  }
} finally { await vite.close(); }
