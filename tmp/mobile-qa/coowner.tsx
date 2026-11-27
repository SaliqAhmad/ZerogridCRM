
import React from'react';import{createRoot}from'react-dom/client';import{QueryClient,QueryClientProvider}from'@tanstack/react-query';import{Route}from'@/routes/_authenticated/team';import'@/styles.css';
import{ExplorerFuelFilters}from'@/components/app/explorer-fuel-filters';import{IncomeQualification}from'@/components/app/income-qualification';
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><div className="workspace-light"><Route.component/><ExplorerFuelFilters category="all" fuels={[]} owner="all" stage="all" management canViewLeads owners={[]} onCategory={()=>{}} onFuels={()=>{}} onOwner={()=>{}} onStage={()=>{}}/><IncomeQualification zip="01824" town="Chelmsford"/></div></QueryClientProvider>);
