import assert from "node:assert/strict";
import { createServer, loadEnv } from "vite";
Object.assign(process.env, loadEnv("production", process.cwd(), ""));
const vite = await createServer({ configFile: false, server: { middlewareMode: true }, resolve: { alias: { "@": process.cwd() + "/src" } } });
try {
  const { readStoredExactProperty, readStoredPropertyCardPage } = await vite.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
  const { fetchAssessorRecord } = await vite.ssrLoadModule("/src/lib/assessor.server.ts");
  const { parcelFuelObservation, storeParcelFuels, withPropertyCardFuel, readTownParcelFuels } = await vite.ssrLoadModule("/src/lib/parcel-fuel.server.ts");
  const entries = [["2 ABBOTT CT #A", "69_02_12_01", "10712"], ["2 ABBOTT CT #B", "69_02_12_02", "100544"]];
  const observations = await Promise.all(entries.map(async ([address, propertyId, pid]) => {
    const parcel = (await readStoredExactProperty(347, address))?.properties;
    assert.equal(parcel?.address, address);
    assert.equal(parcel.propertyId, propertyId);
    assert.equal(parcel.category, "residential");
    assert.equal(parcel.key, JSON.stringify([347,"F_752736_2996486",propertyId]));
    const record = await fetchAssessorRecord(parcel);
    assert.equal(record.status, "found");
    assert.equal(record.record.url, "https://gis.vgsi.com/woburnma/Parcel.aspx?pid=" + pid);
    const observation = parcelFuelObservation(parcel.key, record);
    assert.equal(observation.fuel, "gas");
    return observation;
  }));
  await storeParcelFuels(observations);
  const [page, town] = await Promise.all([
    readStoredPropertyCardPage(347, "2 ABBOTT CT", 0).then(withPropertyCardFuel),
    readTownParcelFuels(347),
  ]);
  for (const [address, propertyId] of entries) {
    const card = page.cards.find(({ properties }) => properties.address === address);
    const saved = town.rows.find(({ parcel_key }) => parcel_key === card?.properties.key);
    assert.equal(card?.fuel, "gas");
    assert.equal(saved?.fuel, "gas");
    console.log(address, propertyId, "card:", card.fuel, "map:", saved.fuel, saved.source_url);
  }
  assert.equal(page.cards.find(({ properties }) => properties.address === "2 ABBOTT CT")?.fuel, undefined);
  console.log("Shared parcel fuel verified as unknown");
} finally { await vite.close(); }
