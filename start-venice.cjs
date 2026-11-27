"use strict";
const fs=require("node:fs"),path=require("node:path"),readline=require("node:readline");
const {Writable}=require("node:stream"),{randomUUID}=require("node:crypto"),{spawnSync}=require("node:child_process");
const {BASE,verify}=require("./venice.cjs");
function protect(value,encrypt){
  const op=encrypt?"Protect":"Unprotect";
  const input=encrypt?"[Text.Encoding]::UTF8.GetBytes($s)":"[Convert]::FromBase64String($s)";
  const output=encrypt?"[Convert]::ToBase64String($b)":"[Text.Encoding]::UTF8.GetString($b)";
  const script="$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;"+
    "$s=[Console]::In.ReadToEnd();$b=[Security.Cryptography.ProtectedData]::"+op+"("+input+",$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);[Console]::Out.Write("+output+")";
  const powershell=path.join(process.env.SystemRoot,"System32","WindowsPowerShell","v1.0","powershell.exe");
  const p=spawnSync(powershell,["-NoLogo","-NoProfile","-NonInteractive","-Command",script],{input:value,encoding:"utf8",windowsHide:true,timeout:15000});
  if(p.status!==0||!p.stdout)throw Error("Windows could not open or protect the saved key.");
  return p.stdout.trim();
}
function hiddenKey(label){
  process.stdout.write("Paste your "+label+" key (hidden; saved for this Windows user), then press Enter: ");
  const sink=new Writable({write(chunk,encoding,done){done();}});
  const rl=readline.createInterface({input:process.stdin,output:sink,terminal:true,historySize:0});
  return new Promise(resolve=>{
    let finished=false;
    const finish=s=>{if(!finished){finished=true;process.stdout.write("\n");resolve(s.trim());}};
    rl.once("SIGINT",()=>rl.close());
    rl.once("close",()=>finish(""));
    rl.question("",answer=>{finish(answer);rl.close();});
  });
}
async function readCredential(label,envName,fileName,verifyKey){
  if(process.platform!=="win32")throw Error("This launcher uses Windows credential protection.");
  const file=path.join(process.env.LOCALAPPDATA,"WANNA-Prompt-Studio",fileName+"-current-user.dpapi");
  const replace=process.argv.includes("--replace-key");
  let key=replace?"":(process.env[envName]||"").trim(),newKey=false;
  if(!key&&!replace&&fs.existsSync(file)){
    try{key=protect(fs.readFileSync(file,"utf8"),false);}
    catch{console.log("Enter a key for this Windows user.");}
  }
  for(;;){
    if(!key){key=await hiddenKey(label);newKey=true;}
    if(!key)return;
    const code=await verifyKey(key);
    if(code===0)break;
    if(code===5){console.log(label+" model lookup is restricted; actual access will be checked when you send a request.");break;}
    if(code===3){console.log(label+" rejected this key. Enter another key or press Enter to exit.");key="";continue;}
    if(code===4)throw Error("The key authenticated, but inference access is disabled. Check Venice API settings.");
    throw Error(label+" could not verify access. Check your network and API settings.");
  }
  if(newKey){
    const encrypted=protect(key,true);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    const tmp=file+"."+randomUUID()+".tmp";
    try{fs.writeFileSync(tmp,encrypted,{flag:"wx",mode:0o600});fs.renameSync(tmp,file);}
    finally{fs.rmSync(tmp,{force:true});}
  }
  return key;
}
async function start(){
  const hybrid=process.argv.includes("--studio");
  if(hybrid){
    const key=await readCredential("OpenAI","OPENAI_API_KEY","openai",require("./openai.cjs").verify);
    if(!key)return;
    process.env.OPENAI_API_KEY=key;
  }
  const key=await readCredential("Venice Inference","VENICE_API_KEY","venice",verify);
  if(!key)return;
  process.env.VENICE_API_KEY=key;process.env.WANNA_MODEL_BASE_URL=BASE;
  console.log("Venice authenticated. Opening the formatter.");
  require("./server.cjs").runServer({hybrid});
}
if(require.main===module)start().catch(e=>{console.error(e.message);process.exitCode=1;});
