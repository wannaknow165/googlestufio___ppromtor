"use strict";
const {test}=require("node:test"), a=require("node:assert/strict"), http=require("node:http");
const fs=require("node:fs");const path=require("node:path");
const core=require("./core.js");
const {generate,callModel,settings,SpecError}=require("./server.cjs");
const {schema,models,contracts}=settings;
const input="בנה מסך לניהול פעילות. הצג גרף. רק חשבון שני שולח הודעות.";
const good=()=>({task:"Build an activity dashboard.",steps:["Display activity.","Render a graph.","Allow messaging from account two only."],stack:[],lang:"en"});
const violations=(obj,src=input)=>core.inspect(obj,schema,src).map(i=>i.path+"="+i.code);
test("valid spec, exact keys, schema bounds, nested fields",()=>{
  a.deepEqual(violations(good()),[]);
  const x=good();x.steps[1]="בנה מסך";x.stack=["ספרייה"];x.extra=1;x.lang="he";
  for(const code of ["/steps/1=language","/stack/0=language","/extra=extra","/lang=enum"])a.ok(violations(x).includes(code));
  a.ok(violations({...good(),steps:["A","B"]}).includes("/steps=minItems"));
  a.ok(violations({...good(),steps:Array(8).fill("Read.")}).includes("/steps=maxItems"));
  a.ok(violations({...good(),stack:["x".repeat(41)]}).includes("/stack/0=maxLength"));
  a.ok(violations({...good(),task:"x".repeat(141)}).includes("/task=maxLength"));
  a.ok(violations({...good(),steps:["a".repeat(91),"Read.","Write."]}).includes("/steps/0=maxLength"));
  const {task,...missing}=good();a.ok(violations(missing).includes("/task=required"));
});
test("word ceiling separate from length; connectors; comma lists",()=>{
 const task="Put a b c d e f g h i j k";
 a.ok(!violations({...good(),task}).includes("/task=words"));
 a.ok(violations({...good(),task:task+" l"}).includes("/task=words"));
 for(const c of ["and","with","which","that","in order to"]){
   a.ok(violations({...good(),task:"Parse "+c+" log."}).includes("/task=connector"));
 }
 a.ok(violations({...good(),task:"List A, B, C, D."}).includes("/task=comma"));
 a.ok(!violations({...good(),task:"List A, B, C."}).length);
 a.ok(violations({...good(),task:"You should parse logs."}).includes("/task=imperative"));
});
test("verbatim literals, exact orig tokens, false substrings",()=>{
 const cmd="\x60git add readme-and-notes.txt\x60";const source="הפעל "+cmd+" עבור אבג.";
 a.deepEqual(violations({...good(),task:"Run "+cmd+".",stack:["orig:אבג"]},source),[]);
 a.ok(violations({...good(),task:"Run \x60git add other\x60."},source).includes("/task=literal"));
 a.ok(violations({...good(),stack:["orig:אב"]},source).includes("/stack/0=original"));
 a.ok(violations(good(),source).includes("=literal"));
});
test("input cap counts Unicode code points; raw JSON only",()=>{
 a.equal(core.checkInput("א".repeat(599)+"😀",models),"");
 a.ok(core.checkInput("א".repeat(600)+"😀",models));a.ok(core.checkInput("Hello!",models));
 a.ok(core.checkInput("שמור \x60"+"a".repeat(139)+"\x60",models));
 a.equal(core.review("Here: "+JSON.stringify(good()),schema,input).issues[0].code,"json");
});
test("routes respect code priority and Hebrew cues",()=>{
 a.equal(core.route(input,models),models.primary);
 for(const x of ["בנה קוד","צור 5 קבצים","צור חמישה קבצים","לבדיקה code"])a.equal(core.route(x,models),models.route_code);
 a.equal(core.route("בנה מסך\n\n".repeat(7),models),models.route_hard);
 a.equal(core.route("שמור לוגים. אל שמור לוגים.",models),models.route_hard);
 a.equal(core.route("בנה קוד. דרישות סותרות",models),models.route_code);
});
test("preserves independent contracts, Hebrew input, UI-only summary",()=>{
 const env=core.envelope(input,contracts,schema);a.equal(env.user_input,input);
 a.ok(Array.isArray(env.language_contract)&&Array.isArray(env.brevity_contract));a.equal(env.output_schema,schema);
 a.ok(core.size(core.summary("א".repeat(200)))<=160);
 a.equal(core.summary(input),"בנה מסך לניהול פעילות.");
});
test("one targeted fallback preserves valid fields and sibling steps",async()=>{
 let calls=[];const bad=good();bad.steps[1]="ככה";
 const edited=good();edited.task="Change everything.";edited.steps[0]="Discard.";
 const result=await generate(input,settings,async(model,env,repair)=>{
   calls.push(model);if(!repair)return JSON.stringify(bad);
   a.deepEqual(repair.issues,[{path:"/steps/1",code:"language"}]);return JSON.stringify(edited);
 });
 a.deepEqual(calls,[models.primary,models.fallback]);a.deepEqual(result.payload,good());a.equal(result.attempts,2);
 a.equal(result.he_summary,core.summary(input));a.equal(result.payload.he_summary,undefined);
});
test("two invalid replies stop; timeout switches once; authentication error stops",async()=>{
 let count=0;await a.rejects(generate(input,settings,async()=>{count++;return "bad";}));a.equal(count,2);
 count=0;const r=await generate(input,settings,async()=>{if(++count===1)throw new SpecError("timeout",true);return JSON.stringify(good());});
 a.equal(count,2);a.equal(r.model,models.fallback);
 count=0;await a.rejects(generate(input,settings,async()=>{count++;throw new SpecError("credentials");}));a.equal(count,1);
});
test("actual HTTP adapter uses strict schema, timeout, fallback and valid clipboard payload",async()=>{
 const calls=[];let mode="repair";
 const server=http.createServer(async(req,res)=>{
   let raw="";for await(const part of req)raw+=part;
   const body=JSON.parse(raw);calls.push({url:req.url,body});res.setHeader("content-type","application/json");
   if(mode==="stop")return res.end(JSON.stringify({choices:[{message:{refusal:"declined"}}]}));
   if(mode==="timeout")return;
   const text=calls.length===1?"{}":JSON.stringify(good());
   res.end(JSON.stringify({choices:[{finish_reason:"stop",message:{content:text}}]}));
 });
 await new Promise(ok=>server.listen(0,"127.0.0.1",ok));
 const prev=process.env.WANNA_MODEL_BASE_URL;const prevKey=process.env.WANNA_MODEL_API_KEY;
 delete process.env.WANNA_MODEL_API_KEY;process.env.WANNA_MODEL_BASE_URL="http://127.0.0.1:"+server.address().port+"/v1";
 try{
   const out=await generate(input,settings);a.deepEqual(out.payload,good());a.equal(calls.length,2);
   const {url,body}=calls[0];a.equal(url,"/v1/chat/completions");a.equal(body.max_tokens,900);
   a.equal(body.response_format.json_schema.strict,true);a.equal(body.messages[1].content,input);
   const sys=JSON.parse(body.messages[0].content);a.ok(sys.language_contract&&sys.brevity_contract);a.equal(sys.user_input,undefined);
   a.equal(calls[1].body.model,models.fallback);
   mode="stop";await a.rejects(generate(input,settings));a.equal(calls.length,3);
   mode="timeout";await a.rejects(callModel(models.primary,core.envelope(input,contracts,schema),null,{...models,timeout_s:0.1}),e=>e.retry);
 }finally{if(prev===undefined)delete process.env.WANNA_MODEL_BASE_URL;else process.env.WANNA_MODEL_BASE_URL=prev;
 if(prevKey!==undefined)process.env.WANNA_MODEL_API_KEY=prevKey;server.closeAllConnections();await new Promise(done=>server.close(done));}
});

