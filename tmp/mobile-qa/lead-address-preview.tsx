
import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ParcelAddressSearch } from '@/components/app/parcel-address-search';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import '@/styles.css';
function App(){
 const [value,setValue]=React.useState('');
 const [picked,setPicked]=React.useState('');
 return <Dialog><DialogTrigger>New lead</DialogTrigger><DialogContent>
 <DialogTitle>New lead</DialogTitle><DialogDescription>Start with the property address.</DialogDescription>
 <label htmlFor="parcel-search">Property address</label><ParcelAddressSearch inline orgId="org" value={value} onChange={setValue} onPick={item=>setPicked(item.text)}/>
 <button type="button">Enter address manually</button><output>{picked}</output>
 </DialogContent></Dialog>;
}
createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient()}><App/></QueryClientProvider>);
