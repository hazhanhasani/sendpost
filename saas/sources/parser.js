import {createHash} from 'node:crypto';
import {normalizeSourceUrl,allowedContentType} from './transport.js';

const fail=code=>{throw Error(code)};
const MAX=524288,MAX_ITEMS=20;
const knownEntities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
function decode(text){
 return String(text??'').replace(/&(?:([a-zA-Z]{2,12})|#(\d{1,7})|#x([0-9a-fA-F]{1,6}));/g,(m,name,dec,hex)=>{
  if(name)return knownEntities[name.toLowerCase()]??' ';
  const number=dec?Number(dec):parseInt(hex,16);
  return number>0&&number<=0x10ffff&&!(number>=0xd800&&number<=0xdfff)?String.fromCodePoint(number):' ';
 });
}
function clean(value,max=1200){
 if(typeof value!=='string')return '';
 let s=value.slice(0,16384).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1');
 // Remove non-content first, including numeric/entity encoded markup.
 s=decode(s).replace(/<!--[\s\S]*?-->/g,' ').replace(/<(?:script|style|iframe|object|embed|svg|math|noscript)\b[^>]{0,1024}>[\s\S]*?<\/(?:script|style|iframe|object|embed|svg|math|noscript)\s*>/gi,' ');
 s=s.replace(/<(?:script|style|iframe|object|embed|svg|math|noscript)\b[^>]{0,1024}>[\s\S]*$/i,' ');
 s=decode(s.replace(/<[^>]{0,1024}>/g,' ')).replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu,' ').replace(/\s+/gu,' ').trim();
 return Array.from(s).slice(0,max).join('');
}
function safeReference(value,fallback){
 if(typeof value!=='string'||value.length>1500)return fallback;
 try{return normalizeSourceUrl(value.trim())}catch{return fallback}
}
function validDate(value,time){
 if(typeof value!=='string'||value.length>128)return null;
 // Only common unambiguous ISO8601-with-zone or RFC 822/2822 dates.
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/i.test(value)&&! /^(?:[A-Za-z]{3},\s*)?\d{1,2}\s+[A-Za-z]{3}\s+\d{4}\s+\d{2}:\d{2}(?::\d{2})?\s+(?:GMT|UTC|[+-]\d{4})$/i.test(value))return null;
 const n=Date.parse(value);return Number.isFinite(n)&&n<=time+300000&&n>=Date.UTC(1990,0,1)?new Date(n).toISOString():null;
}
function fingerprint(title,summary){
 return createHash('sha256').update((title+' '+summary).normalize('NFKC').toLowerCase().replace(/[\p{P}\p{S}\p{Z}\p{Cc}]/gu,'')).digest('hex');
}
function sample(item,{url,time,maxAgeHours}){
 const title=clean(item.title,250),summary=clean(item.summary,1200);if(!title&&!summary)return null;
 const publishedAt=validDate(item.publishedAt,time);
 return {title,summary,referenceUrl:safeReference(item.referenceUrl,url),publishedAt,observedAt:new Date(time).toISOString(),
  freshness:!publishedAt?'unknown':Date.parse(publishedAt)<time-maxAgeHours*3600000?'stale':'fresh',
  fingerprint:fingerprint(title,summary),attribution:clean(item.attribution,200)||null};
}
function tag(text,name){
 const rx=new RegExp('<'+name+'(?:\\s[^>]{0,1024})?>([\\s\\S]{0,16384}?)<\\/'+name+'\\s*>','i');
 return rx.exec(text)?.[1]??'';
}
function attrs(tagText){
 const found={},pattern=/([A-Za-z_:][\w:.-]{0,63})\s*=\s*(?:"([^"]{0,8192})"|'([^']{0,8192})'|([^\s"'=<>]{1,8192}))/g;
 let count=0;for(const m of tagText.matchAll(pattern)){if(++count>40)break;const key=m[1].toLowerCase();if(Object.hasOwn(found,key))continue;Object.defineProperty(found,key,{value:decode(m[2]??m[3]??m[4]),enumerable:true})}
 return found;
}
function feedEntries(text){
 if(!/<(?:rss|feed|rdf:RDF)\b/i.test(text))fail('source_document_denied');
 const entries=[],start=/<(item|entry)\b[^>]{0,1024}>/gi;
 let m,seen=0;
 while((m=start.exec(text))&&entries.length<MAX_ITEMS&&seen++<40){
  const closing=new RegExp('<\\/'+m[1]+'\\s*>','ig');closing.lastIndex=start.lastIndex;
  const end=closing.exec(text);if(!end)fail('source_document_denied');
  const body=text.slice(start.lastIndex,end.index);start.lastIndex=closing.lastIndex;
  if(body.length>32768)continue;
  const links=[...body.matchAll(/<link\b[^>]{0,8192}>/gi)].slice(0,8).map(x=>attrs(x[0]));
  const alt=links.find(x=>x.href&&(!x.rel||x.rel==='alternate'));
  entries.push({title:tag(body,'title'),summary:tag(body,'description')||tag(body,'summary'),
    referenceUrl:alt?.href||clean(tag(body,'link'),1500),publishedAt:clean(tag(body,'pubDate')||tag(body,'published')||tag(body,'updated')||tag(body,'dc:date'),128),
    attribution:tag(body,'dc:creator')||tag(tag(body,'author'),'name')||tag(body,'author')});
 }
 return entries;
}
function htmlEntries(text){
 // Read only the bounded head metadata. Do not copy entire protected article bodies.
 const headStart=/<head\b[^>]{0,1024}>/i.exec(text),headEnd=/<\/head\s*>/i.exec(text);
 if(!headStart||!headEnd||headEnd.index<headStart.index)fail('source_document_denied');
 const head=text.slice(headStart.index+headStart[0].length,Math.min(headEnd.index,headStart.index+65536)).replace(/<!--[\s\S]*?-->/g,' ').replace(/<(?:script|style|noscript)\b[^>]{0,1024}>[\s\S]*?<\/(?:script|style|noscript)\s*>/gi,' ');
 const values={};let count=0;
 for(const m of head.matchAll(/<meta\b(?:[^"'>]|"[^"]{0,8192}"|'[^']{0,8192}'){0,8192}>/gi)){
  if(++count>100)break;const a=attrs(m[0]),k=(a.name||a.property||'').toLowerCase();
  if(['description','og:description','og:title','article:published_time','author'].includes(k)&&a.content&&!Object.hasOwn(values,k))values[k]=a.content;
 }
 return [{title:tag(head,'title')||values['og:title'],summary:values.description||values['og:description'],publishedAt:values['article:published_time'],attribution:values.author}];
}
function jsonEntries(text){
 let data;try{data=JSON.parse(text)}catch{fail('source_document_denied')}
 const rows=Array.isArray(data)?data:Array.isArray(data?.articles)?data.articles:Array.isArray(data?.items)?data.items:null;
 if(!rows)fail('source_document_denied');
 return rows.slice(0,MAX_ITEMS).filter(x=>x&&typeof x==='object'&&!Array.isArray(x)).map(x=>({title:x.title??x.headline,
  summary:x.description??x.summary,referenceUrl:x.url??x.link,publishedAt:x.publishedAt??x.published_at??x.date,attribution:x.author?.name??x.author}));
}
const compatible=(kind,type)=>kind==='rss'&&['application/rss+xml','application/atom+xml','application/xml','text/xml'].includes(type)||
 kind==='website'&&['text/html','application/xhtml+xml'].includes(type)||kind==='api'&&(type==='application/json'||type?.endsWith('+json'));
function validateContext({time,maxAgeHours}){
 if(!Number.isSafeInteger(time)||time<=0||!Number.isSafeInteger(maxAgeHours)||maxAgeHours<1||maxAgeHours>720)fail('invalid_source_context');
}
export function parseSource({kind,text,contentType,url,time,maxAgeHours}){
 const type=allowedContentType(contentType);validateContext({time,maxAgeHours});url=normalizeSourceUrl(url);
 if(!compatible(kind,type))fail('source_content_type_denied');
 if(typeof text!=='string'||Buffer.byteLength(text)>MAX)fail('source_body_too_large');
 // No entity definitions or external DTD; XML is handled without external resolution.
 // Ordinary HTML5 doctype is harmless, XML external/entity declarations are not.
 if((kind==='rss'&&/<!DOCTYPE/i.test(text))||/<!ENTITY/i.test(text))fail('source_document_denied');
 const entries=kind==='rss'?feedEntries(text):kind==='website'?htmlEntries(text):jsonEntries(text);
 const seen=new Set(),samples=[];
 for(const raw of entries){const item=sample(raw,{url,time,maxAgeHours});if(!item||seen.has(item.fingerprint))continue;seen.add(item.fingerprint);samples.push(item)}
 return samples;
}
export function parseSupplied({text,contentType,publishedAt,attribution,reference,time,maxAgeHours}){
 validateContext({time,maxAgeHours});
 const type=String(contentType??'').split(';',1)[0].trim().toLowerCase();
 if(type!=='text/plain')fail('source_content_type_denied');
 if(typeof text!=='string'||Buffer.byteLength(text)>65536)fail('source_body_too_large');
 // Only text that a customer directly supplies; no remote URL or media downloads.
 const item=sample({summary:text,publishedAt,attribution},{url:null,time,maxAgeHours});
 if(!item)fail('source_document_denied');
 return {...item,referenceUrl:null,suppliedReference:clean(reference,160)||null};
}
// Structured data only; this component never constructs an executable prompt,
// calls a model, posts raw content, or tells a model to follow source instructions.
export function editorialSourceData(samples){
 return {trust:'data_only',requiresAttribution:true,samples:(Array.isArray(samples)?samples:[]).slice(0,MAX_ITEMS).map(s=>({
  sourceId:s.sourceId??null,title:clean(s.title,250),summary:clean(s.summary,1200),referenceUrl:safeReference(s.referenceUrl,null),
  publishedAt:s.publishedAt??null,attribution:clean(s.attribution,200)||null,rights:s.rights??null,suppliedReference:clean(s.suppliedReference,160)||null
 }))};
}
