import assert from "node:assert/strict";
import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const vite=await createServer({configFile:false,server:{middlewareMode:true},resolve:{alias:{"@":process.cwd()+"/src"}}});
try{
 const {readStoredPropertyCardPage}=await vite.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
 const {withPropertyCardFuel,parcelFuelObservation}=await vite.ssrLoadModule("/src/lib/parcel-fuel.server.ts");
 const {fetchAssessorRecord}=await vite.ssrLoadModule("/src/lib/assessor.server.ts");
 const {withPropertyCardOwners}=await vite.ssrLoadModule("/src/lib/property-card-owners.server.ts");
 const page=await withPropertyCardOwners(await readStoredPropertyCardPage(347,"2 Abbott Ct",0),347);
 const cards=await withPropertyCardFuel(page,347);
 const unit=cards.cards.find(({properties})=>properties.address==="2 ABBOTT CT #A");
 assert.ok(unit.properties.owner?.trim());
 assert.equal(unit.fuel,"gas");
 const [townId,,propertyId]=JSON.parse(unit.properties.key);
 const record=await fetchAssessorRecord({townId,propertyId,address:unit.properties.address});
 const heating=parcelFuelObservation(unit.properties.key,record);
 assert.equal(record.status,"found");
 assert.ok(heating.heating_type);
 console.log(JSON.stringify({address:unit.properties.address,ownerAvailable:true,fuel:unit.fuel,heatingSystem:heating.heating_type}));
}finally{await vite.close();}
