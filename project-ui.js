"use strict";
const ProjectPanel=(()=>{
  const el=id=>document.getElementById(id);
  const statuses={pending:"ממתין",active:"בעבודה",blocked:"חסום",done:"הושלם"};
  const colors={pending:"#e7ece9",active:"#bcdefd",blocked:"#ffd6c5",done:"#ceebbe"};
  let project=null,hybrid=false;
  const context=()=>hybrid?{project_id:project?.id||null,project_revision:project?.revision||0,files:[...el("projectFiles").selectedOptions].map(o=>o.value)}:{};
  const element=(tag,txt)=>{const n=document.createElement(tag);if(txt)n.textContent=txt;return n;};
  async function post(url,data){
    const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json","X-Wanna-Request":"spec"},body:JSON.stringify(data)});
    const payload=await r.json();if(!r.ok)throw Error(payload.error);return payload;
  }
  function render(value){
    const old=project;project=value;
    if(old&&old.id!==project?.id)document.dispatchEvent(new Event("wanna-project-changed"));
    el("projectScope").hidden=!project;
    el("projectTitle").textContent=project?project.name+" · "+project.folder:"";
    const diagram=el("deliveryGraph"),rows=el("stageRows");diagram.replaceChildren();rows.replaceChildren();el("projectFiles").replaceChildren();
    if(!project)return;
    for(const name of project.files){const opt=element("option",name);opt.value=name;el("projectFiles").append(opt);}
    const stages=project.steps;
    const n=stages.filter(s=>s.status==="done").length;
    const active=stages.filter(s=>s.status==="active"||s.status==="blocked").map(s=>s.label+" · "+statuses[s.status]);
    el("progressLine").textContent=!stages.length?"כדי ליצור דיאגרמה, תאר את הפרויקט ובקש מסלול עבודה.":n===stages.length?"הפרויקט הושלם · "+n+" שלבים":n+" מתוך "+stages.length+" שלבים הושלמו"+(active.length?" | "+active.join(" · "):"");
    if(!stages.length)return;
    const graph={nodes:stages.map(s=>({id:s.id,label:s.label})),edges:stages.flatMap(s=>s.depends_on.map(from=>({from,to:s.id,label:""})))};
    diagram.append(WannaFlow.render(graph,Object.fromEntries(stages.map(s=>[s.id,{color:colors[s.status],status:statuses[s.status]}]))));
    for(const s of stages){
      const row=element("div");row.className="stage-row";
      const name=element("strong",s.label);const info=element("span",s.acceptance);
      if(s.evidence)info.append(element("small","דיווח אחרון: "+s.evidence));
      const pick=element("select");pick.setAttribute("aria-label","מצב: "+s.label);
      for(const [k,title] of Object.entries(statuses)){const opt=element("option",title);opt.value=k;pick.append(opt);}pick.value=s.status;
      pick.onchange=async()=>{pick.disabled=true;try{const result=await post("/project/status",{...context(),id:s.id,status:pick.value});render(result.project);el("projectNotice").textContent="העדכון נשמר בתיקיית הפרויקט.";}catch(e){pick.value=s.status;el("projectNotice").textContent=e.message;}finally{pick.disabled=false;}};
      row.append(name,info,pick);rows.append(row);
    }
  }
  async function refresh(){const res=await fetch("/project");if(!res.ok)throw Error("טעינת המעקב נכשלה.");render((await res.json()).project);}
  async function enable(){
    hybrid=true;el("projectPane").hidden=false;
    const connect=async pick=>{
      try{const result=await post("/project/open",pick?{pick:true}:{folder:el("folderPath").value.trim()});render(result.project);el("projectNotice").textContent=result.project?"התיקייה מחוברת.":"";}
      catch(e){el("projectNotice").textContent=e.message;}
    };
    el("chooseProject").onclick=()=>connect(true);el("connectPath").onclick=()=>connect(false);
    el("refreshProject").onclick=()=>refresh().catch(e=>el("projectNotice").textContent=e.message);
    try{await refresh();}catch(e){el("projectNotice").textContent=e.message;}
  }
  return {context,render,enable};
})();
