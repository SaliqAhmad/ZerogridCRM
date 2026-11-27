
import React from 'react';import {createRoot} from 'react-dom/client';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {ManualInvitePage} from '@/components/app/manual-invite';
import '@/styles.css';
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><ManualInvitePage token={'a'.repeat(64)}/></QueryClientProvider>);
