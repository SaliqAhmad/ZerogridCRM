
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
  import {Route} from '@/routes/_authenticated/dashboard';
  import '@/styles.css';
  createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><div className="workspace-light"><Route.component/></div></QueryClientProvider>);
