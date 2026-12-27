import {createHash} from 'node:crypto';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export const validPhase=x=>x==='writer'||x==='editor';
const validId=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
// The fingerprint identifies the exact pricing/role/priority/timeout configuration
// selected from the current model registry. Equivalent role ordering is canonical.
export function modelFingerprint(m){
 const provider=m?.providerId??m?.provider_id,input=Number(m?.inputMicrousdPerMillionTokens??m?.iprice??m?.input_microusd_per_million_tokens),
 output=Number(m?.outputMicrousdPerMillionTokens??m?.oprice??m?.output_microusd_per_million_tokens),timeout=m?.timeoutMs??m?.timeout_ms;
 if(!validId(m?.id)||!validId(provider)||m.enabled!==true||!Array.isArray(m.roles)||!m.roles.length||new Set(m.roles).size!==m.roles.length||!m.roles.every(validPhase)||
 !int(m.priority,0,100000)||!int(input,0,1e12)||!int(output,0,1e12)||!int(timeout,100,120000))return null;
 return hash(['sendpost-ai-model-config-v1',m.id,provider,[...m.roles].sort(),m.priority,input,output,timeout]);
}
export function boundAttemptId(tenant,channel,job,phase,model,modelConfig){
 if(!validPhase(phase)||typeof modelConfig!=='string'||!/^[0-9a-f]{64}$/.test(modelConfig))return null;
 return hash(['sendpost-ai-attempt-v2',tenant,channel,job,phase,model,modelConfig]);
}
