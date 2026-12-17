// Paycheck backend: Cloudflare Worker. Holds Basiq + Anthropic secrets so the web app never does.
const J=(o,s=200,h={})=>new Response(JSON.stringify(o),{status:s,headers:{'content-type':'application/json','cache-control':'no-store',...h}});
const BASIQ="https://au-api.basiq.io";
async function readJson(req){try{return await req.json()}catch{return null}}
async function basiqToken(env,scope="SERVER_ACCESS",userId){
  if(!env.BASIQ_API_KEY)throw new Error("Bank connection is not configured yet. Add the BASIQ_API_KEY Worker secret.");
  const form=new URLSearchParams({scope});
  if(userId)form.set("userId",userId);
  const r=await fetch(BASIQ+"/token",{method:"POST",headers:{authorization:"Basic "+env.BASIQ_API_KEY,"content-type":"application/x-www-form-urlencoded","basiq-version":"3.0"},body:form});
  const d=await r.json();if(!r.ok)throw new Error(d.message||d.error||"Basiq authentication failed");return d.access_token;
}
async function basiq(env,path,token,options={}){
  const r=await fetch(BASIQ+path,{...options,headers:{accept:"application/json",authorization:"Bearer "+token,"content-type":"application/json","basiq-version":"3.0",...(options.headers||{})}});
  const d=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(d.message||d.error||d.data?.[0]?.detail||"Basiq request failed ("+r.status+")");
  return d;
}
export default{async fetch(req,env){
  const u=new URL(req.url),cors={'access-control-allow-origin':env.ALLOWED_ORIGIN||'https://ttamlarson.github.io','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS'};
  if(req.method==='OPTIONS')return new Response(null,{headers:cors});
  if(!env.APP_TOKEN)return J({error:'Backend authentication is not configured.'},503,cors);
  if(req.headers.get('authorization')!=='Bearer '+env.APP_TOKEN)return J({error:'unauthorised'},401,cors);
  try{
    if(u.pathname==='/bankwest/connect'&&req.method==='POST'){
      const body=await readJson(req);
      if(!body||typeof body!=="object"||Array.isArray(body))return J({error:"Invalid JSON request body."},400,cors);
      const email=String(body.email||'').trim().toLowerCase();
      const mobile=String(body.mobile||'').replace(/[\s()-]/g,'');
      const firstName=String(body.firstName||'').trim().slice(0,60);
      const lastName=String(body.lastName||'').trim().slice(0,60);
      if(!/^\S+@\S+\.\S+$/.test(email))return J({error:'Enter a valid email address.'},400,cors);
      if(!/^\+614[0-9]{8}$/.test(mobile))return J({error:'Enter an Australian mobile in +614xxxxxxxx format.'},400,cors);
      if(!firstName||!lastName)return J({error:'Enter your first and last name.'},400,cors);
      const token=await basiqToken(env);
      let userId=await env.STORE.get('basiq_user_id');
      if(!userId){
        const user=await basiq(env,'/users',token,{method:'POST',body:JSON.stringify({email,mobile,firstName,lastName})});
        if(!user.id)throw new Error('Basiq did not return a user ID.');
        userId=user.id;await env.STORE.put('basiq_user_id',userId);
      }
      const clientToken=await basiqToken(env,'CLIENT_ACCESS',userId);
      return J({url:'https://consent.basiq.io/home?token='+encodeURIComponent(clientToken),provider:'Basiq',institution:'Bankwest',message:'In the secure consent screen, select Bankwest and approve the accounts you want to share.'},200,cors);
    }
    if(u.pathname==='/bankwest/accounts'&&req.method==='GET'){
      const userId=await env.STORE.get('basiq_user_id');if(!userId)return J({error:'Connect Bankwest first.'},409,cors);
      const token=await basiqToken(env);
      const d=await basiq(env,'/users/'+encodeURIComponent(userId)+'/accounts',token);
      return J({accounts:(d.data||[]).map(a=>({id:a.id,name:a.name,currency:a.currency,balance:a.balance,availableFunds:a.availableFunds,institution:a.institution,status:a.status})),count:d.count||0},200,cors);
    }
    if(u.pathname==='/transactions'&&req.method==='GET'){
      const userId=await env.STORE.get('basiq_user_id');if(!userId)return J({error:'Connect Bankwest first.'},409,cors);
      const token=await basiqToken(env),out=[],since=/^\d{4}-\d{2}-\d{2}$/.test(u.searchParams.get('since')||'')?u.searchParams.get('since'):'1970-01-01';let next='/users/'+encodeURIComponent(userId)+'/transactions?limit=500',pages=0;
      while(next&&pages<100){
        const d=await basiq(env,next,token);pages++;
        for(const t of d.data||[]){
          if(t.status&&t.status!=='posted')continue;
          const amount=Math.abs(Number(t.amount));if(!Number.isFinite(amount)||!amount)continue;
          const date=String(t.transactionDate||t.postDate||'').slice(0,10);
          if(!/^\d{4}-\d{2}-\d{2}$/.test(date))continue;
          const direction=String(t.direction||'').toLowerCase();
          if(date>=since)out.push({id:t.id,date,amt:amount,type:direction==='credit'?'in':'out',name:t.description||'Bank transaction',account:t.account});
        }
        const link=d.links&&d.links.next;
        if(!link){next=null;break}
        const url=new URL(link,BASIQ);
        if(url.origin!==BASIQ)throw new Error('Unexpected Basiq pagination URL.');
        next=url.pathname+url.search;
      }
      if(next)throw new Error('Bank transaction history exceeds the current sync limit. Contact support to increase the page limit.');
      return J({transactions:out,pages,since},200,cors);
    }
    if(u.pathname==='/chat'&&req.method==='POST'){
      const body=await readJson(req);
      if(!body||typeof body!=="object"||Array.isArray(body))return J({error:"Invalid JSON request body."},400,cors);
      const{question,summary}=body;
      if(typeof question!=='string'||!question.trim()||question.length>500||!summary||typeof summary!=='object'||Array.isArray(summary))return J({error:'bad request'},400,cors);
      if(!env.ANTHROPIC_API_KEY)return J({error:'AI assistant is not configured yet'},503,cors);
      const r=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',headers:{'x-api-key':env.ANTHROPIC_API_KEY,'anthropic-version':'2023-06-01','content-type':'application/json'},
        body:JSON.stringify({model:env.CLAUDE_MODEL||'claude-sonnet-5-5',max_tokens:600,
          system:'You are a practical, concise budgeting assistant inside a pay-period budgeting app. Use only the JSON budget summary provided. Show simple arithmetic, keep answers under 150 words, and say when data is missing. You are not a licensed financial adviser.',
          messages:[{role:'user',content:'Budget summary:\n'+JSON.stringify(summary)+'\n\nQuestion: '+question}]})});
      const d=await r.json();if(!r.ok)throw new Error(d.error&&d.error.message||'AI error');
      return J({answer:d.content.filter(c=>c.type==='text').map(c=>c.text).join('\n')},200,cors)}
    return J({error:'not found'},404,cors);
  }catch(e){const message=String(e.message||e);const status=message.includes('Add the BASIQ_API_KEY Worker secret.')?503:500;return J({error:message},status,cors)}}};
