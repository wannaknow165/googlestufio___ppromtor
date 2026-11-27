"use strict";
const WannaFlow=(()=>{
  function validate(graph){
    const bad=()=>{throw new Error("המודל החזיר תרשים לא תקין. בקש ליצור את התרשים מחדש.");};
    const label=(v,max)=>typeof v==="string" && v.trim().length && [...v].length<=max && !/[\x00-\x1f]/u.test(v);
    if(!graph||!Array.isArray(graph.nodes)||!Array.isArray(graph.edges)||graph.nodes.length<1||graph.nodes.length>12||graph.edges.length>24)bad();
    const ids=new Set();
    for(const n of graph.nodes){
      if(!n||!/^n[1-9][0-9]?$/.test(n.id)||ids.has(n.id)||!label(n.label,56))bad();
      ids.add(n.id);
    }
    for(const e of graph.edges){
      if(!e||!ids.has(e.from)||!ids.has(e.to)||(e.label!==undefined&&e.label!==""&&!label(e.label,30)))bad();
    }
    return {nodes:graph.nodes.map(({id,label})=>({id,label})),edges:graph.edges.map(({from,to,label})=>({from,to,label:label||""}))};
  }
  function mermaid(graph){
    const esc=s=>s.replace(/[^ \p{L}\p{N}\p{M}_.-]/gu,c=>"#"+c.codePointAt(0)+";");
    return ["flowchart TD",...graph.nodes.map(n=>"    "+n.id+'["'+esc(n.label)+'"]'),...graph.edges.map(e=>"    "+e.from+" -->"+(e.label?'|"'+esc(e.label)+'"|':"")+" "+e.to)].join("\n");
  }
  function render(graph,statuses={}){
    const g=validate(graph), ns="http://www.w3.org/2000/svg";
    const tag=(name,attrs,txt)=>{const n=document.createElementNS(ns,name);for(const [a,v] of Object.entries(attrs))n.setAttribute(a,v);if(txt)n.textContent=txt;return n;};
    const levels=new Map(), incoming=new Set(g.edges.map(e=>e.to));
    const walk=start=>{levels.set(start,0);const queue=[start];for(let i=0;i<queue.length;i++){
      for(const e of g.edges.filter(e=>e.from===queue[i]))if(!levels.has(e.to)){levels.set(e.to,levels.get(e.from)+1);queue.push(e.to);}
    }};
    for(const n of [...g.nodes.filter(n=>!incoming.has(n.id)),...g.nodes])if(!levels.has(n.id))walk(n.id);
    const rows=[];for(const n of g.nodes)(rows[levels.get(n.id)]??=[]).push(n);
    const width=Math.max(420,...rows.map(r=>r.length*230+100)),height=rows.length*140+55;
    const root=tag("svg",{viewBox:"0 0 "+width+" "+height,role:"img","aria-label":"תרשים זרימה",style:"display:block;width:100%;max-height:75vh;min-height:230px;direction:ltr"});
    const aid="arrow"+String(Math.random()).slice(2);
    const defs=tag("defs",{}),marker=tag("marker",{id:aid,markerWidth:8,markerHeight:8,refX:7,refY:4,orient:"auto"});
    marker.append(tag("path",{d:"M0 0 L8 4 L0 8 Z",fill:"#447365"}));defs.append(marker);root.append(defs);
    const pos=new Map();rows.forEach((r,k)=>r.forEach((n,i)=>pos.set(n.id,{x:width/2+(i-(r.length-1)/2)*230,y:45+k*140})));
    for(const [i,e] of g.edges.entries()){
      const a=pos.get(e.from),b=pos.get(e.to),down=b.y>a.y;
      let d,cx,cy;
      if(down){const mid=(a.y+b.y)/2;d="M"+a.x+" "+(a.y+26)+" C"+a.x+" "+mid+" "+b.x+" "+mid+" "+b.x+" "+(b.y-28);cx=(a.x+b.x)/2;cy=mid-6;}
      else {const side=Math.max(a.x,b.x)+126+6*(i%4);d="M"+(a.x+94)+" "+(a.y+13)+" C"+side+" "+(a.y+35)+" "+side+" "+(b.y-35)+" "+(b.x+94)+" "+(b.y-13);cx=side-10;cy=(a.y+b.y)/2-4;}
      root.append(tag("path",{d,fill:"none",stroke:"#447365","stroke-width":2,"marker-end":"url(#"+aid+")"}));
      if(e.label)root.append(tag("text",{x:cx,y:cy,"text-anchor":"middle","font-size":12,fill:"#284a40",stroke:"#f6f6ed","stroke-width":4,"paint-order":"stroke"},e.label));
    }
    for(const n of g.nodes){
      const {x,y}=pos.get(n.id);root.append(tag("rect",{x:x-94,y:y-25,width:188,height:50,rx:10,fill:statuses[n.id]?.color||"#e0efce",stroke:"#527560"}));
      if(statuses[n.id])root.append(tag("text",{x,y:y+40,"text-anchor":"middle","font-size":12,fill:"#173e35"},statuses[n.id].status));
      const parts=n.label.match(/.{1,24}(?:\s|$)|.{1,24}/gu)||[n.label];parts.slice(0,3).forEach((line,i)=>root.append(tag("text",{x,y:y+5+(i-(Math.min(parts.length,3)-1)/2)*14,"text-anchor":"middle","font-size":13,fill:"#153e38"},line.trim())));
    }
    return root;
  }
  return {validate,mermaid,render};
})();
if(typeof module!=="undefined"&&module.exports)module.exports=WannaFlow;
