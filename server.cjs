"use strict";
const fs=require("node:fs");
const path=require("node:path");
const http=require("node:http");
const {spawn}=require("node:child_process");
const core=require("./core.js");
const venice=require("./venice.cjs");
const {productTurn}=require("./product-provider.cjs");
const {architectTurn}=require("./architect.cjs");
const {ArchitectError,model:architectModel}=require("./openai.cjs");
const {Project,ProjectError,applyUpdates,choose,restore,remember}=require("./project.cjs");
const read=name=>JSON.parse(fs.readFileSync(path.join(__dirname,name),"utf8").replace(/^\uFEFF/,""));
const settings={schema:read("spec.schema.json"),models:read("models.json"),contracts:read("contracts.json")};
class SpecError extends Error {
  constructor(message, retry=false) {super(message);this.retry=retry;}
}
function endpoint() {
  const cfg=read("provider.json");
  const base=process.env.WANNA_MODEL_BASE_URL || cfg.base_url;
  if(!base) throw new SpecError("חסרה כתובת ספק. הגדר base_url בקובץ provider.json או השתמש במסלול ChatGPT.");
  let url;
  try {url=new URL(base);} catch {throw new SpecError("כתובת ספק המודלים אינה תקינה.");}
  if(url.username||url.password||url.search||url.hash||!(url.protocol==="https:"||
      (url.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(url.hostname))))
    throw new SpecError("כתובת הספק חייבת להשתמש ב־HTTPS, או בשרת מקומי.");
  url.pathname=url.pathname.replace(/\/+$/,"")+"/chat/completions";
  const format=cfg.structured_output==="auto" ? (venice.officialChat(url)?"text":"json_schema") : cfg.structured_output;
  return {url,format};
}
async function callModel(model, envelope, repair, cfg) {
  const {format}=endpoint();
  const {user_input,...system}=envelope;
  const messages=[{role:"system",content:JSON.stringify(system)},{role:"user",content:user_input}];
  if(repair) messages.push({role:"user",content:JSON.stringify(repair)});
  const body={model,messages,max_tokens:cfg.max_tokens,stream:false};
  const {$schema,title,...schema}=envelope.output_schema;
  if(format==="json_schema") body.response_format={type:"json_schema",json_schema:{name:"build_spec",strict:true,schema}};
  else if(format==="json_object") body.response_format={type:"json_object"};
  else if(format!=="text") throw new SpecError("הערך structured_output בקובץ provider.json אינו תקין.");
  return sendCompletion(body,cfg.timeout_s);
}
async function sendCompletion(body,timeout){
  const {url}=endpoint();
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeout*1000);
  try {
    const headers={"Content-Type":"application/json"};
    try{const auth=venice.authorization(url,process.env);if(auth)headers.Authorization=auth;}catch(e){throw new SpecError(e.message);}
    const response=await fetch(url,{method:"POST",headers,body:JSON.stringify(body),signal:controller.signal,redirect:"error"});
    if(!response.ok) {
      await response.body?.cancel();
      if([401,403].includes(response.status)) throw new SpecError("הספק דחה את ההרשאה. בדוק את פרטי החיבור.");
      if(venice.officialChat(url)&&response.status===402) throw new SpecError("היתרה או תקרת ההוצאה ב־Venice אינן מאפשרות את הבקשה.");
      if(response.status===429) throw new SpecError("ספק המודלים החזיר מגבלת שימוש (429).");
      if(response.status===400||response.status===422) throw new SpecError("הספק דחה את מבנה הבקשה. בדוק תמיכה במודל ובפורמט שבחרת.");
      throw new SpecError("שגיאת ספק ("+response.status+").",response.status>=500||[404,408].includes(response.status));
    }
    const data=await response.json();
    const choice=data.choices?.[0];
    if(choice?.message?.refusal||choice?.finish_reason==="content_filter") {const error=new SpecError("הספק דחה את הבקשה.");error.declined=true;throw error;}
    if(choice?.finish_reason==="length") throw new SpecError("הפלט נקטע במגבלת הטוקנים.",true);
    if(typeof choice?.message?.content!=="string") throw new SpecError("ספק המודלים החזיר תשובה ריקה.",true);
    return choice.message.content;
  } catch(e) {
    if(e instanceof SpecError) throw e;
    if(controller.signal.aborted) throw new SpecError("הספק לא השיב בזמן שהוגדר.",true);
    throw new SpecError("החיבור לספק נכשל או שהתשובה אינה קריאה.",true);
  } finally {clearTimeout(timer);}
}
async function generate(source, settings, send=callModel) {
  const {models,schema,contracts}=settings;
  const inputError=core.checkInput(source,models);
  if(inputError) throw new SpecError(inputError);
  const caps=core.envelope(source,contracts,schema);
  let first=null;
  const maxAttempts=1+Math.max(0,Math.min(1,models.retries));
  for(let i=0;i<maxAttempts;i++){
    const model=i===0?core.route(source,models):models.fallback;
    let raw;
    try {raw=await send(model,caps,first?core.repairData(first):null,models);}
    catch(e){if(e.retry&&i+1<maxAttempts)continue;throw e;}
    let result=core.review(raw,schema,source);
    if(first && result.value!==undefined){
      const merged=core.mergeRepair(first,result.value);
      result={value:merged,issues:core.inspect(merged,schema,source)};
    }
    if(!result.issues.length) return {payload:result.value,he_summary:core.summary(source),model,attempts:i+1};
    first=result;
  }
  const details=first.issues.slice(0,6).map(e=>(e.path||"/")+" — "+core.errors[e.code]).join(" | ");
  throw new SpecError("לא התקבל אפיון תקין. "+details);
}
function runServer({hybrid=process.argv.includes("--studio")}={}){
  const statics=new Map([["/","START.html"],["/product-chat.js","product-chat.js"],["/project-ui.js","project-ui.js"],["/flow.js","flow.js"],["/Compact.html","Compact.html"],["/START.html","START.html"],["/core.js","core.js"],["/ui.js","ui.js"],["/Classic.html","Classic.html"]]);
  let authority, busy=false, project=hybrid?restore():null;
  const server=http.createServer(async(req,res)=>{
    const send=(code,data,type="application/json; charset=utf-8")=>{
      res.writeHead(code,{"Content-Type":type,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer"});
      res.end(typeof data==="string"?data:JSON.stringify(data));
    };
    if(req.headers.host!==authority) return send(403,{error:"גישה מקומית בלבד."});
    if(req.method==="GET"&&req.url==="/settings"){
      let providerName="";try{if(venice.officialChat(endpoint().url))providerName="Venice";}catch{}
      return send(200,{...settings,provider_name:providerName,hybrid,architect_model:hybrid?architectModel():null});
    }
    if(hybrid&&req.method==="GET"&&req.url==="/project"){
      try{return send(200,{project:project?.view()||null});}catch{return send(422,{error:"מצב התיקייה אינו זמין."});}
    }
    if(req.method==="GET"&&statics.has(req.url)){
      const file=statics.get(req.url);
      return send(200,fs.readFileSync(path.join(__dirname,file),"utf8"),file.endsWith(".js")?"text/javascript; charset=utf-8":"text/html; charset=utf-8");
    }
    if(req.method!=="POST"||!(["/generate","/product"].includes(req.url)||(hybrid&&["/project/open","/project/status"].includes(req.url)))) return send(404,{error:"הנתיב לא נמצא."});
    if(req.headers.origin!=="http://"+authority||req.headers["x-wanna-request"]!=="spec"||req.headers["content-type"]?.split(";")[0]!=="application/json") return send(403,{error:"פתח את העמוד מהשרת המקומי."});
    if(busy) return send(409,{error:"בקשה קודמת עדיין בעיבוד."});
    busy=true;
    try {
      const chunks=[];let bytes=0;
      for await(const chunk of req){bytes+=chunk.length;if(bytes>(req.url==="/product"?512*1024:10000)) return send(413,{error:"הבקשה ארוכה מדי. השתמש בכרטיס הפרויקט לפתיחת שיחה חדשה."});chunks.push(chunk);}
      let data;
      try {data=JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{return send(400,{error:"הבקשה אינה תקינה."});}
      const fail=msg=>new SpecError(msg);
      if(req.url==="/project/open"){
        const folder=data?.pick===true?await choose():data?.folder;
        if(data?.pick===true&&!folder)return send(200,{project:project?.view()||null});
        const next=new Project(folder);const snapshot=next.view();remember(next);project=next;
        return send(200,{project:snapshot});
      }
      if(hybrid&&req.url!=="/generate"&&(data.project_id??null)!==(project?.id??null))throw fail("התיקייה הפעילה השתנתה. רענן את הדיאגרמה.");
      if(req.url==="/project/status"){
        if(!project)throw fail("בחר תיקיית פרויקט.");
        const old=project.read();if(old.revision!==data.project_revision)throw fail("הפרויקט עודכן. רענן את המצב.");
        const next=applyUpdates(old.steps,[{id:data.id,status:data.status,evidence:"עודכן ידנית"}],"עודכן ידנית");
        return send(200,{project:project.view(project.save(old.revision,next))});
      }
      let result;
      if(req.url==="/generate")result=await generate(data?.text,settings);
      else if(hybrid)result=await architectTurn({data,project,advisor:sendCompletion,advisorModel:settings.models.primary,fail});
      else result=await productTurn(data,settings.models.primary,sendCompletion,fail);
      send(200,result);
    }catch(e){send(422,{error:(e instanceof SpecError||e instanceof ProjectError||e instanceof ArchitectError)?e.message:"עיבוד הבקשה נכשל."});}
    finally{busy=false;}
  });
  server.requestTimeout=15000;
  server.listen(0,"127.0.0.1",()=>{
    authority="127.0.0.1:"+server.address().port;
    const url="http://"+authority+"/";
    console.log("WANNA Prompt Studio | "+url+"\nClose this window to stop the local service.");
    const browserEnv={...process.env};delete browserEnv.OPENAI_API_KEY;delete browserEnv.VENICE_API_KEY;delete browserEnv.WANNA_MODEL_API_KEY;
    if(process.platform==="win32"&&!process.argv.includes("--no-open")) spawn("rundll32.exe",["url.dll,FileProtocolHandler",url],{stdio:"ignore",env:browserEnv}).on("error",()=>{});
  });
}
module.exports={generate,callModel,SpecError,settings,runServer};
if(require.main===module) runServer();
