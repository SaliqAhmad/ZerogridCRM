
import React from 'react';import{createRoot}from'react-dom/client';import{QueryClient,QueryClientProvider}from'@tanstack/react-query';
import{Route as Team}from'@/routes/_authenticated/team';import{Route as Keys}from'@/routes/_authenticated/api-keys';
import{WorkspaceNavigation}from'@/components/app/workspace-navigation';
import{OwnerSelect}from'@/components/app/leads-ui';import{DEFAULT_ROLES,resolveOrgRoles,ALL_PERMISSIONS,hasPermission}from'@/lib/permissions';
import'@/styles.css';
const sales=resolveOrgRoles([{...DEFAULT_ROLES.find(r=>r.id==='sales'),permissions:ALL_PERMISSIONS}]).find(r=>r.id==='sales');
const activeOrg={org_id:'org',name:'ZeroGrid',role:'sales',custom_role:'sales'};
const session={userId:'sales-user',email:'sales@example.test',fullName:'Sales',memberships:[activeOrg]};
function App(){const[owner,setOwner]=React.useState('');return <div className="workspace-light"><WorkspaceNavigation session={session} activeOrg={activeOrg} isAdmin={false} hasPermission={p=>hasPermission(sales,p)} pathname="/team" collapsed={false} mobile={false} inboxCount={0} taskCount={0} unreadTaskCount={0} onNavigate={()=>{}} onSignOut={async()=>{}}/><main><Team.component/><Keys.component/><label htmlFor="test-owner">Lead owner</label><OwnerSelect orgId="org" id="test-owner" value={owner} onChange={setOwner}/></main></div>};
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><App/></QueryClientProvider>);