test("preserve named technology and route opposed Hebrew instructions",()=>{
 const source="השתמש ב־React. שמור לוגים. אל תשמור לוגים.";
 a.deepEqual(violations({...good(),stack:["React"]},source),[]);
 a.ok(violations({...good(),stack:["react"]},source).includes("=literal"));
 a.equal(core.route(source,models),models.route_hard);
});
test("offline page only enables copying checked output; stale results disappear",async()=>{
 const vm=require("node:vm");const html=fs.readFileSync(path.join(__dirname,"Compact.html"),"utf8");
 const nodes={};for(const m of html.matchAll(/\bid="([^"]+)"/g)){
   nodes[m[1]]={value:"",hidden:false,textContent:"",classList:{toggle(){}},addEventListener(k,f){this[k]=f;},select(){},focus(){}};
 }
 nodes.defaults.textContent=html.match(/id="defaults" type="application\/json">([\s\S]*?)<\/script>/)[1];
 let copy="";const ctx={WannaSpec:core,location:{protocol:"file:",hostname:""},document:{getElementById:k=>nodes[k]},
 navigator:{clipboard:{writeText:async s=>{copy=s;}}}};
 await vm.runInNewContext(fs.readFileSync(path.join(__dirname,"ui.js"),"utf8"),ctx);
 nodes.source.value=input;nodes.source.input();a.equal(nodes.result.hidden,true);
 await nodes.prompt.onclick();const env=JSON.parse(copy);a.equal(env.user_input,input);a.ok(env.language_contract&&env.brevity_contract);
 nodes.draft.value="bad";nodes.draft.input();nodes.verify.onclick();a.equal(nodes.result.hidden,true);
 await nodes.repair.onclick();a.ok(JSON.parse(copy).repair);a.equal(nodes.repair.hidden,true);
 nodes.draft.value=JSON.stringify(good());nodes.draft.input();nodes.verify.onclick();a.equal(nodes.result.hidden,false);
 await nodes.copy.onclick();a.deepEqual(JSON.parse(copy),good());a.equal(nodes.summary.textContent,core.summary(input));
 nodes.source.value+=" עוד.";nodes.source.input();a.equal(nodes.result.hidden,true);a.equal(nodes.draft.value,"");
});
test("local app serves both pages and returns a validated payload through its usual entry point",async()=>{
 const {spawn}=require("node:child_process");const {once}=require("node:events");
 const provider=http.createServer(async(req,res)=>{for await(const part of req){}res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(good())}}]}));});
 await new Promise(ok=>provider.listen(0,"127.0.0.1",ok));
 const child=spawn(process.execPath,[path.join(__dirname,"server.cjs"),"--no-open"],{
   env:{...process.env,WANNA_MODEL_API_KEY:"",WANNA_MODEL_BASE_URL:"http://127.0.0.1:"+provider.address().port+"/v1"},stdio:["ignore","pipe","inherit"]});
 const stopped=once(child,"exit");
 try{
   const [out]=await once(child.stdout,"data");const base=out.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
   for(const route of ["/","/START.html","/Compact.html","/Classic.html","/settings","/core.js","/ui.js"])a.equal((await fetch(base+route)).status,200);
   const post=(origin)=>fetch(base+"/generate",{method:"POST",headers:{"Origin":origin,"Content-Type":"application/json","X-Wanna-Request":"spec"},body:JSON.stringify({text:input})});
   a.equal((await post("https://example.invalid")).status,403);
   const result=await post(base);a.equal(result.status,200);a.deepEqual((await result.json()).payload,good());
 }finally{child.kill();await stopped;provider.closeAllConnections();await new Promise(done=>provider.close(done));}
});

