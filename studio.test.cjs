"use strict";
const test=require("node:test"),a=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {architectTurn,reviewBody}=require("./architect.cjs");
const {Project,validatePlan,applyUpdates}=require("./project.cjs");
const {buildTurn}=require("./product-provider.cjs");
const api=require("./openai.cjs");
const base={request:"תכין אפיון ראשון לפרויקט",target:"Lovable",mode:"handoff",depth:"long",history:[],feedback:""};
const plan=[{id:"n1",label:"אפיון",acceptance:"תהליך מאושר",depends_on:[]},{id:"n2",label:"מסכים",acceptance:"אפשר לפתוח הזמנה",depends_on:["n1"]}];
const fail=m=>Error(m);
const text=t=>[{type:"message",content:[{type:"output_text",text:t}]}];
const call=(name,args)=>[{type:"function_call",call_id:"call123",name,arguments:JSON.stringify(args)}];
const run=(options)=>architectTurn({data:base,advisorModel:"configured-deepseek",fail,advisor:()=>{throw Error("unexpected advisor")},...options});
test("direct answer, short/long and owner corrections preserve target and evidence",async()=>{
 const r=await run({data:{...base,request:"תוציא קצר",history:[{role:"user",content:"רק מנהל מאשר"},{role:"assistant",content:"הבנתי"}]},openai:async b=>{
 a.equal(b.model,api.model());a.ok(b.instructions.includes("Short handoff"));a.ok(b.input[0].content.includes("מנהל"));return text("Spec and prompt.");}});
 a.equal(r.review,"none");a.equal(r.answer,"Spec and prompt.");a.equal(buildTurn(base,fail).depth,"long");
});
test("security consultant receives fixed topics only; GPT owns final synthesis",async()=>{
 const content="חשבון הארגון צריך הרשאות. Private customer context A.";
 let o=0,d=0;
 const r=await run({data:{...base,request:content},openai:async b=>{
 if(!o++){return call("review_product_security",{surface:"web_app",topics:["authorization","audit_logging"]});}
 a.equal(b.input.at(-1).type,"function_call_output");a.match(b.input.at(-1).output,/Advice/);return text("Combined answer.");},
 advisor:async b=>{d++;const body=JSON.stringify(b);a.ok(!body.includes("Private customer"));a.ok(body.includes("Server-side authorization"));return "Advice on checking roles."; }});
 a.equal(o,2);a.equal(d,1);a.equal(r.review,"completed");
 a.throws(()=>reviewBody({topics:["unlisted"],surface:"web_app"},"test"));
 a.throws(()=>reviewBody({topics:["authorization"],surface:"web_app",raw:content},"test"));
});
test("upstream refusal is terminal; failure of the defensive advisor is transparent",async()=>{
 let d=0;const r=await run({openai:async()=>[{type:"message",content:[{type:"refusal",refusal:"Provider response."}]}],advisor:()=>d++});
 a.equal(r.answer,"Provider response.");a.equal(d,0);
 let i=0;const partial=await run({openai:async()=>i++?text("Independent answer"):call("review_product_security",{topics:["authorization"],surface:"web_app"}),
 advisor:async()=>{throw Error("network");}});a.equal(partial.review,"unavailable");
});
test("project workflow survives restart, preserves siblings, supports blocked, completion and reopening",async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"wanna-stage-"));
 try{
  const project=new Project(root);a.equal(project.read().revision,0);
  let n=0;const made=await run({project,data:{...base,project_revision:0},openai:async()=>n++?text("מסלול מוכן"):call("create_project_workflow",{steps:plan})});a.equal(made.project.steps.length,2);
  const request="סיימנו את האפיון, המסכים חסומים.";
  n=0;const r=await run({project,data:{...base,request,project_revision:1},openai:async()=>n++?text("עודכן"):call("record_project_progress",{changes:[
   {id:"n1",status:"done",evidence:"סיימנו את האפיון"},{id:"n2",status:"blocked",evidence:"המסכים חסומים"}]})});
  a.equal(r.project.revision,2);const reopened=new Project(root);a.equal(reopened.read().steps[1].status,"blocked");
  const updated=applyUpdates(reopened.read().steps,[{id:"n2",status:"done",evidence:"סיימנו מסכים"}],"סיימנו מסכים");reopened.save(2,updated);
  a.ok(reopened.read().steps.every(s=>s.status==="done"));a.throws(()=>project.save(2,updated));
  a.throws(()=>applyUpdates(updated,[{id:"n1",status:"active",evidence:"guess"}],"שלום"));
  reopened.save(3,applyUpdates(updated,[{id:"n2",status:"active",evidence:"תיקון"}],"תיקון"));a.equal(reopened.read().steps[0].status,"done");
  a.throws(()=>validatePlan([{...plan[0],depends_on:["n2"]},plan[1]]));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("failed GPT final response never commits a proposed project update",async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"wanna-defer-"));try{
 const project=new Project(root);let turns=0;
 await a.rejects(run({project,data:{...base,project_revision:0},openai:async()=>{if(!turns++)return call("create_project_workflow",{steps:plan});throw Error("network");}}));
 a.equal(project.read().revision,0);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("repository context is opt-in, bounded and cannot traverse paths",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"wanna-context-"));try{
 const project=new Project(root);fs.mkdirSync(path.join(root,"src"));fs.writeFileSync(path.join(root,"src","main.ts"),"x".repeat(10000));fs.writeFileSync(path.join(root,".env"),"example");
 a.deepEqual(project.view().files,["src/main.ts"]);a.deepEqual(project.excerpts([]),[]);
 const e=project.excerpts(["src/main.ts"])[0];a.equal(e.truncated,true);a.equal(e.excerpt.length,8192);
 a.throws(()=>project.excerpts(["../unrelated"]));a.throws(()=>project.excerpts([".env"]));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("official OpenAI adapter scopes authorization and disables storage/redirects",async()=>{
 const old=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY="dummy-openai";
 try{const got=await api.response({model:"test",input:"sample"},async(url,opts)=>{
 a.equal(url,"https://api.openai.com/v1/responses");a.equal(opts.headers.Authorization,"Bearer dummy-openai");a.equal(opts.redirect,"error");a.equal(JSON.parse(opts.body).store,false);
 return {ok:true,json:async()=>({status:"completed",output:text("OK")})};});a.equal(got[0].content[0].text,"OK");}
 finally{if(old===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=old;}
});
test("normal local HTTP route: attach folder, plan, report by chat, manual change, restart and finish",async()=>{
 const {spawn}=require("node:child_process"),{once}=require("node:events");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"wanna-http-"));const repo=path.join(root,"demo");
 fs.mkdirSync(repo);fs.writeFileSync(path.join(repo,"README.md"),"Hello");
 const stub=path.join(root,"stub.cjs");
 fs.writeFileSync(stub,`
 const real=global.fetch;
 global.fetch=async(url,o)=>{
  if(String(url)!=="https://api.openai.com/v1/responses")return real(url,o);
  const b=JSON.parse(o.body),last=b.input.at(-1);
  const call=(name,args)=>[{type:"function_call",call_id:"call1",name,arguments:JSON.stringify(args)}];
  let output;
  if(last.type==="function_call_output")output=[{type:"message",content:[{type:"output_text",text:"עודכן."}]}];
  else if(JSON.parse(last.content).owner_request==="צור מסלול")output=call("create_project_workflow",{steps:${JSON.stringify(plan)}});
  else output=call("record_project_progress",{changes:[{id:"n1",status:"done",evidence:"סיימנו אפיון"},{id:"n2",status:"active",evidence:"מסכים בעבודה"}]});
  return {ok:true,json:async()=>({status:"completed",output})};
 };`);
 let child,stopped,origin;
 async function start(){
   child=spawn(process.execPath,["--require",stub,path.join(__dirname,"server.cjs"),"--studio","--no-open"],{env:{...process.env,LOCALAPPDATA:path.join(root,"settings"),OPENAI_API_KEY:"dummy-local",VENICE_API_KEY:"dummy-local"},stdio:["ignore","pipe","inherit"]});
   stopped=once(child,"exit");const [line]=await once(child.stdout,"data");origin=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
 }
 const post=async(route,obj)=>{const r=await fetch(origin+route,{method:"POST",headers:{Origin:origin,"X-Wanna-Request":"spec","Content-Type":"application/json"},body:JSON.stringify(obj)});return {status:r.status,data:await r.json()};};
 try{
  await start();const page=await (await fetch(origin+"/")).text();a.ok(page.includes('id="projectPane"'));a.ok(page.includes('id="depth"'));
  const opened=(await post("/project/open",{folder:repo})).data.project;
  const make=await post("/product",{...base,request:"צור מסלול",project_id:opened.id,project_revision:0});a.equal(make.status,200);a.equal(make.data.project.steps.length,2);
  const change=await post("/product",{...base,request:"סיימנו אפיון, מסכים בעבודה",project_id:opened.id,project_revision:1});a.equal(change.data.project.steps[1].status,"active");
  const stale=await post("/project/status",{project_id:opened.id,project_revision:1,id:"n2",status:"done"});a.equal(stale.status,422);
  child.kill();await stopped;child=null;await start();
  const state=(await (await fetch(origin+"/project")).json()).project;a.equal(state.revision,2);a.equal(state.steps[1].status,"active");
  const done=await post("/project/status",{project_id:state.id,project_revision:2,id:"n2",status:"done"});a.ok(done.data.project.steps.every(x=>x.status==="done"));
  a.equal(fs.readFileSync(path.join(repo,"README.md"),"utf8"),"Hello");
 }finally{if(child){child.kill();await stopped;}fs.rmSync(root,{recursive:true,force:true});}
});
test("project panel shows current and blocked stages, finished graph and folder changes",()=>{
 const vm=require("node:vm");const nodes=new Map();let switches=0,colors;
 function el(){return {children:[],textContent:"",value:"",hidden:false,append(...items){this.children.push(...items);},replaceChildren(){this.children=[];},setAttribute(){}};}
 const doc={getElementById(id){if(!nodes.has(id))nodes.set(id,el());return nodes.get(id);},createElement:el,dispatchEvent(){switches++;}};
 const ctx={document:doc,Event:class{},WannaFlow:{render(g,c){colors=c;return el();}}};
 const exported=vm.runInNewContext(fs.readFileSync(path.join(__dirname,"project-ui.js"),"utf8")+"\nProjectPanel",ctx);
 const baseProject={id:"demo",name:"Demo",folder:"/dev/demo",files:["src/app.ts"],steps:validatePlan(plan)};
 exported.render({...baseProject,steps:baseProject.steps.map((s,i)=>({...s,status:i?"blocked":"active"}))});
 a.match(nodes.get("progressLine").textContent,/חסום/);a.match(nodes.get("progressLine").textContent,/בעבודה/);
 a.notEqual(colors.n1.color,colors.n2.color);a.equal(nodes.get("stageRows").children.length,2);a.equal(switches,0);
 exported.render({...baseProject,steps:baseProject.steps.map(s=>({...s,status:"done"}))});a.match(nodes.get("progressLine").textContent,/הפרויקט הושלם/);
 exported.render({...baseProject,id:"different"});a.equal(switches,1);
});
