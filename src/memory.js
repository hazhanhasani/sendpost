import {houseStyle} from './style-policy.js';

export const memoryLimit=40;
export function median(values){
 const s=[...values].sort((a,b)=>a-b);
 return s.length?(s[(s.length-1)>>1]+s[s.length>>1])/2:null;
}
const tokens=text=>text.normalize('NFKC').replace(/[ـ\p{M}\p{Cf}]/gu,'')
 .replace(/ك/g,'ک').replace(/[يى]/g,'ی').match(/[\p{L}\p{N}]+/gu)??[];
// Compare adjacent word pairs locally. Punctuation, decoration and emoji cannot
// mask duplicates. Short posts need exact matches to avoid common-phrase hits.
function grams(words){
 const set=new Set();
 for(let i=1;i<words.length;i++)set.add(words[i-1]+' '+words[i]);
 return set;
}
export function nearCopy(text,previous){
 const words=tokens(text), pairs=grams(words),canonical=words.join(' ');
 return previous.some(({body})=>{
  const other=tokens(body);
  if(other.join(' ')===canonical)return true;
  if(words.length<8||other.length<8||Math.min(words.length,other.length)<0.75*Math.max(words.length,other.length))return false;
  const check=grams(other);let overlap=0;
  for(const item of check)if(pairs.has(item))overlap++;
  return 2*overlap>=0.78*(pairs.size+check.size);
 });
}

export async function readMemory(e,time){
 const q=e.DB.prepare(`SELECT p.body,p.category,p.state,m.views
  FROM posts p LEFT JOIN post_metrics m ON m.post_id=p.id AND m.horizon='24h'
  WHERE p.created>=? AND (p.model_id IS NOT NULL OR p.category='edited')
   AND p.category NOT IN ('audio','morning','rewrite','reuse','announcement')
   AND p.state IN ('draft','sent','rejected','uncertain','sending')
  ORDER BY p.id DESC LIMIT ?`);
 return (await q.bind(time-30*86400000,memoryLimit).all()).results;
}
// Use median structure only. No rejected draft, original prose or author identity
// goes into a prompt or downloadable configuration.
export function learnStyle(memory){
 const delivered=memory.filter(r=>r.state==='sent'&&r.body.length>=30&&r.body.length<=400);
 const edited=delivered.filter(r=>r.category==='edited');
 const measured=delivered.filter(r=>Number.isSafeInteger(r.views)&&r.views>=0);
 let sample,source;
 if(edited.length>=6){sample=edited;source='edits';}
 else if(measured.length>=12){
  const threshold=median(measured.map(r=>r.views));
  sample=measured.filter(r=>r.views>threshold);source='24h';
 }
 if(!sample||sample.length<6)return null;
 return {source,count:sample.length,lines:Math.max(2,Math.min(5,Math.round(median(sample.map(r=>r.body.split('\n').filter(s=>s.trim()).length))))),
  chars:Math.round(median(sample.map(r=>r.body.length)))};
}
export function styleHint(memory){
 const p=learnStyle(memory)??houseStyle;
 if(!p)return '';
 return ' Local house style (approximate, not a template): '+p.lines+' lines, about '+p.chars+' characters. Vary the opening and rhythm.';
}
// The only source change the assistant can generate is this numeric constant.
// Only a reviewed repository change can install it as a fallback.
export function stylePatch(memory){
 const p=learnStyle(memory);
 if(!p)return null;
 const declaration=v=>'export const houseStyle = '+(v===null?'null':JSON.stringify({lines:v.lines,chars:v.chars}))+';';
 const before=declaration(houseStyle),after=declaration(p);
 if(before===after)return null;
 return ['diff --git a/src/style-policy.js b/src/style-policy.js','--- a/src/style-policy.js','+++ b/src/style-policy.js',
  '@@ -1,2 +1,2 @@',' // Optional house style, generated only from aggregate channel measurements.',
  '-'+before,'+'+after,''].join('\n');
}
