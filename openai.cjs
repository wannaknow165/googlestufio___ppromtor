"use strict";
const BASE="https://api.openai.com/v1";
const config=require("./studio.json");
const model=()=>process.env.WANNA_ARCHITECT_MODEL||config.architect_model;
async function verify(key,request=fetch){
  if(!key?.trim())return 3;
  try{
    const r=await request(BASE+"/models/"+encodeURIComponent(model()),{headers:{Authorization:"Bearer "+key.trim()},redirect:"error",signal:AbortSignal.timeout(15000)});
    await r.body?.cancel();
    if(r.ok)return 0;
    if(r.status===401)return 3;
    if([403,404,405].includes(r.status))return 5;
    return 2;
  }catch{return 2;}
}
class ArchitectError extends Error {}
async function response(body,request=fetch){
  const key=process.env.OPENAI_API_KEY?.trim();
  if(!key)throw new ArchitectError("חסר מפתח OpenAI. הפעל את START-STUDIO.cmd.");
  try{
    const r=await request(BASE+"/responses",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},
      body:JSON.stringify({...body,store:false}),redirect:"error",signal:AbortSignal.timeout(240000)});
    if(!r.ok){
      await r.body?.cancel();
      const error={401:"מפתח OpenAI נדחה.",403:"אין הרשאה למודל GPT שנבחר.",404:"מודל GPT שהוגדר אינו זמין בחשבון.",429:"OpenAI החזיר מגבלת שימוש או מכסה."};
      throw new ArchitectError(error[r.status]||"OpenAI החזיר שגיאה ("+r.status+").");
    }
    const data=await r.json();
    if(data.status!=="completed"||!Array.isArray(data.output))throw new ArchitectError("GPT לא סיים את התשובה. אפשר לנסות שוב.");
    return data.output;
  }catch(e){if(e instanceof ArchitectError)throw e;throw new ArchitectError("החיבור ל־OpenAI נכשל או חרג מזמן ההמתנה.");}
}
module.exports={model,verify,response,ArchitectError};
