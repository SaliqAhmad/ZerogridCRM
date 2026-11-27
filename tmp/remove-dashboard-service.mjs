import { readFileSync, writeFileSync } from 'node:fs';
const path='src/routes/_authenticated/dashboard.tsx';
let code=readFileSync(path,'utf8').replaceAll('\r\n','\n');
const start=code.indexOf('                  {/* Value by service */}');
const end=code.indexOf('                </div>\n\n                <div className="min-w-0 space-y-5">',start);
if(start<0||end<0)throw Error('Could not locate service card');
code=code.slice(0,start)+code.slice(end);
writeFileSync(path,code);
