
import React from 'react';import {createRoot} from 'react-dom/client';import {QueryClient,QueryClientProvider,focusManager} from '@tanstack/react-query';
import '@/styles.css';
import {WorkspaceShell,PageHeader,useWorkspace} from '@/components/app/workspace';
import {Table,TableBody,TableHeader,TableRow,TableHead,TableCell} from '@/components/ui/table';
import {Dialog,DialogTrigger,DialogContent,DialogTitle,DialogDescription,DialogFooter} from '@/components/ui/dialog';
import {Button} from '@/components/ui/button';import {Input} from '@/components/ui/input';
import {PropertyEstimateSummary} from '@/components/app/property-estimate-summary';
import PropertyExplorer from '@/components/app/property-explorer';
import {Route as TaskRoute} from '@/routes/_authenticated/tasks';
import {Route as LeadRoute} from '@/routes/_authenticated/leads/$leadId';
import {Route as LeadsRoute} from '@/routes/_authenticated/leads/index';
import {AssignedHouseholds,AssignExplorerHousehold} from '@/components/app/household-sales';
import {AssignStreet} from '@/components/app/assign-street';
import {IncomeQualification} from '@/components/app/income-qualification';
import {ChatWorkspace} from '@/components/app/chat';
import {DashboardOverviewMetrics} from '@/components/app/dashboard-overview-metrics';
import {Route as InboxRoute} from '@/routes/_authenticated/inbox';
import {NewLeadDialog} from '@/components/app/leads-ui';
import {Route as ResourceRoute} from '@/routes/_authenticated/resources';
const mode=new URLSearchParams(location.search).get('mode');
function ContextProbe(){useWorkspace();window.__crmContextRenders=(window.__crmContextRenders||0)+1;return null;}
function PropertyActions(){const [basket,setBasket]=React.useState([]);return <AssignExplorerHousehold property={{key:"qa-parcel",objectId:1,address:"10 Pilot Street",street:"PILOT ST",town:"CHELMSFORD",townId:56,footprint:"qa-footprint",category:"residential",units:1,useDescription:"Single Family"}} basket={basket} setBasket={setBasket}/>;}
import {watchSessionChanges} from '@/lib/auth-session-events';
import {syncPropertyCardFuel} from '@/lib/property-card-fuel-cache';
const fixtureClient = new QueryClient({defaultOptions:{queries:{refetchOnWindowFocus:false}}});
const storedSession={user:{id:'qa-user'},refresh_token:'qa-session'};
const authEvent=watchSessionChanges(()=>void fixtureClient.invalidateQueries());
authEvent('INITIAL_SESSION',storedSession);
window.returnToCrm = () => {
  for(const [key,data] of fixtureClient.getQueriesData({queryKey:['property-card-page']})) fixtureClient.setQueryData(key,data,{updatedAt:Date.now()-600000});
  focusManager.setFocused(false);focusManager.setFocused(true);authEvent('SIGNED_IN',storedSession);
};
window.updateWoburnFuel = () => {
  window.updatedFuel='oil';
  syncPropertyCardFuel(fixtureClient,'qa-org',[{parcel_key:'catalog-1',fuel:'oil',checked_at:'2026-11-24',source_url:null}]);
};
function App(){return <QueryClientProvider client={fixtureClient}><WorkspaceShell><ContextProbe/>{mode?.startsWith("resources")?<ResourceRoute.component/>:mode==='households'?<AssignedHouseholds/>:mode==='tasks'?<TaskRoute.component/>:mode==='lead'?<LeadRoute.component/>:mode==='leads'?<LeadsRoute.component/>:mode?.startsWith('inbox-')?<InboxRoute.component/>:mode==='new-lead'?<NewLeadDialog orgId="qa-org"/>:mode==='inquiries'?<InboxRoute.component/>:mode?.startsWith('explorer')?<div className="flex flex-col" style={{height:800}}><PropertyExplorer/></div>:mode==='chat'?<ChatWorkspace orgId="qa-org" userId="qa-user" initialRoom="qa-general-room"/>:<>
<PageHeader title="Households and property estimates" description="Synthetic mobile layout checks" action={<><Button>Assign household</Button><Button variant="outline">Archive selected</Button></>}/>
<div className="space-y-4 p-4 md:p-8">
{mode==='dashboard'?<DashboardOverviewMetrics totals={{pipelineValue:12345678,wonValue:3456,leads:123,open:120,won:2,lost:1,newLast30:22,winRate:67,avgDealValue:1728}}/>:<>
<Table mobileLayout="cards"><TableHeader><TableRow><TableHead><input type="checkbox" aria-label="Select all"/></TableHead>{['Name','Contact','Status','Stage','Owner','Actions'].map(x=><TableHead key={x}>{x}</TableHead>)}</TableRow></TableHeader><TableBody>{[1,2].map(n=><TableRow key={n}><TableCell><input type="checkbox" aria-label={'Select '+n}/></TableCell><TableCell><a href="#detail">A household with a long name and a long address</a></TableCell><TableCell>averylongemailaddresswithoutspaces@example.invalid</TableCell><TableCell>Qualified</TableCell><TableCell>Send Signed Proposal and Disclosure to HPC</TableCell><TableCell>Salesperson Name</TableCell><TableCell><Button size="sm">Open household</Button></TableCell></TableRow>)}</TableBody></Table>
<PropertyEstimateSummary property={{residentialArea:2426,yearBuilt:1942,useDescription:"Single Family Residential"}} assessor={{status:"found",record:{sections:[{title:"Building 1",headers:[],rows:[["Total Rooms","8"],["Bedrooms","3"]]}]}}}/>
<PropertyActions/>
<AssignStreet town="Chelmsford" street="Pilot Street"/>
<IncomeQualification zip="02118" town="BOSTON"/>
<Dialog><DialogTrigger asChild><Button>Open long form</Button></DialogTrigger><DialogContent><DialogTitle>Edit household</DialogTitle><DialogDescription>Long form viewport check</DialogDescription><div className="grid gap-4 sm:grid-cols-2">{Array.from({length:20},(_,n)=><label key={n}>Field {n+1}<Input aria-label={'Field '+n}/></label>)}</div><DialogFooter><Button>Save changes</Button></DialogFooter></DialogContent></Dialog>
</>}
</div></>}</WorkspaceShell></QueryClientProvider>}
createRoot(document.getElementById('root')).render(<App/>);
