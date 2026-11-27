import {createClient} from "@supabase/supabase-js";
const db=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const targets=["patrick@zerogridhomes.com","info@zerogridhomes.com"];
const found=[];
for(let page=1;page<=100;page++){
 const {data,error}=await db.auth.admin.listUsers({page,perPage:100});
 if(error)throw new Error("Auth account lookup failed: "+error.code);
 found.push(...data.users.filter(u=>targets.includes(u.email?.toLowerCase())));
 if(data.users.length<100)break;
}
for(const email of targets){
 const user=found.find(u=>u.email?.toLowerCase()===email);
 console.log(JSON.stringify({email,authAccountExists:!!user,createdAt:user?.created_at,lastSignIn:user?.last_sign_in_at,confirmed:!!user?.email_confirmed_at}));
 if(user){
 const {data,error}=await db.from("organization_members").select("org_id,role,joined_at").eq("user_id",user.id);
 if(error)throw new Error("Membership lookup failed: "+error.code);
 console.log(JSON.stringify({email,memberships:data}));
 }
}
const {data,error}=await db.from("organization_invitations").select("org_id,email,created_at,expires_at,accepted_at,revoked_at").in("email",targets).order("created_at",{ascending:false});
if(error)throw new Error("Invitation lookup failed: "+error.code);
console.log(JSON.stringify({invitations:data}));
