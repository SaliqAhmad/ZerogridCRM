
import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AutomaticEvaluation } from '@/components/app/automatic-evaluation';
import '@/styles.css'; import { EvaluationActions } from '@/components/app/evaluation-actions';
const parcel={properties:{objectId:1,key:'parcel',useDescription:'Single Family Residential',residentialArea:2426,yearBuilt:1790,propertyId:'72_308_6'}};
window.fixtureVersion={id:'v1',version:1,household_id:'estimate',created_at:'2026-11-16T12:00:00Z',author:'Sales',payload:{property:parcel,kind:'manual'}};
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><main className="workspace-light min-h-screen bg-background p-4"><EvaluationActions orgId="org" id="estimate" kind="household" recordedOwner="Recorded Owner"/><AutomaticEvaluation orgId="org" parcel={parcel} householdId="estimate" canGenerate={false} onSaved={()=>{}} parcelMatch={null} sourceRecords={<details><summary>Assessor details &amp; source record</summary></details>}/></main></QueryClientProvider>);
