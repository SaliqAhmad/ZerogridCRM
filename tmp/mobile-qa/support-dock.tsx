import React from 'react'; import {createRoot} from 'react-dom/client';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {WorkspaceShell} from '@/components/app/workspace';
import {openSupportConversation} from '@/lib/support-navigation';
import '@/styles.css';
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><WorkspaceShell><div className='relative h-full'><button className='absolute right-4 bottom-4' onClick={e=>e.currentTarget.textContent='Clicked'}>Workspace action</button><button onClick={()=>openSupportConversation('org','thread')}>Open support alert</button></div></WorkspaceShell></QueryClientProvider>);