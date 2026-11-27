import {createServer} from "vite";
const v=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false},resolve:{alias:{"@":process.cwd()+"/src"}}});
try {
 const {MUNICIPALITY_SERVICE}=await v.ssrLoadModule("/src/lib/parcels.ts");
 const {visionTownPaths}=await v.ssrLoadModule("/src/lib/vision-towns.ts");
 const {monthlyHouseholdTown}=await v.ssrLoadModule("/src/lib/monthly-household-refresh.server.ts");
 const {priorityTowns}=await v.ssrLoadModule("/src/lib/weekly-household-refresh.server.ts");
 const query=new URLSearchParams({f:"json",where:"1=1",outFields:"TOWN_ID,SHAPE_LINK,FY",returnGeometry:"false",resultRecordCount:"500"});
 const directory=await (await fetch(MUNICIPALITY_SERVICE+"/query?"+query,{signal:AbortSignal.timeout(18000)})).json();
 const rows=directory.features.map(x=>x.attributes);
 const compatible=(x)=>typeof x.SHAPE_LINK==="string"&&x.SHAPE_LINK.startsWith("https://s3.us-east-1.amazonaws.com/download.massgis.digital.mass.gov/shapefiles/l3parcels/");
 const monthly=[];for(let day=1;day<=27;day++)for(let slot=0;slot<13;slot++){const town=monthlyHouseholdTown(day,slot);if(town)monthly.push(town);}
 const weekly=priorityTowns.map(x=>x.id);
 const compatibleTowns=new Set(rows.filter(compatible).map(x=>x.TOWN_ID));
 const unavailable=Array.from({length:351},(_,i)=>i+1).filter(x=>!compatibleTowns.has(x));
 console.log(JSON.stringify({townRows:rows.length,compatibleArchiveTowns:compatibleTowns.size,archivesNeedingReview:unavailable,visionAdapters:Object.keys(visionTownPaths).length,scheduleMonthly:monthly.length,scheduleWeekly:weekly.length,distinctScheduled:new Set([...weekly,...monthly]).size}));
}finally{await v.close();}
