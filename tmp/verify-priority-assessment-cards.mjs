import assert from "node:assert/strict";
import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const v=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false},resolve:{alias:{"@":process.cwd()+"/src"}}});
try{
 const {readStoredPropertyCatalog,readStoredPropertyCardPage,readStoredCardParcel}=await v.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
 const {withSavedParcelAssessment,withPropertyCardDetails}=await v.ssrLoadModule("/src/lib/parcel-fuel.server.ts");
 const {readMassGisAssessmentChunk}=await v.ssrLoadModule("/src/lib/property-assessment-store.server.ts");
 const {isUnbuiltParcel}=await v.ssrLoadModule("/src/lib/parcel-fuel.ts");
 const nativeFetch=globalThis.fetch;
 const dbHost=new URL(process.env.SUPABASE_URL).hostname;
 const wrongHosts=[];
 globalThis.fetch=(input,init)=>{
   const host=new URL(typeof input==="string"||input instanceof URL?input:input.url).hostname;
   if(host!==dbHost) {wrongHosts.push(host);throw Error("Expected saved-data-only path");}
   return nativeFetch(input,init);
 };
 for(const [townId, town] of [[160,"Lowell"],[35,"Boston"],[57,"Chelsea"],[93,"Everett"]]){
   const catalog=await readStoredPropertyCatalog(townId);
   const pages=await Promise.all([0,24].map(async offset=>withPropertyCardDetails(await readStoredPropertyCardPage(townId,"",offset),townId)));
   const cards=pages.flatMap(p=>p.cards);
   const matches=cards.filter(({properties})=>properties.owner&&properties.category==="residential"&&!isUnbuiltParcel(properties.useDescription));
   const card=matches.find(c=>c.heatingType&&c.fuel)??matches[0]??cards.find(c=>c.properties.owner);
   const {version,chunk}=card.snapshot;
   const feature=await readStoredCardParcel(townId,version,chunk,card.properties.objectId);
   const mapped=await withSavedParcelAssessment(feature,version,chunk);
   const assessment=mapped.properties.savedAssessment;
   assert.equal(mapped.properties.owner,card.properties.owner,town);
   assert.equal(assessment.heatingType,card.heatingType,town);
   assert.equal(assessment.fuel,card.fuel,town);
   assert.ok(assessment.massGis.fields["PROP_ID"],town);
   console.log(JSON.stringify({town,cards:cards.length,owners:cards.filter(c=>c.properties.owner).length,systems:cards.filter(c=>c.heatingType).length,fuel:cards.filter(c=>c.fuel).length,mapFields:Object.keys(assessment.massGis.fields).length,mapParity:true}));
   if(townId===35){
     let count=0;
     const chunks=[...new Set(catalog.rows.filter(row=>/^(?:ASHMONT|TALBOT|DORCHESTER|FIELDS CORNER)/i.test(row[3])).map(row=>row[6]))].slice(0,5);
     for(const index of chunks){
       const part=await readMassGisAssessmentChunk(townId,catalog.version,index);
       count+=Object.values(part?.records??{}).filter(fields=>/^DORCHESTER\b/i.test(fields.CITY)||/^(02122|02124|02125)$/.test(fields.ZIP)).length;
     }
     assert.ok(count>0);
     console.log(JSON.stringify({town:"Dorchester",areaSample:count,checkedAssessmentChunks:chunks.length}));
   }
 }
 assert.deepEqual(wrongHosts,[]);
}finally{await v.close();}
