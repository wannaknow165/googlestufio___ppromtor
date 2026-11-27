"use strict";
(()=>{
  if(location.hostname!=="127.0.0.1"||location.protocol!=="http:")return;
  const el=id=>document.getElementById(id);
  const panel=el("direct");panel.hidden=false;
  el("veniceStart").hidden=true;el("assistant").hidden=true;
  fetch("/settings").then(r=>r.json()).then(cfg=>{
    if(cfg.hybrid){el("providerName").textContent="פורמטר · "+cfg.architect_model;ProjectPanel.enable();}
    else if(cfg.provider_name==="Venice")el("providerName").textContent="Venice · "+cfg.models.primary;
  }).catch(()=>{});
  const history=[];
  document.addEventListener("wanna-project-changed",()=>{history.length=0;el("turns").replaceChildren();el("last").value="";el("lastActions").hidden=true;el("request").value="";el("feedback").value="";});
  let busy=false;
  const setBusy=value=>{busy=value;for(const id of ["talk","request","feedback","mode","target","depth"])el(id).disabled=value;};
  const bubble=(label,text)=>{
    const h=document.createElement("strong"),p=document.createElement("pre");
    h.textContent=label;p.textContent=text;p.dir="auto";p.style.cssText="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;margin:.3em 0 1em";
    el("turns").append(h,p);
  };
  el("talk").onclick=async()=>{
    if(busy)return;
    const request=el("request").value;
    if(!request.trim()){el("state").textContent="כתוב או הכתב מה תרצה להכין.";el("request").focus();return;}
    setBusy(true);el("state").textContent="מכין תשובה…";
    try{
      const res=await fetch("/product",{method:"POST",headers:{"Content-Type":"application/json","X-Wanna-Request":"spec"},
        body:JSON.stringify({...ProjectPanel.context(),request,depth:el("depth").value,target:el("target").value,mode:el("mode").value,feedback:el("feedback").value,history})});
      const result=await res.json();if(!res.ok)throw new Error(result.error);
      history.push({role:"user",content:result.user_turn},{role:"assistant",content:result.answer});
      bubble("הבקשה שלך",request);bubble("תשובת הפורמטר",result.answer);el("last").value=result.answer;
      if(result.project)ProjectPanel.render(result.project);
      if(result.graph)el("turns").append(WannaFlow.render(result.graph));
      el("lastActions").hidden=false;el("request").value="";el("feedback").value="";el("state").textContent=result.review==="completed"?"GPT שילב ייעוץ אבטחה מ־DeepSeek.":result.review==="unavailable"?"GPT השיב. DeepSeek לא היה זמין לייעוץ.":"אפשר להמשיך מכאן באותה שיחה.";
    }catch(e){el("state").textContent=e.message==="Failed to fetch"?"החיבור לשרת נכשל.":e.message;}
    finally{setBusy(false);}
  };
  el("copyAnswer").onclick=async()=>{
    const area=el("last");try{await navigator.clipboard.writeText(area.value);el("state").textContent="התשובה הועתקה.";}
    catch{area.hidden=false;area.focus();area.select();el("state").textContent="הטקסט מסומן. לחץ Ctrl+C.";}
  };
})();
