import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {createClient} from '@supabase/supabase-js';
Object.assign(process.env,parseEnv(readFileSync('.env','utf8')));
const url=process.env.SUPABASE_URL;
if(new URL(url).hostname!=='tqpvesfcjtiyrvvuqpqq.supabase.co')throw new Error('Unexpected project');
const db=createClient(url,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const orgs=await db.from('organizations').select('id,theme').eq('status','active').limit(3);
if(orgs.error)throw new Error('Could not read workflow configuration');
for(const org of orgs.data){
 const text=JSON.stringify(org.theme);
 const check=await db.from('organizations').select('id').eq('id',org.id).eq('theme',text).maybeSingle();
 console.log(JSON.stringify({themeBytes:Buffer.byteLength(text),encodedFilterBytes:encodeURIComponent(text).length,matchStatus:check.status,matchFound:!!check.data,errorCode:check.error?.code??null,message:check.error?.message?.slice(0,160)??null}));
}
