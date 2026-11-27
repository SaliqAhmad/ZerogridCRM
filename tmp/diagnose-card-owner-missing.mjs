import {createServer,loadEnv} from "vite";
Object.assign(process.env,loadEnv("production",process.cwd(),""));
const vite=await createServer({configFile:false,server:{middlewareMode:true},resolve:{alias:{"@":process.cwd()+"/src"}}});
try {
 const {readStoredPropertyCardPage}=await vite.ssrLoadModule("/src/lib/parcel-town-snapshot.server.ts");
 const {withPropertyCardOwners}=await vite.ssrLoadModule("/src/lib/property-card-owners.server.ts");
 const {fetchAssessorRecord}=await vite.ssrLoadModule("/src/lib/assessor.server.ts");
 const {PARCEL_SERVICE}=await vite.ssrLoadModule("/src/lib/parcels.ts");
 for(const [id,name] of [[347,"Woburn"],[160,"Lowell"],[35,"Boston"],[57,"Chelsea"],[93,"Everett"]]){
  const page=await readStoredPropertyCardPage(id,"",0);
  const start=performance.now();
  const current=await withPropertyCardOwners(page,id);
  const params=new URLSearchParams({f:"json",returnGeometry:"false",objectIds:page.cards.map(c=>c.properties.objectId).join(","),outFields:"TOWN_ID,LOC_ID,PROP_ID,OWNER1"});
  const response=await fetch(PARCEL_SERVICE+"/query?"+params,{signal:AbortSignal.timeout(7000)});
  const raw=await response.json();
  const independent=new Set((raw.features??[]).flatMap(({attributes:a})=>a.OWNER1?.trim()?[JSON.stringify([a.TOWN_ID,a.LOC_ID?.trim(),a.PROP_ID?.trim()])]:[]));
  const missed=current.cards.filter(c=>!c.properties.owner&&independent.has(c.properties.key)).length;
  console.log({name,cards:page.cards.length,cardOwners:current.cards.filter(c=>c.properties.owner).length,missedAgainstObjectId:missed,seconds:Math.round((performance.now()-start)/100)/10});
 }
 const [unit]= (await readStoredPropertyCardPage(347,"2 Abbott Ct #A",0)).cards;
 const [townId,,propertyId]=JSON.parse(unit.properties.key);
 const record=await fetchAssessorRecord({townId,propertyId,address:unit.properties.address});
 console.log({status:record.status,summaryLabels:record.status==="found"?record.record.sections[0].rows.map(([label])=>label):[]});
}finally{await vite.close();}
