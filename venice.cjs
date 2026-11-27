"use strict";
const BASE="https://api.venice.ai/api/v1";
function officialChat(url){return url.href===BASE+"/chat/completions";}
function authorization(url, env){
  if(officialChat(url)) {
    const key=(env.VENICE_API_KEY||"").trim();
    if(!key) throw new Error("חסר מפתח Venice. הפעל START-VENICE.cmd והזן אותו בחלון המקומי.");
    return "Bearer "+key;
  }
  return env.WANNA_MODEL_API_KEY?"Bearer "+env.WANNA_MODEL_API_KEY:undefined;
}
async function verify(key,request=fetch){
  if(!key||!key.trim())return 3;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
    const r=await request(BASE+"/api_keys/rate_limits",{headers:{Authorization:"Bearer "+key.trim()},redirect:"error",signal:controller.signal});
    if(r.status===401)return 3;
    if(!r.ok)return 2;
    const payload=await r.json();
    if(payload.data?.accessPermitted===false)return 4;
    return payload.data?.accessPermitted===true?0:2;
  }catch{return 2;}finally{clearTimeout(timer);}
}
module.exports={BASE,officialChat,authorization,verify};
if(require.main===module)verify(process.env.VENICE_API_KEY).then(code=>{process.exitCode=code;});
