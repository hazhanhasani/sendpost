import {normalizeSourceUrl} from './transport.js';
const reject=()=>{throw Error('invalid_action')};
export function normalizeSourceReference(kind,value){
 if(typeof value!=='string'||value!==value.trim()||!value||value.length>500||/[\p{Cc}]/u.test(value))reject();
 if(['website','rss','api'].includes(kind)){try{return normalizeSourceUrl(value)}catch{reject()}}
 if(kind==='telegram'){
  if(/^@[A-Za-z0-9_]{5,32}$/.test(value))return value;
  let u;try{u=new URL(value)}catch{reject()}
  if(u.protocol!=='https:'||u.hostname!=='t.me'||u.username||u.password||u.port||u.search||u.hash||!/^\/[A-Za-z0-9_]{5,32}(?:\/\d+)?\/?$/.test(u.pathname))reject();
  return u.href
 }
 if(['file','custom'].includes(kind)&&/^[\p{L}\p{M}\p{N}\s._,()-]{1,160}$/u.test(value)&&!/(?:token|secret|password|credential|api.?key|authorization)/i.test(value))return value;
 reject()
}
export function normalizeOnboardingReference(value){
 let kind='website';
 if(value.startsWith('@')||/^https:\/\/t\.me\//i.test(value))kind='telegram';
 else if(!/^https:\/\//i.test(value))kind='custom';
 return {kind,reference:normalizeSourceReference(kind,value),reviewRequired:true};
}
