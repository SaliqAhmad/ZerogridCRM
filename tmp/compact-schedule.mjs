import {readFileSync,writeFileSync} from 'node:fs';
const p='src/routes/_authenticated/dashboard.tsx';
let s=readFileSync(p,'utf8').replaceAll('\r\n','\n');
const main=s.indexOf('    <div className="mx-auto max-w-[1600px]');
const header=s.indexOf('      {/* 1. Compact Header */}',main);
const tabRoot=s.indexOf('      <Tabs\n',header);
const tabList=s.indexOf('        <TabsList',tabRoot);
const tabEnd=s.indexOf('        </TabsList>',tabList)+'        </TabsList>'.length;
if([main,header,tabRoot,tabList,tabEnd].some(n=>n<0))throw Error('Dashboard layout not found');
const list=s.slice(tabList,tabEnd).replace('className="grid h-auto w-full grid-cols-3 sm:grid-cols-5 md:h-auto lg:w-fit"','className="grid h-auto w-full grid-cols-3 sm:w-fit sm:grid-cols-5 md:h-auto"');
const actions=s.slice(s.indexOf('          <Button variant="outline" size="sm" asChild>',header),s.indexOf('        </div>\n      </header>',header));
s=s.slice(0,main)+'    <div className="mx-auto max-w-[1600px] px-3 pt-3 pb-20 sm:px-5 md:pt-4">\n'+s.slice(tabRoot,tabList)+
  '        <header className="flex flex-wrap items-center gap-x-4 gap-y-2">\n'+
  '          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Dashboard</h1>\n'+list+'\n'+
  '          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">\n'+actions+'          </div>\n        </header>'+
  s.slice(tabEnd);
s=s.replace('<TabsContent value="attention" className="mt-4 space-y-4 focus-visible:outline-none">','<TabsContent value="attention" className="mt-3 focus-visible:outline-none">');
writeFileSync(p,s);
