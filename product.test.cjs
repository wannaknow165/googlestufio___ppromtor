const test=require('node:test'), assert=require('node:assert/strict'), http=require('node:http');
const {spawn}=require('node:child_process'),{once}=require('node:events'),path=require('node:path');
const {buildTurn,productTurn}=require('./product-provider.cjs');
const fail=msg=>new Error(msg);
const turn={request:'אני מבקש מסך לקריאת נתונים קיימים',feedback:'טקסט אבחוני מהכלי הקודם',mode:'handoff',target:'Lovable',history:[]};
test('quoted feedback stays separate; only final answer is returned',async()=>{
  const reply=await productTurn(turn,'test',async(body,timeout)=>{
    assert.equal(timeout,90);assert.equal(body.max_tokens,6000);
    const u=JSON.parse(body.messages.at(-1).content);assert.equal(u.quoted_builder_feedback,turn.feedback);assert.equal(u.owner_request,turn.request);
    return '<think>internal</think>\nDisplay existing events.';
  },fail);
  assert.equal(reply.answer,'Display existing events.');
  assert.throws(()=>buildTurn({...turn,history:[{role:'system',content:'x'},{role:'assistant',content:'x'}]},fail));
});
test('working provider chat uses primary model and carries decisions into next turn',async()=>{
  const calls=[];const mock=http.createServer(async(req,res)=>{
    let text='';for await(const chunk of req)text+=chunk;calls.push(JSON.parse(text));
    res.end(JSON.stringify({choices:[{message:{content:'Display existing events.',reasoning_content:'hidden'}}]}));
  });
  await new Promise(ok=>mock.listen(0,'127.0.0.1',ok));
  const proc=spawn(process.execPath,[path.join(__dirname,'server.cjs'),'--no-open'],{stdio:['ignore','pipe','inherit'],env:{...process.env,WANNA_MODEL_API_KEY:'',WANNA_MODEL_BASE_URL:'http://127.0.0.1:'+mock.address().port}});
  const stopped=once(proc,'exit');
  try{
    const [line]=await once(proc.stdout,'data');const origin=String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const post=async data=>(await fetch(origin+'/product',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Wanna-Request':'spec'},body:JSON.stringify(data)})).json();
    assert((await (await fetch(origin+'/')).text()).includes('id="direct"'));
    const first=await post(turn);assert.equal(first.answer,'Display existing events.');assert.equal(first.model,require('./models.json').primary);
    const second=await post({...turn,target:'Claude Code',mode:'prompt',request:'שמור את ההחלטה ותוציא לבנייה',history:[{role:'user',content:first.user_turn},{role:'assistant',content:first.answer}]});
    assert.equal(second.answer,first.answer);assert.equal(calls[1].messages.length,4);
    assert.equal(JSON.parse(calls[1].messages[1].content).target,'Lovable');assert.equal(JSON.parse(calls[1].messages[3].content).target,'Claude Code');
    assert(!JSON.stringify(second).includes('hidden'));assert(!calls[1].response_format);
  }finally{proc.kill();await stopped;mock.closeAllConnections();await new Promise(ok=>mock.close(ok));}
});
