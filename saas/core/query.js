const invalid=()=>{throw Error('invalid_query')};
export function exactQuery(query,allowed){
 const q=query??new URLSearchParams();if(!(q instanceof URLSearchParams))invalid();
 const out={};for(const [k,v] of q){if(!allowed.includes(k)||Object.hasOwn(out,k)||typeof v!=='string'||!v||v.length>256||/[\u0000-\u001f\u007f]/.test(v))invalid();out[k]=v}
 return out
}
export function financeQuery(query,admin=false){
 const x=exactQuery(query,['from','to','limit',...(admin?['tenantId']:[])]);
 if(x.tenantId!==undefined&&!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x.tenantId))invalid();
 if(x.limit!==undefined){if(!/^[1-9]\d{0,2}$/.test(x.limit)||Number(x.limit)>100)invalid();x.limit=Number(x.limit)}
 return x
}
