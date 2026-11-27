import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const v=await createServer({configFile:false,server:{middlewareMode:true,hmr:false},resolve:{alias:{"@":process.cwd()+"/src"}}});
try {
 const {readStoredPropertyCatalog,readStoredPropertyCardPage,readStoredCardParcel}=await v.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
 const {withPropertyCardDetails,readTownParcelFuels}=await v.ssrLoadModule("/src/lib/parcel-fuel.server.ts");
 const {readCardSupplement}=await v.ssrLoadModule("/src/lib/property-card-supplements.ts");
 const {getSupabaseAdmin}=await v.ssrLoadModule("/src/integrations/supabase/client.server.ts");
 const {isUnbuiltParcel,assessorFuel,assessorHeatingType}=await v.ssrLoadModule("/src/lib/parcel-fuel.ts");
 const {fetchAssessorRecord}=await v.ssrLoadModule("/src/lib/assessor.server.ts");
 const townId=347;
 const bucket=getSupabaseAdmin().storage.from("massgis-parcel-snapshots");
 const [catalog,fuel,owners,h,b]=await Promise.all([readStoredPropertyCatalog(townId),readTownParcelFuels(townId),readCardSupplement(bucket,"owners",townId),readCardSupplement(bucket,"heating",townId),readCardSupplement(bucket,"heating-bulk",townId)]);
 const fuels=new Map(fuel.rows.map(x=>[x.parcel_key,x]));
 const heating=(key)=>Boolean(h[key]?.value||b[key]?.value||fuels.get(key)?.heating_type);
 const unique=[...new Map(catalog.rows.filter(x=>x[1]).map(x=>[x[1],x])).values()];
 const residential=unique.filter(x=>(x[5]==="residential"||/mixed use primarily residential/i.test(x[4]))&&!isUnbuiltParcel(x[4]));
 function stats(rows) {
   return {total:rows.length,owner:rows.filter(x=>owners[x[1]]?.value).length,heating:rows.filter(x=>heating(x[1])).length,fuel:rows.filter(x=>fuels.has(x[1])&&fuels.get(x[1]).fuel!=="unknown").length,allThree:rows.filter(x=>owners[x[1]]?.value&&heating(x[1])&&fuels.has(x[1])&&fuels.get(x[1]).fuel!=="unknown").length};
 }
 console.log(JSON.stringify({allAssessments:stats(unique),residentialExcludingRecognizedVacant:stats(residential),woburnBulkHeatingRows:Object.keys(b).length,liveHeatingRows:Object.keys(h).length}));
 for(const offset of [0,24]){
   const p=await withPropertyCardDetails(await readStoredPropertyCardPage(townId,"",offset),townId);
   const counts=(cards)=>({total:cards.length,owner:cards.filter(c=>c.properties.owner).length,heating:cards.filter(c=>c.heatingType).length,fuel:cards.filter(c=>c.fuel).length,allThree:cards.filter(c=>c.properties.owner&&c.heatingType&&c.fuel).length});
   const homes=p.cards.filter(c=>residential.some(x=>x[1]===c.properties.key));
   console.log(JSON.stringify({offset,allCards:counts(p.cards),likelyHomes:counts(homes),homesMissing:homes.filter(c=>!c.heatingType||!c.fuel).map(c=>({address:c.properties.address,type:c.properties.useDescription,heat:c.heatingType??null,fuel:c.fuel??null}))}));
 }
 for(const address of ["2 ABBOTT CT #A","2 ABBOTT CT #B","1-3-5 ELLIS CT #3","1-3-5 ELLIS CT #5"]){
   const normal=(s)=>s.toUpperCase().replace(/\s+/g," ").trim();
   const r=unique.find(x=>normal(x[2])===address);
   const geom=await readStoredCardParcel(townId,catalog.version,r[6],r[0]);
   const sr=await fetchAssessorRecord(geom.properties,fuels.get(r[1])?.source_url);
   console.log(JSON.stringify({address,cardHasOwner:!!owners[r[1]]?.value,geometryHasOwner:!!geom.properties.owner,cardHeat:h[r[1]]?.value??b[r[1]]?.value,cardFuel:fuels.get(r[1])?.fuel,assessorHeat:assessorHeatingType(sr),assessorFuel:assessorFuel(sr),assessorStatus:sr.status}));
 }
 const missing=residential.filter(x=>!heating(x[1])||!fuels.get(x[1])||fuels.get(x[1]).fuel==="unknown");
 const samples=missing.slice(0,10);
 for(let i=0;i<samples.length;i+=2){
  await Promise.all(samples.slice(i,i+2).map(async r=>{
   const [, ,propertyId]=JSON.parse(r[1]);
   const sr=await fetchAssessorRecord({townId,address:r[2],propertyId},fuels.get(r[1])?.source_url);
   console.log(JSON.stringify({sample:r[2],category:r[4],storedHeat:heating(r[1]),storedFuel:fuels.get(r[1])?.fuel??null,assessorStatus:sr.status,assessorHeat:assessorHeatingType(sr),assessorFuel:assessorFuel(sr)}));
  }));
 }
}finally{await v.close();}
