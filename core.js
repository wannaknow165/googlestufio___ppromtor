/* Shared by the offline launcher and the local provider runtime. */
const WannaSpec = (() => {
  const size = value => Array.from(value).length;
  const object = v => v !== null && typeof v === "object" && !Array.isArray(v);
  const words = /[\p{L}\p{N}]+(?:['’_-][\p{L}\p{N}]+)*/gu;
  const marked = /\x60{3}[\s\S]*?\x60{3}|\x60[^\x60\r\n]+\x60/g;
  const bareIdentifiers = /(?:https?:\/\/[^\s\x60"<>]+|(?:[A-Za-z]:[\\/]|\.{0,2}\/|--?[\w])[^\s\x60"<>]*|[\p{L}\d_-]+(?:[./\\][\p{L}\d_+~-]+)+)/gu;
  const errors = {
    type:"סוג הנתון שגוי", required:"שדה חובה חסר", extra:"שדה לא מוכר", enum:"ערך לא מורשה",
    minLength:"ערך ריק", maxLength:"חריגה ממכסת התווים", minItems:"מעט מדי פריטים", maxItems:"יותר מדי פריטים",
    language:"נמצאו אותיות מחוץ לכתב הלטיני", original:"אסימון המקור אינו תואם לקלט",
    literal:"קטע מילולי השתנה או חסר", words:"יותר מ־12 מילים במשפט", connector:"נמצאה מילת חיבור אסורה",
    comma:"יותר משלושה פריטים ברשימת פסיקים", imperative:"ניסוח שאינו ציווי", prose:"נדרש תוכן מילולי",
    json:"נדרש אובייקט JSON תקין ללא טקסט מסביב"
  };
  const hasToken = (source, token) => {
    const escaped = token.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
    return new RegExp("(?<![\\p{L}\\p{M}\\p{N}_])"+escaped+"(?![\\p{L}\\p{M}\\p{N}_])","u").test(source);
  };
  function checkInput(text, cfg) {
    if(typeof text !== "string" || !text.trim()) return "הזן בקשה בעברית.";
    if(size(text)>cfg.hebrew_input_cap) return "הבקשה חורגת ממגבלת " + cfg.hebrew_input_cap + " תווים.";
    if(!/[א-ת]/u.test(text)) return "נדרש טקסט בקשה בעברית. אפשר לשלב שמות ופקודות באנגלית.";
    if([...text.matchAll(marked)].some(m=>size(m[0])>140))
      return "קטע קוד מסומן חורג מ־140 תווים. פצל את הבקשה כדי לשמור אותו במלואו.";
    return "";
  }
  function envelope(text, contracts, schema) {
    return {language_contract:contracts.language_contract, brevity_contract:contracts.brevity_contract,
      output_protocol:contracts.output_protocol, output_schema:schema, user_input:text};
  }
  function route(text, cfg) {
    const artifactPattern = /(\d+)\s*(?:קבצים|תוצרים|מסמכים|מסכים|files?\b|artifacts?\b|screens?\b)/giu;
    const items=text.split(/\r?\n/).filter(x=>/^\s*(?:[-*•]|\d+[.)])\s+/.test(x)).length;
    if(items>4 || [...text.matchAll(artifactPattern)].some(m=>Number(m[1])>4) ||
       /(?:חמישה|חמש|שישה|שש|שבעה|שבע|שמונה|תשעה|תשע|עשרה|עשר)\s+(?:קבצים|תוצרים|מסמכים|מסכים)/u.test(text) ||
       /\bcode\b|(?:^|[^\p{L}])(?:ו?קוד|הקוד|בקוד|לקוד)(?!\p{L})/iu.test(text)) return cfg.route_code;
    const statements=text.split(/[.!?;\n]+/).map(x=>x.trim()).filter(Boolean);
    const positive=new Set(statements.filter(x=>!/^(?:אל|לא|אין|אסור)\s+/.test(x)));
    const operations=[
      /^(אל\s+|לא\s+|אין\s+|אסור\s+)?(?:שמור|לשמור|תשמור|שומרים)\s+(.+)$/u,
      /^(אל\s+|לא\s+|אין\s+|אסור\s+)?(?:שלח|לשלוח|תשלח|שולחים)\s+(.+)$/u,
      /^(אל\s+|לא\s+|אין\s+|אסור\s+)?(?:הצג|להציג|תציג|מציגים)\s+(.+)$/u,
      /^(אל\s+|לא\s+|אין\s+|אסור\s+)?(?:מחק|למחוק|תמחק|מוחקים)\s+(.+)$/u
    ];
    const opposites=operations.some(re=>{
      const directions=new Map();
      for(const line of statements){
        const m=line.match(re);if(!m)continue;
        const target=m[2].replace(/^את\s+/u,"").trim();
        const sign=Boolean(m[1]);
        if(directions.has(target)&&directions.get(target)!==sign)return true;
        directions.set(target,sign);
      }
      return false;
    });
    const contradictory=statements.some(x=>/^(?:אל|לא)\s+/.test(x) && positive.has(x.replace(/^(?:אל|לא)\s+/,"")));
    if((text.match(/\r?\n[ \t]*\r?\n/g)||[]).length>6 || opposites || contradictory || /(?:דרישות סותרות|דרישות מנוגדות)/u.test(text)) return cfg.route_hard;
    return cfg.primary;
  }
  function inspect(value, schema, source) {
    const issues=[];
    const add=(path,code)=>{if(!issues.some(e=>e.path===path&&e.code===code)) issues.push({path,code});};
    function content(text,path) {
      if(!text.trim()) {add(path,"minLength");return;}
      let prose=text.replace(marked,literal=>{
        const inner=literal.startsWith("\x60\x60\x60")?literal.slice(3,-3):literal.slice(1,-1);
        if(!source.includes(literal) && !(inner.trim() && source.includes(inner) &&
           (/[\\/.={}:()[\]_-]/.test(inner)||/^(?:git|npm|node|python|pip|curl|dotnet|docker|go|adb|pwsh|mkdir)\s/i.test(inner)))) add(path,"literal");
        return " LITERAL ";
      });
      prose=prose.replace(/(?<![\p{L}\p{N}_])orig:([\p{L}\p{M}\p{N}_'-]+)/gu,(_,token)=>{
        if(!hasToken(source,token)) add(path,"original");
        return " ORIGINAL ";
      });
      prose=prose.replace(bareIdentifiers, token=>source.includes(token) ? " IDENTIFIER " : token);
      if([...prose].some(c=>/\p{L}/u.test(c)&&!/\p{Script=Latin}/u.test(c))) add(path,"language");
      for(const sentence of prose.split(/(?:[.!?](?=\s|$)|\n)+/u).map(s=>s.trim()).filter(Boolean)) {
        const tokens=sentence.match(words)||[];
        if(!tokens.length) add(path,"prose");
        if(tokens.length>12) add(path,"words");
        if(/\b(?:and|with|in\s+order\s+to|which|that)\b/i.test(sentence)) add(path,"connector");
        if((sentence.split(/[:;—–]/u).at(-1).match(/,/g)||[]).length>=3) add(path,"comma");
        if(!path.startsWith("/stack") && /^(?:you|we|i|they|it|he|she|the system|please|there is|there are|should|must)\b/i.test(sentence)) add(path,"imperative");
      }
    }
    function walk(v,s,path) {
      if(s.type==="object"){
        if(!object(v)){add(path,"type");return;}
        for(const k of Object.keys(v)) if(!Object.hasOwn(s.properties,k)) add(path+"/"+k,"extra");
        for(const k of s.required) {
          if(!Object.hasOwn(v,k)) add(path+"/"+k,"required");
          else walk(v[k],s.properties[k],path+"/"+k);
        }
      } else if(s.type==="array"){
        if(!Array.isArray(v)){add(path,"type");return;}
        if(v.length<s.minItems) add(path,"minItems");
        if(v.length>s.maxItems) add(path,"maxItems");
        v.forEach((item,i)=>walk(item,s.items,path+"/"+i));
      } else {
        if(typeof v!=="string"){add(path,"type");return;}
        if(s.enum&&!s.enum.includes(v)) add(path,"enum");
        if(size(v)<s.minLength) add(path,"minLength");
        if(size(v)>s.maxLength) add(path,"maxLength");
        if(!s.enum) content(v,path);
      }
    }
    walk(value,schema,"");
    if(object(value)) {
      const values=[value.task,...(Array.isArray(value.steps)?value.steps:[]),...(Array.isArray(value.stack)?value.stack:[])].filter(x=>typeof x==="string");
      const required=new Set([...source.matchAll(marked)].map(m=>m[0]));
      const unquoted=source.replace(marked," ");
      for(const m of unquoted.matchAll(bareIdentifiers)){
        const token=m[0].replace(/[.,;:!?]+$/u,"");
        if(token.length>1) required.add(token);
      }
      const names=/\b(?:[A-Z][A-Z0-9]{1,}|[A-Za-z][A-Za-z0-9]*(?:[-_][A-Za-z0-9]+){1,}|[A-Z][a-z]+[A-Z][a-zA-Z0-9]*|React|Python|Figma|Fiverr|Cursor|Redis|Docker|PostgreSQL|Vue|Svelte|pandas|numpy|sqlite|nodejs)\b/g;
      for(const m of unquoted.matchAll(names)) required.add(m[0]);
      for(const literal of required) if(!values.some(s=>s.includes(literal))) add("","literal");
    }
    return issues;
  }
  function review(raw,schema,source) {
    try {const value=JSON.parse(raw);return {value,issues:inspect(value,schema,source)};}
    catch {return {issues:[{path:"",code:"json"}]};}
  }
  function mergeRepair(first, next) {
    if(!object(first.value)||!object(next)||first.issues.some(e=>!e.path)) return next;
    const result={...next};
    for(const key of ["task","steps","stack","lang"]){
      const path="/"+key;
      if(!Object.hasOwn(first.value,key)) continue;
      const affected=first.issues.filter(e=>e.path===path||e.path.startsWith(path+"/"));
      if(!affected.length) result[key]=first.value[key];
      else if(Array.isArray(first.value[key]) && Array.isArray(next[key]) && !affected.some(e=>e.path===path)){
        result[key]=first.value[key].map((v,i)=>affected.some(e=>e.path===path+"/"+i)?next[key][i]:v);
      }
    }
    return result;
  }
  function repairData(first) {
    return {directive:"Correct only the listed paths. Preserve every valid field and list item. Return the entire JSON object.",issues:first.issues,previous:first.value??null};
  }
  function summary(source) {
    const first=source.trim().split(/(?<=[.!?])\s+|\r?\n/u)[0];
    return size(first)<=160?first:Array.from(first).slice(0,159).join("")+"…";
  }
  return {size,errors,checkInput,envelope,route,inspect,review,mergeRepair,repairData,summary};
})();
if(typeof module!=="undefined" && module.exports) module.exports=WannaSpec;
