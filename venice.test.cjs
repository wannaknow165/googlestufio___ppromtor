const test=require("node:test"),a=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {BASE,verify,authorization}=require("./venice.cjs"),{productTurn}=require("./product-provider.cjs"),flow=require("./flow.js");
test("Venice verification uses the authentication endpoint, rejects invalid or disabled keys, stops redirects",async()=>{
 const req=(status,data={})=>async(url,opts)=>{a.equal(url,BASE+"/api_keys/rate_limits");a.equal(opts.redirect,"error");a.equal(opts.headers.Authorization,"Bearer dummy-test");return {status,ok:status===200,json:async()=>data};};
 for(const [status,data,expected] of [[200,{data:{accessPermitted:true}},0],[200,{data:{accessPermitted:false}},4],[200,{},2],[401,{},3],[403,{},2],[500,{},2]]){
   a.equal(await verify("dummy-test",req(status,data)),expected);
 }
});
test("Venice credential remains scoped to the exact official chat endpoint",()=>{
 const env={VENICE_API_KEY:"dummy-venice",WANNA_MODEL_API_KEY:"dummy-general"};
 a.equal(authorization(new URL(BASE+"/chat/completions"),env),"Bearer dummy-venice");
 for(const url of ["https://api.venice.ai.example.org/api/v1/chat/completions","http://127.0.0.1:8080/v1/chat/completions"]){
   a.equal(authorization(new URL(url),env),"Bearer dummy-general");
   a.equal(authorization(new URL(url),{VENICE_API_KEY:"dummy-venice"}),undefined);
 }
 a.throws(()=>authorization(new URL(BASE+"/chat/completions"),{}));
});
test("first-turn graph renders from present request without a saved project",async()=>{
 const g={nodes:[{id:"n1",label:"Review order"},{id:"n2",label:"Approve"},{id:"n3",label:"Revise"}],
 edges:[{from:"n1",to:"n2",label:"Ready"},{from:"n1",to:"n3",label:"Incomplete"},{from:"n3",to:"n1",label:"Retry"}]};
 const data={request:"צייר את תהליך אישור ההזמנה",target:"Lovable",feedback:"",mode:"flow",history:[]};
 const response=await productTurn(data,"test",async(body)=>{a.equal(body.messages.length,2);return JSON.stringify(g);},m=>new Error(m));
 a.ok(response.answer.startsWith("flowchart TD"));a.deepEqual(response.graph,g);
 const clarified=await productTurn(data,"test",async()=>JSON.stringify({question:"איזה תהליך להציג?"}),m=>new Error(m));
 a.equal(clarified.answer,"איזה תהליך להציג?");
 a.throws(()=>flow.validate({...g,edges:[{from:"n1",to:"missing"}]}));
 const tag=(name)=>({name,children:[],setAttribute(){},append(...x){this.children.push(...x)}});
 global.document={createElementNS:(ns,n)=>tag(n)};try{const svg=flow.render(g);a.equal(svg.name,"svg");a.equal(svg.children.filter(n=>n.name==="rect").length,3);}finally{delete global.document;}
});
test("Venice compact mode omits unavailable structured output and still validates",async()=>{
 const {callModel,settings,generate}=require("./server.cjs"),core=require("./core.js");
 const savedFetch=global.fetch;const vars=["WANNA_MODEL_BASE_URL","VENICE_API_KEY"];const old=vars.map(k=>process.env[k]);
 try{
  process.env.WANNA_MODEL_BASE_URL=BASE;process.env.VENICE_API_KEY="dummy-test";
  global.fetch=async(url,opts)=>{a.equal(url.href,BASE+"/chat/completions");a.equal(opts.headers.Authorization,"Bearer dummy-test");const b=JSON.parse(opts.body);a.equal(b.response_format,undefined);a.ok(JSON.parse(b.messages[0].content).output_schema);return {ok:true,json:async()=>({choices:[{message:{content:"{}"}}]})};};
  await a.rejects(generate("כתוב אפיון למסך",settings),/אפיון תקין/);
 }finally{global.fetch=savedFetch;vars.forEach((k,i)=>old[i]===undefined?delete process.env[k]:process.env[k]=old[i]);}
});
