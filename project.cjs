"use strict";
const fs=require("node:fs"),path=require("node:path");
const {randomUUID}=require("node:crypto");
const {execFile}=require("node:child_process");
const {promisify}=require("node:util");
const STAGES=["pending","active","blocked","done"];
const FORMATS=new Set([".md",".txt",".ts",".tsx",".js",".jsx",".cjs",".py",".go",".cs",".rs",".java",".kt",".css",".html",".json",".yaml",".yml"]);
const skip=/^(?:\.|node_modules$|vendor$|dist$|build$|coverage$|target$|bin$|obj$|venv$|__pycache__$)|secrets?|credentials?|tokens?|password|(?:^|[._-])keys?(?:$|[._-])|lock\.(?:json|yaml)|\.min\./i;
class ProjectError extends Error {}
function bad(msg){throw new ProjectError(msg);}
const text=(s,max)=>typeof s==="string"&&s.trim()&&s.length<=max;
function inventory(root){
  const files=[],queue=[["",0]];
  for(let i=0;i<queue.length&&i<100&&files.length<100;i++){
    const [dir,depth]=queue[i];let rows;
    try{rows=fs.readdirSync(path.join(root,dir),{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name));}catch{continue;}
    for(const f of rows){
      if(f.isSymbolicLink()||skip.test(f.name))continue;
      const rel=path.posix.join(dir,f.name);
      if(f.isDirectory()&&depth<3&&queue.length<100)queue.push([rel,depth+1]);
      else if(f.isFile()&&FORMATS.has(path.extname(f.name).toLowerCase())&&files.length<100)files.push(rel);
    }
  }
  return files;
}
function checkedDir(dir,create){
  if(create)fs.mkdirSync(dir,{recursive:true});
  if(!fs.existsSync(dir))return false;
  const stat=fs.lstatSync(dir);
  if(!stat.isDirectory()||stat.isSymbolicLink())bad("נתיב מעקב הפרויקט אינו תיקייה מקומית תקינה.");
  return true;
}
class Project {
  constructor(folder){
    if(!text(folder,4096)||!path.isAbsolute(folder))bad("בחר תיקיית פרויקט או הזן נתיב מלא.");
    try{this.root=fs.realpathSync(folder);if(!fs.statSync(this.root).isDirectory())throw Error();}catch{bad("תיקיית הפרויקט לא נמצאה או שאינה נגישה.");}
    this.dir=path.join(this.root,".wanna-studio");
    this.id=randomUUID();this.name=path.basename(this.root)||"Project";
  }
  read(){
    const empty={revision:0,steps:[]};
    if(!checkedDir(this.dir,false))return empty;
    const dirs=fs.readdirSync(this.dir).filter(x=>/^r\d{8}$/.test(x)).sort();
    if(!dirs.length)return empty;
    try{
      const name=dirs.at(-1),dir=path.join(this.dir,name);checkedDir(dir,false);
      const file=path.join(dir,"state.json");
      if(!fs.lstatSync(file).isFile())throw Error();
      const s=JSON.parse(fs.readFileSync(file,"utf8"));
      if(s.revision!==Number(name.slice(1))||!Array.isArray(s.steps)||!s.steps.length)throw Error();
      validatePlan(s.steps);
      if(s.steps.some(n=>!STAGES.includes(n.status)))throw Error();
      return s;
    }catch{bad("קובץ מצב הפרויקט אינו קריא. העדכון נעצר כדי לשמור את הגרסה הקיימת.");}
  }
  view(state=this.read()){
    return {id:this.id,name:this.name,folder:this.root,files:inventory(this.root),...state};
  }
  excerpts(names){
    if(!Array.isArray(names)||names.length>3)bad("אפשר לצרף עד שלושה קבצים לכל הודעה.");
    const allowed=new Set(inventory(this.root));
    return [...new Set(names)].map(name=>{
      if(!allowed.has(name))bad("הקובץ אינו ברשימת הקבצים הזמינים מהפרויקט.");
      const file=path.join(this.root,name);
      if(fs.realpathSync(file)!==file||!fs.lstatSync(file).isFile())bad("נתיב הקובץ השתנה. רענן את הפרויקט.");
      const fd=fs.openSync(file,"r");try{
        const b=Buffer.alloc(8192),n=fs.readSync(fd,b,0,b.length,0);
        if(b.subarray(0,n).includes(0))bad("אפשר לצרף קובצי טקסט בלבד.");
        const content=b.subarray(0,n).toString("utf8").replace(/(?:sk-(?:proj-)?|VENICE_(?:ADMIN|INFERENCE)_KEY_|ghp_)[A-Za-z0-9_-]{12,}/g,"[redacted]");
        return {file:name,excerpt:content,truncated:fs.fstatSync(fd).size>n};
      }finally{fs.closeSync(fd);}
    });
  }
  save(revision,steps){
    if(this.read().revision!==revision)bad("הפרויקט השתנה בחלון אחר. רענן לפני עדכון.");
    checkedDir(this.dir,true);
    const next={revision:revision+1,updated_at:new Date().toISOString(),steps};
    const tmp=fs.mkdtempSync(path.join(this.dir,"write-"));
    try{
      fs.writeFileSync(path.join(tmp,"state.json"),JSON.stringify(next,null,2),{mode:0o600});
      fs.renameSync(tmp,path.join(this.dir,"r"+String(next.revision).padStart(8,"0")));
      return next;
    }catch{bad("שמירת הגרסה נכשלה. רענן ובדוק הרשאות כתיבה לפני ניסיון נוסף.");}
    finally{fs.rmSync(tmp,{force:true,recursive:true});}
  }
}
function validatePlan(steps){
  if(!Array.isArray(steps)||!steps.length||steps.length>12)bad("מסלול העבודה דורש בין שלב אחד ל־12 שלבים.");
  const seen=new Set();let edges=0;
  return steps.map((s,i)=>{
    if(!s||s.id!=="n"+(i+1)||!text(s.label,52)||/[\x00-\x1f]/u.test(s.label)||!text(s.acceptance,260)||!Array.isArray(s.depends_on)||
       s.depends_on.some(id=>!seen.has(id))||new Set(s.depends_on).size!==s.depends_on.length)bad("שלב או קשר במסלול העבודה אינו תקין.");
    edges+=s.depends_on.length;if(edges>24)bad("מסלול העבודה תומך בעד 24 קשרים.");
    seen.add(s.id);
    return {id:s.id,label:s.label.trim(),acceptance:s.acceptance.trim(),depends_on:s.depends_on,status:"pending",evidence:""};
  });
}
function applyUpdates(steps,changes,request){
  if(!Array.isArray(changes)||!changes.length||changes.length>steps.length)bad("עדכון השלבים אינו תקין.");
  const copy=steps.map(x=>({...x})),used=new Set();
  for(const c of changes){
    const step=copy.find(x=>x.id===c?.id);
    if(!step||used.has(c.id)||!STAGES.includes(c.status)||!text(c.evidence,260)||!request.includes(c.evidence))bad("לעדכון נדרש דיווח מפורש על שלב קיים.");
    step.status=c.status;step.evidence=c.evidence;used.add(c.id);
  }
  return copy;
}
async function choose(){
  if(process.platform!=="win32")bad("הזן את הנתיב המלא של תיקיית הפרויקט.");
  const env={...process.env};for(const k of ["VENICE_API_KEY","OPENAI_API_KEY","WANNA_MODEL_API_KEY"])delete env[k];
  const cmd="Add-Type -AssemblyName System.Windows.Forms; $d=New-Object System.Windows.Forms.FolderBrowserDialog; $d.ShowNewFolderButton=$false; if ($d.ShowDialog() -eq 'OK') { [Console]::OutputEncoding=[Text.Encoding]::UTF8; [Console]::Write($d.SelectedPath) }; $d.Dispose()";
  try{const p=await promisify(execFile)(path.join(process.env.SystemRoot,"System32","WindowsPowerShell","v1.0","powershell.exe"),["-STA","-NoProfile","-Command",cmd],{env,windowsHide:true,timeout:180000});return p.stdout.replace(/^\uFEFF/,"").trim();}
  catch{bad("לא ניתן לפתוח את בוחר התיקיות. אפשר להזין נתיב מלא.");}
}
function lastProjectFile(){
  if(!process.env.LOCALAPPDATA)return null;
  return path.join(process.env.LOCALAPPDATA,"WANNA-Prompt-Studio","last-project.json");
}
function restore(){
  const file=lastProjectFile();if(!file)return null;
  try{const p=new Project(JSON.parse(fs.readFileSync(file,"utf8")).folder);p.read();return p;}catch{return null;}
}
function remember(project){
  const file=lastProjectFile();if(!file)return;
  const tmp=file+"."+randomUUID()+".tmp";
  try{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(tmp,JSON.stringify({folder:project.root}),{flag:"wx",mode:0o600});fs.renameSync(tmp,file);}
  catch{bad("לא ניתן לשמור את הבחירה בתיקיית ההגדרות המקומית.");}
  finally{fs.rmSync(tmp,{force:true});}
}
module.exports={Project,ProjectError,validatePlan,applyUpdates,choose,STAGES,restore,remember};
