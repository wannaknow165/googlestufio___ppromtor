"use strict";
(async()=>{
  const el=id=>document.getElementById(id);
  const source=el("source"), draft=el("draft");
  const local=location.hostname==="127.0.0.1"&&location.protocol==="http:";
  let cfg=JSON.parse(el("defaults").textContent);
  let snapshot=null, repairSent=false, current=null, version=0, busy=false;
  const note=(message,error=false)=>{el("status").textContent=message;el("status").classList.toggle("error",error);};
  function clearOutput() {
    current=null;el("result").hidden=true;el("repair").hidden=true;el("clipboardFallback").hidden=true;
    el("out").textContent="";el("clip").value="";note("");
  }
  function refreshCount(){
    el("count").textContent=WannaSpec.size(source.value)+" / "+cfg.models.hebrew_input_cap;
  }
  function invalidateSource(){
    version++;clearOutput();snapshot=null;repairSent=false;draft.value="";refreshCount();
  }
  source.addEventListener("input",invalidateSource);
  draft.addEventListener("input",()=>{version++;clearOutput();if(!repairSent)snapshot=null;});
  function ready(){
    const error=WannaSpec.checkInput(source.value,cfg.models);
    if(error){note(error,true);source.focus();return false;}return true;
  }
  function envelope(){return WannaSpec.envelope(source.value,cfg.contracts,cfg.schema);}
  async function clipboard(text,message) {
    try{await navigator.clipboard.writeText(text);note(message);return;}
    catch{el("clipboardFallback").hidden=false;const area=el("clip");area.value=text;area.focus();area.select();
      try{if(document.execCommand("copy")){el("clipboardFallback").hidden=true;note(message);return;}}catch{}
      note("הטקסט מסומן להעתקה ידנית. לחץ Ctrl+C.");}
  }
  function show(value){
    current=value;el("out").textContent=JSON.stringify(value,null,2);el("summary").textContent=WannaSpec.summary(source.value);
    el("result").hidden=false;el("repair").hidden=true;note("האפיון עבר את הבדיקות.");
  }
  el("prompt").onclick=async()=>{
    if(!ready())return;
    await clipboard(JSON.stringify(envelope(),null,2),"הבקשה הועתקה. הדבק אותה ב־ChatGPT והחזר לכאן את התשובה לבדיקה.");
  };
  el("verify").onclick=()=>{
    clearOutput();if(!ready())return;
    let report=WannaSpec.review(draft.value,cfg.schema,source.value);
    if(repairSent&&snapshot&&report.value!==undefined){
      const value=WannaSpec.mergeRepair(snapshot,report.value);
      report={value,issues:WannaSpec.inspect(value,cfg.schema,source.value)};
    }
    if(!report.issues.length){show(report.value);return;}
    if(!repairSent)snapshot=report;
    el("repair").hidden=repairSent;
    note(report.issues.slice(0,8).map(i=>(i.path||"/")+" — "+WannaSpec.errors[i.code]).join("\n"),true);
  };
  el("repair").onclick=async()=>{
    if(!snapshot||repairSent||!ready())return;
    repairSent=true;el("repair").hidden=true;
    await clipboard(JSON.stringify({...envelope(),repair:WannaSpec.repairData(snapshot)},null,2),
      "בקשת התיקון הועתקה. הדבק אותה בצ׳אט והחזר לכאן את התשובה המתוקנת.");
  };
  el("copy").onclick=async()=>{if(current)await clipboard(JSON.stringify(current,null,2),"ה־JSON הועתק.");};
  el("run").onclick=async()=>{
    if(busy||!ready())return;
    clearOutput();busy=true;el("run").disabled=true;const revision=version;
    note("ממתין לתשובת הספק…");
    try{
      const res=await fetch("/generate",{method:"POST",headers:{"Content-Type":"application/json","X-Wanna-Request":"spec"},body:JSON.stringify({text:source.value})});
      const data=await res.json();if(revision!==version)return;
      if(!res.ok) throw new Error(data.error||"הבקשה נכשלה.");
      if(WannaSpec.inspect(data.payload,cfg.schema,source.value).length)throw new Error("האפיון שהתקבל נכשל בבדיקה המקומית.");
      show(data.payload);
    }catch(e){if(revision===version)note(e.message==="Failed to fetch"?"השרת המקומי אינו זמין.":e.message,true);}
    finally{busy=false;el("run").disabled=false;}
  };
  refreshCount();
  if(local){
    try{const res=await fetch("/settings");if(!res.ok)throw Error();cfg=await res.json();refreshCount();el("run").hidden=false;}
    catch{note("השרת המקומי אינו זמין. אפשר להשתמש במסלול ChatGPT.",true);}
  }
})();
