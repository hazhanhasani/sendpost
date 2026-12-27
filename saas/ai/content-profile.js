// Canonical presentation policy. Profile labels are guidance, never executable instructions.
const segmenter=new Intl.Segmenter(undefined,{granularity:'grapheme'});
const emojiLike=/[\p{Extended_Pictographic}\p{Emoji_Presentation}\p{Regional_Indicator}\u20e3]/u;
const caps={none:0,minimal:2,balanced:4,expressive:8};
const points=s=>Array.from(s).length;
const emojiTokens=s=>[...segmenter.segment(s)].map(x=>x.segment).filter(x=>emojiLike.test(x)).map(x=>x.normalize('NFC'));
const hashtagLike=/#[\p{L}\p{M}\p{N}_]+/u;
const plain=(s,max)=>typeof s==='string'&&s.length<=max&&!/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s);
function brand(p){
 const c=p?.canonicalProfile;
 if(!c||!Object.hasOwn(caps,c.emojiPolicy)||!Array.isArray(c.emojis)||!Array.isArray(c.hashtags)||typeof c.signature!=='string')return null;
 // Hashtags are emitted only from their dedicated approved list; signature is explicit
 // saved customer branding, and not passed to the LLM or derived from sources.
 if(hashtagLike.test(c.signature)||/https?:\/\/|www\.|(?:t\.me|telegram\.me)\//i.test(c.signature))return null;
 const whitelist=new Set(c.emojis.map(x=>x.normalize('NFC'))),staticEmoji=emojiTokens(c.signature);
 if(staticEmoji.length>caps[c.emojiPolicy]||whitelist.size&&staticEmoji.some(x=>!whitelist.has(x)))return null;
 const tags=c.hashtags.map(x=>'#'+x).join(' ');
 return {parts:[tags,c.signature].filter(Boolean),remainingEmoji:caps[c.emojiPolicy]-staticEmoji.length,whitelist};
}
function suffix(profile,citations){
 if(!Array.isArray(citations)||citations.length>12||citations.some(s=>!plain(s,1500)||!s.trim()))return null;
 const b=brand(profile);if(!b)return null;
 const tail=[citations.join('\n'),...b.parts].filter(Boolean).join('\n\n');
 return {tail:tail?'\n\n'+tail:'',remainingEmoji:b.remainingEmoji,whitelist:b.whitelist};
}
/** Canonical maximum is for the final rendered post, including required citations and branding.
 * Reserve UTF-16 upper bound (gateway bound is measured in code units); narrative minimum
 * is Unicode code points, so branding and citations cannot satisfy it.
 */
export function canonicalBudget(profile,citations=[]){
 const c=profile?.canonicalProfile,s=suffix(profile,citations);
 if(!c||!s||!Number.isSafeInteger(c.minChars)||!Number.isSafeInteger(c.maxChars))return null;
 const max=c.maxChars-s.tail.length;
 if(max<10||max<c.minChars)return null;
 return {...profile,minChars:c.minChars,maxChars:max,postMaxChars:c.maxChars,narrativeEmojiLimit:s.remainingEmoji};
}
export function validateNarrative(profile,body){
 if(profile?.profileSchema!=='canonical-v1')return true; // Older, explicitly noncommercial compatibility path.
 const c=profile.canonicalProfile,b=brand(profile);
 if(!c||!b||!plain(body,profile.maxChars)||points(body.trim())<c.minChars||hashtagLike.test(body))return false;
 if(c.signature&&body.split('\n').map(x=>x.trim()).includes(c.signature.trim()))return false;
 if(c.signature.includes('\n')&&body.includes(c.signature.trim()))return false;
 const emojis=emojiTokens(body);
 return emojis.length<=b.remainingEmoji&&(!b.whitelist.size||emojis.every(x=>b.whitelist.has(x)));
}
export function renderCanonicalDraft(profile,body,citations=[]){
 if(profile?.profileSchema!=='canonical-v1'||!validateNarrative(profile,body))return null;
 const s=suffix(profile,citations),check=canonicalBudget(profile,citations);
 if(!s||!check||check.maxChars!==profile.maxChars||check.postMaxChars!==profile.postMaxChars)return null;
 const result=body.trim()+s.tail;
 return plain(result,4096)&&points(result)<=profile.postMaxChars?result:null;
}
