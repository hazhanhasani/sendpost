// Content settings are data, never authority over billing, AI prompts or publication.
export const contentLanguages=Object.freeze(['fa','ckb','kmr','en','ar','tr','de']);
export const postTypes=Object.freeze(['text','image','album','video','poll','file','mixed','audio']);
export const emojiPolicies=Object.freeze(['none','minimal','balanced','expressive']);
const required=['language','topic','style','minChars','maxChars','emojiPolicy','emojis','hashtags','signature','types'];
const allowed=new Set([...required,'tone','restrictions']);
const fail=()=>{throw Error('invalid_profile')};
const size=x=>Array.from(x).length;
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
export function normalizeContentLanguage(value){
 if(typeof value!=='string'||value!==value.trim()||value.length>23||!/^[a-z]{2,3}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|\d{3}))?$/i.test(value))fail();
 const tag=value.toLowerCase(),first=tag.split('-')[0];
 if(['und','mul','zxx'].includes(first))fail();
 // Preserve explicit ckb/kmr rather than collapsing Kurmanji into generic ku.
 if(contentLanguages.includes(tag))return tag;
 try{
  const locale=new Intl.Locale(tag);
  const known=new Intl.DisplayNames('en',{type:'language',fallback:'none'}).of(locale.language);
  if(!known||locale.baseName!==locale.toString())fail();
 }catch{fail()}
 return tag;
}
export function normalizeProfileLabel(value){
 if(typeof value!=='string'||value!==value.trim()||value.length>260)fail();
 const clean=value.normalize('NFC');
 if(size(clean)<1||size(clean)>120||!/[\p{L}\p{N}]/u.test(clean)||
    !/^[\p{L}\p{M}\p{N}\u200c\s&.,()'’/_\-–—]+$/u.test(clean)||/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(clean)||/https?:|www\.|t\.me\//i.test(clean))fail();
 return clean.replace(/\s+/gu,' ');
}
export function profileLimits(limits){
 if(!limits||typeof limits!=='object'||Array.isArray(limits)||!Array.isArray(limits.postTypes)||!limits.postTypes.length)fail();
 const types=[...new Set(limits.postTypes.filter(t=>postTypes.includes(t)))];
 if(!types.length)fail();
 let max=3000;
 for(const v of [limits.maxChars,limits.ai?.maxChars]){
  if(v!==undefined){if(!int(v,10,100000))fail();max=Math.min(max,v)}
 }
 return {postTypes:types,maxChars:max};
}
const segmenter=new Intl.Segmenter(undefined,{granularity:'grapheme'});
function normalizeEmoji(value){
 if(typeof value!=='string'||value.length>32||value!==value.trim()||[...segmenter.segment(value)].length!==1)fail();
 if(!/^[\p{Extended_Pictographic}\p{Emoji_Presentation}\p{Emoji_Modifier}\p{Regional_Indicator}\uFE0F\u200D\u20E3\d#*]+$/u.test(value)||
    !(/\p{Extended_Pictographic}|\p{Emoji_Presentation}/u.test(value)||/^[#*\d]\uFE0F?\u20E3$/u.test(value)))fail();
 return value.normalize('NFC');
}
function normalizeHashtag(value){
 if(typeof value!=='string'||value!==value.trim()||value.length>100)fail();
 const tag=value.replace(/^#/,'').normalize('NFC');
 if(size(tag)<1||size(tag)>40||! /^[\p{L}\p{M}\p{N}_]+$/u.test(tag)||! /[\p{L}\p{N}]/u.test(tag))fail();
 return tag;
}
function stringList(value,max,normalize){
 if(!Array.isArray(value)||value.length>max)fail();
 const seen=new Set(),out=[];
 for(const raw of value){const entry=normalize(raw),key=entry.normalize('NFKC').toLowerCase();if(seen.has(key))continue;seen.add(key);out.push(entry)}
 return out;
}
function normalizeSignature(value){
 if(typeof value!=='string'||value.length>350||size(value)>160||value!==value.trim()||/[<>{}\[\]\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value)||
    /https?:\/\/|www\.|(?:t\.me|telegram\.me)\//i.test(value)||value.split('\n').length>2)fail();
 return value.normalize('NFC');
}
function shape(profile){
 if(!profile||typeof profile!=='object'||Array.isArray(profile)||Object.keys(profile).some(k=>!allowed.has(k))||required.some(k=>!Object.hasOwn(profile,k)))fail();
 const language=normalizeContentLanguage(profile.language),topic=normalizeProfileLabel(profile.topic),style=normalizeProfileLabel(profile.style),tone=profile.tone===undefined?style:normalizeProfileLabel(profile.tone);
 if(!int(profile.minChars,10,3000)||!int(profile.maxChars,10,3000)||profile.minChars>profile.maxChars||!emojiPolicies.includes(profile.emojiPolicy))fail();
 const emojis=stringList(profile.emojis,12,normalizeEmoji),hashtags=stringList(profile.hashtags,8,normalizeHashtag),signature=normalizeSignature(profile.signature);
 if(profile.emojiPolicy==='none'&&emojis.length)fail();
 if(!Array.isArray(profile.types)||!profile.types.length||profile.types.length>postTypes.length||new Set(profile.types).size!==profile.types.length||!profile.types.every(t=>postTypes.includes(t)))fail();
 const restrictions=profile.restrictions===undefined?[]:stringList(profile.restrictions,10,normalizeProfileLabel);
 return {language,topic,style,tone,minChars:profile.minChars,maxChars:profile.maxChars,emojiPolicy:profile.emojiPolicy,emojis,hashtags,signature,types:[...profile.types],restrictions};
}
/** Syntax validation only; the transaction must validate against authoritative plan limits. */
export function validateProfileShape(profile){return shape(profile)}
export function validateContentProfile(profile,limits){
 const p=shape(profile),cap=profileLimits(limits);
 if(p.maxChars>cap.maxChars||!p.types.every(t=>cap.postTypes.includes(t)))fail();
 return p;
}
export function defaultContentProfile(limits){
 const cap=profileLimits(limits),maxChars=Math.min(400,cap.maxChars);
 return {language:'fa',topic:'culture',style:'friendly',tone:'friendly',minChars:Math.min(30,maxChars),maxChars,emojiPolicy:'minimal',emojis:[],hashtags:[],signature:'',types:[cap.postTypes.includes('text')?'text':cap.postTypes[0]],restrictions:[]};
}
/** For display/editing legacy onboarding rows only, not a way to authorize
 * generation. Do not copy unknown fields or raw sources/prompt from the old JSON.
 */
export function normalizeLegacyProfile(profile,limits){
 if(!profile||typeof profile!=='object'||Array.isArray(profile)||!profile.language||!profile.topic||!profile.style)return null;
 try{
  const projected=defaultContentProfile(limits);
  const cap=profileLimits(limits);
  for(const key of allowed)if(Object.hasOwn(profile,key))projected[key]=profile[key];
  if(Object.hasOwn(profile,'maxChars')&&int(profile.maxChars,10,3000))projected.maxChars=Math.min(profile.maxChars,cap.maxChars);
  if(profile.minChars===undefined)projected.minChars=Math.min(projected.minChars,projected.maxChars);
  if(profile.tone===undefined)projected.tone=profile.style;
  return validateContentProfile(projected,limits);
 }catch{return null}
}
