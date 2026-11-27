import assert from "node:assert/strict";
import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false},resolve:{alias:{"@":process.cwd()+"/src"}}});
try {
 const {readStoredPropertyCatalog,readStoredExactPropertyMatch,readStoredPropertyCardPage,readStoredCardParcel,readStoredAssessmentByKey}=await vite.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
 const {withSavedParcelAssessment,withPropertyCardDetails}=await vite.ssrLoadModule("/src/lib/parcel-fuel.server.ts");
 const {readBulkParcelFuels}=await vite.ssrLoadModule("/src/lib/bulk-parcel-fuel.server.ts");
 const {getSupabaseAdmin}=await vite.ssrLoadModule("/src/integrations/supabase/client.server.ts");
 const {propertyAddress}=await vite.ssrLoadModule("/src/lib/parcel-scope.ts");
 const {exactPropertyAddress}=await vite.ssrLoadModule("/src/lib/exact-property-address.ts");
 const {PARCEL_SERVICE}=await vite.ssrLoadModule("/src/lib/parcels.ts");
 const {fetchParcelTownDirectory}=await vite.ssrLoadModule("/src/lib/parcels.server.ts");
 const towns=await fetchParcelTownDirectory();
 const names=["Lowell","Boston","Chelsea","Everett","Woburn","Cambridge","Pittsfield","Springfield","Worcester","Barnstable","Nantucket","Provincetown"];
 const native=globalThis.fetch;
 const dbHost=new URL(process.env.SUPABASE_URL).hostname;
 const unexpected=[];
 globalThis.fetch=(input,init)=>{
   const host=new URL(typeof input==="string"||input instanceof URL?input:input.url).hostname;
   if(host!==dbHost){unexpected.push(host);throw Error("External assessor requests disabled for saved coverage verification");}
   return native(input,init);
 };
 const withPage=async(id,text,offset)=>withPropertyCardDetails(readStoredPropertyCardPage(id,text,offset),id);
 for (const name of names){
  const id=towns.find(t=>t.name.toLowerCase()===name.toLowerCase())?.id;
  assert.ok(id,name);
  const start=performance.now();
  const first=await withPage(id,"",0);
  const initialMs=Math.round(performance.now()-start);
  assert.equal(first.cards.length,24,name);
  assert.ok(first.next>=24,name);
  const nextStart=performance.now();
  const next=await withPage(id,"",first.next);
  const nextMs=Math.round(performance.now()-nextStart);
  assert.equal(next.cards.length,24,name);
  assert.ok(next.cards.every(c=>!first.cards.some(x=>x.properties.objectId===c.properties.objectId)),name);
  const catalog=await readStoredPropertyCatalog(id);
  const candidate=catalog.rows.find(r=>r[1]&&r[5]==="residential"&&/^\d{1,4} [A-Z]/.test(r[2])&&propertyAddress(r[2])&&exactPropertyAddress(catalog.rows,r[2]));
  assert.ok(candidate,name);
  const street=await withPage(id,candidate[3],0);
  assert.ok(street.cards.length,name);
  const exact=await readStoredExactPropertyMatch(id,candidate[2]);
  assert.equal(exact?.feature.properties.key,candidate[1],name);
  const card=first.cards.find(c=>c.properties.key&&c.properties.owner&&c.fuel&&c.heatingType)??first.cards.find(c=>c.properties.key);
  const mapStart=performance.now();
  const feature=await readStoredCardParcel(id,card.snapshot.version,card.snapshot.chunk,card.properties.objectId);
  const detail=await withSavedParcelAssessment(feature,card.snapshot.version,card.snapshot.chunk);
  assert.equal(detail.properties.key, card.properties.key, name);
  assert.ok((detail.properties.owner||null)===(card.properties.owner||null),name+" saved owner mismatch");
  const fromMap=await readStoredAssessmentByKey(id,card.properties.key,card.properties.objectId);
  assert.equal(fromMap?.feature.properties.key,card.properties.key,name);
  assert.equal(detail.properties.savedAssessment.heatingType,card.heatingType,name);
  assert.equal(detail.properties.savedAssessment.fuel,card.fuel,name);
  console.log(JSON.stringify({town:name,search:true,page2:true,street:true,exact:true,mapParity:true,initialMs,nextMs,mapMs:Math.round(performance.now()-mapStart),ownerCards:first.cards.filter(c=>c.properties.owner).length,heatCards:first.cards.filter(c=>c.heatingType).length,fuelCards:first.cards.filter(c=>c.fuel).length,hasOfficialDetails:!!detail.properties.savedAssessment.massGis}));
 }
 assert.deepEqual(unexpected,[]);
 console.log(JSON.stringify({outsideSupabaseRequests:unexpected.length,cambridgeVerifiedBulkFuel:(await readBulkParcelFuels(49)).length}));
}finally{await vite.close();}
