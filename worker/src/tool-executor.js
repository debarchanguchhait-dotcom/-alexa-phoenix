/**
 * Read-only execution adapters for ALEXA Phoenix.
 * Credentials are Worker secrets; never accepted from request bodies.
 */
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});}
function required(value,name){if(!value)throw new Error(name+" is not configured as a Worker secret.");return value;}
async function githubRequest(env,path){
 const token=required(env.GITHUB_TOKEN,"GITHUB_TOKEN");
 const response=await fetch("https://api.github.com"+path,{headers:{authorization:"Bearer "+token,accept:"application/vnd.github+json","x-github-api-version":"2022-11-28","user-agent":"ALEXA-Phoenix"}});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error("GitHub API "+response.status+": "+(data.message||"request failed"));
 return data;
}
async function cloudflareRequest(env,path){
 const token=required(env.CLOUDFLARE_API_TOKEN,"CLOUDFLARE_API_TOKEN");
 const account=required(env.CLOUDFLARE_ACCOUNT_ID,"CLOUDFLARE_ACCOUNT_ID");
 const response=await fetch("https://api.cloudflare.com/client/v4/accounts/"+encodeURIComponent(account)+path,{headers:{authorization:"Bearer "+token}});
 const data=await response.json().catch(()=>({}));
 if(!response.ok||data.success===false)throw new Error("Cloudflare API "+response.status+": "+(data.errors||[]).map(e=>e.message).join("; "));
 return data.result;
}
export function toolAvailability(env){
 return {
  github:Boolean(env.GITHUB_TOKEN),
  cloudflare:Boolean(env.CLOUDFLARE_API_TOKEN&&env.CLOUDFLARE_ACCOUNT_ID)
 };
}
export async function executeReadTool(env,tool,input={}){
 if(tool==="github.read" && input.action==="repo"){
  const owner=String(input.owner||"").trim(),repo=String(input.repo||"").trim();
  if(!/^[A-Za-z0-9_.-]{1,100}$/.test(owner)||! /^[A-Za-z0-9_.-]{1,100}$/.test(repo))throw new Error("Provide a valid owner and repository name.");
  const data=await githubRequest(env,"/repos/"+encodeURIComponent(owner)+"/"+encodeURIComponent(repo));
  return {name:data.full_name,description:data.description,default_branch:data.default_branch,private:data.private,html_url:data.html_url,updated_at:data.updated_at};
 }
 if(tool==="github.read" && input.action==="file"){
  const owner=String(input.owner||"").trim(),repo=String(input.repo||"").trim(),path=String(input.path||"").replace(/^\/+/, "");
  if(!/^[A-Za-z0-9_.-]{1,100}$/.test(owner)||! /^[A-Za-z0-9_.-]{1,100}$/.test(repo)||!path||path.length>500||path.split("/").some(p=>p===".."||p==="."))throw new Error("Provide valid owner, repository and file path.");
  const ref=input.ref?("?ref="+encodeURIComponent(String(input.ref).slice(0,200))):"";
  const data=await githubRequest(env,"/repos/"+encodeURIComponent(owner)+"/"+encodeURIComponent(repo)+"/contents/"+path.split("/").map(encodeURIComponent).join("/") + ref);
  if(Array.isArray(data)||data.type!=="file")throw new Error("The requested path is not a single file.");
  const content=data.encoding==="base64"?atob(data.content.replace(/\s/g,"")):data.content;
  return {path:data.path,size:data.size,sha:data.sha,html_url:data.html_url,content:content.slice(0,30000)};
 }
 if(tool==="cloudflare.read" && input.action==="workers.list"){
  const data=await cloudflareRequest(env,"/workers/scripts");
  return data.map(w=>({id:w.id,created_on:w.created_on,modified_on:w.modified_on,usage_model:w.usage_model})); 
 }
 if(tool==="cloudflare.read" && input.action==="worker.settings"){
  const name=String(input.name||"").trim();
  if(!/^[A-Za-z0-9_-]{1,64}$/.test(name))throw new Error("Provide a valid Worker name.");
  const data=await cloudflareRequest(env,"/workers/scripts/"+encodeURIComponent(name)+"/settings");
  return {bindings:(data.bindings||[]).map(b=>({name:b.name,type:b.type,queue_name:b.queue_name,database_id:b.database_id})),compatibility_date:data.compatibility_date,usage_model:data.usage_model};
 }
 throw new Error("Unsupported read tool.");
}
