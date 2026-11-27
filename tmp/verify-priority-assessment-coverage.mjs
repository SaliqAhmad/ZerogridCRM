import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const v=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false},resolve:{alias:{"@":process.cwd()+"/src"}}});
try {
 const {readStoredPropertyCatalog,readStoredCardParcel}=await v.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
 const {readMassGisAssessmentChunk}=await v.ssrLoadModule("/src/lib/property-assessment-store.server.ts");
 const {withSavedParcelAssessment,readTownParcelFuels}=await v.ssrLoadModule("/src/lib/parcel-fuel.server.ts");
 const {getSupabaseAdmin}=await v.ssrLoadModule("/src/integrations/supabase/client.server.ts");
 const {readCardSupplement}=await v.ssrLoadModule("/src/lib/property-card-supplements.ts");
 const bucket=getSupabaseAdmin().storage.from("massgis-parcel-snapshots");
 for(const [id,name] of [[160,"Lowell"],[35,"Boston"],[57,"Chelsea"],[93,"Everett"]]){
  const [catalog,owner,system,bulk,fuels]=await Promise.all([readStoredPropertyCatalog(id),readCardSupplement(bucket,"owners",id),readCardSupplement(bucket,"heating",id),readCardSupplement(bucket,"heating-bulk",id),readTownParcelFuels(id)]);
  const allKeys=new Set(catalog.rows.flatMap(x=>x[1]?[x[1]]:[]));
  const fuelKeys=new Set(fuels.rows.filter(x=>x.fuel!=="unknown").map(x=>x.parcel_key));
  const heatingKeys=new Set(Object.keys({...bulk,...system}).filter(k=>system[k]?.value||bulk[k]?.value));
  const count=(f)=>[...allKeys].filter(f).length;
  console.log(JSON.stringify({name,assessmentKeys:allKeys.size,owners:count(k=>owner[k]?.value),systems:count(k=>heatingKeys.has(k)),fuel:count(k=>fuelKeys.has(k)),allThree:count(k=>owner[k]?.value&&heatingKeys.has(k)&&fuelKeys.has(k))}));
  if(id===160||id===57){
    const row=catalog.rows.find(r=>system[r[1]]?.value&&fuelKeys.has(r[1]));
    if(row){
      const map=await withSavedParcelAssessment(await readStoredCardParcel(id,catalog.version,row[6],row[0]),catalog.version,row[6]);
      console.log(JSON.stringify({name,actualCompleteMap:!!map.properties.owner&&!!map.properties.savedAssessment.fuel&&!!map.properties.savedAssessment.heatingType,fullMunicipalSections:map.properties.savedAssessment.municipal?.sections.length??0}));
    }
  }
  if(id===35){
    const indexes=[...new Set(catalog.rows.filter(row=>/^(?:ASHMONT|TALBOT|DORCHESTER|FIELDS CORNER)/i.test(row[3])).map(row=>row[6]))].slice(0,5);
    const subset={records:0,owners:0,systems:0,fuel:0};
    for(const chunk of indexes){
      const part=await readMassGisAssessmentChunk(id,catalog.version,chunk);
      for(const [key,fields] of Object.entries(part?.records??{})){
        if(!/^DORCHESTER\b/i.test(fields.CITY)&&!/^(02122|02124|02125)$/.test(fields.ZIP))continue;
        subset.records++; if(owner[key]?.value)subset.owners++; if(heatingKeys.has(key))subset.systems++; if(fuelKeys.has(key))subset.fuel++;
      }
    }
    console.log(JSON.stringify({name:"Dorchester sample",...subset}));
  }
 }
}finally{await v.close();}
