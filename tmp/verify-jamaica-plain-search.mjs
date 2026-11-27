import assert from "node:assert/strict";
import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const v=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false},resolve:{alias:{"@":process.cwd()+"/src"}}});
try{
 const {readStoredExactPropertyMatch,readStoredPropertyCardPage}=await v.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
 const {searchLocation}=await v.ssrLoadModule("/src/lib/parcels.ts");
 const {withSavedParcelAssessment}=await v.ssrLoadModule("/src/lib/parcel-fuel.server.ts");
 const text="2 BROWNSON TER, JAMAICA PLAIN, MA, 02130";
 const {town,query}=searchLocation(text);
 assert.equal(town,"Boston");
 const found=await readStoredExactPropertyMatch(35,query);
 assert.ok(found);
 assert.equal(found.feature.properties.propertyId,"2003596008");
 const detail=await withSavedParcelAssessment(found.feature,found.version,found.chunk);
 assert.equal(detail.properties.townId,35);
 assert.equal(detail.properties.zip,"02130");
 const street=await readStoredPropertyCardPage(35,"BROWNSON TERRACE",0);
 assert.equal(street.cards.length,8);
 assert.ok(street.cards.some(c=>c.properties.key===detail.properties.key));
 console.log(JSON.stringify({input:text,municipality:town,assessorAddress:detail.properties.address,zip:detail.properties.zip,exactAssessment:true,opensMapWithSavedData:!!detail.properties.savedAssessment,streetMatches:street.cards.length}));
}finally{await v.close();}
