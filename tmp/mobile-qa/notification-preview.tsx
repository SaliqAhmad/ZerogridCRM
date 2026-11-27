
import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { WorkspaceNotifications } from '@/components/app/workspace-notifications';
import '@/styles.css';
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><main className="workspace-light flex justify-end p-3"><WorkspaceNotifications orgId="org" userId="user" canViewLeads/></main></QueryClientProvider>);
