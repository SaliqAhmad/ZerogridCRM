
import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SupportChat } from '@/components/app/support-chat'; import { openSupportConversation } from '@/lib/support-navigation';
import '@/styles.css';
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><main className="workspace-light min-h-screen bg-background p-4"><button onClick={e=>e.currentTarget.textContent='Clicked'}>Workspace action</button><button onClick={()=>openSupportConversation('org','thread')}>Open support alert</button><SupportChat orgId="org" userId="user"/></main></QueryClientProvider>);
