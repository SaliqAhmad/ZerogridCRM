import { createServer } from 'vite';
import { resolve } from 'node:path';
import { mkdirSync,writeFileSync } from 'node:fs';
const vite=await createServer({configFile:false,resolve:{alias:{'@':resolve('src')}},server:{middlewareMode:true,hmr:false},appType:'custom',logLevel:'silent'});
try {
 const {createEvaluationPdf}=await vite.ssrLoadModule('/src/lib/evaluation-pdf.ts');
 const items=[['Bosch cold-climate outdoor heat pump / BMS500 Series',1,5145],['Matched indoor wall unit / multi-zone installation',4,625],['Smart integrated thermostat and controls',1,350],['Electrical disconnect and connection kit',1,195]];
 const payload={method:'automatic-heating-screen-v1',property:{type:'Feature',geometry:{type:'Polygon',coordinates:[]},properties:{address:'123 SAMPLE STREET',town:'Woburn',zip:'01801',useDescription:'Single Family Residential',yearBuilt:1982}},inputs:{householdType:'single',unit:''},area:{value:1900,source:'Assessor record'},reportedHeating:{fuel:'Gas',type:'Forced Air'},missing:['Confirm duct condition and electrical panel capacity at the site visit.','Final equipment capacity requires Manual J and manufacturer matching.'],assumptions:[],rates:{periods:'Layout sample only / no property-specific operating-cost recommendation.'},pricing:{marginPct:0,laborRate:125},reference:{version:'layout-demo',count:0},options:[{id:'sample',name:'Cold-climate heat pump with existing heating retained',applicability:'Layout preview only',installedCost:{low:19000,typical:23000,high:28000},annualSavings:{low:850,typical:1400,high:2100},annualBaseline:{low:2500,typical:3000,high:3500},annualProposed:{low:1200,typical:1600,high:2100},payback:{low:9,typical:16,high:33},items:items.map(([name,qty,fixedPrice],i)=>({uid:String(i),name,qty,fixedPrice,unitCost:0,laborHours:2,kind:'equipment'})),catalogSubtotal:14000,allowance:{low:5000,typical:9000,high:14000},assumptions:[]}]};
 const version={version:2,household_id:'00000000-layout-sample',created_at:'2026-11-13T09:00:00Z',payload};
 mkdirSync('tmp/pdfs',{recursive:true});
 const company={name:'ZeroGrid / Layout Sample',phone:'Sample document',email:'',address:'',city:'',license:'',logo:''};
 const normal=await createEvaluationPdf(version,payload,company,'sample');
 writeFileSync('tmp/pdfs/refined-estimate-sample.pdf',Buffer.from(normal.output('arraybuffer')));
 const long={...payload,options:[{...payload.options[0],items:Array.from({length:25},(_,i)=>({...payload.options[0].items[i%4],uid:String(i),name:'Manufacturer equipment model with a long descriptive specification / '+i}))}]};
 const equipmentTotal=long.options[0].items.reduce((sum,item)=>sum+item.qty*item.fixedPrice,0);
 const laborTotal=long.options[0].items.reduce((sum,item)=>sum+item.qty*item.laborHours*125,0);
 long.options[0].catalogSubtotal=equipmentTotal+laborTotal;
 long.options[0].installedCost={low:equipmentTotal+laborTotal+5000,typical:equipmentTotal+laborTotal+9000,high:equipmentTotal+laborTotal+14000};
 const multipage=await createEvaluationPdf({...version,payload:long},long,company,'sample');
 writeFileSync('tmp/pdfs/refined-estimate-long-sample.pdf',Buffer.from(multipage.output('arraybuffer')));
 console.log(JSON.stringify({samplePages:normal.getNumberOfPages(),longSamplePages:multipage.getNumberOfPages()}));
} finally {await vite.close();}
