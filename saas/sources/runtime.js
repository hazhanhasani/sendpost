// Server-only source collection admission. Enablement never makes an outbound request.
const validRevision=x=>Number.isSafeInteger(x)&&x>0&&x<2147483647;
const exact=(x,keys)=>!!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const one=async(c,sql,p=[])=>((await c.query(sql,p)).rows[0]??null);
const denied={status:409,body:{error:'source_runtime_unavailable'}};
const invalid={status:400,body:{error:'invalid_request'}};
export async function readSourceRuntime(c){
 const row=await one(c,`SELECT g.revision,g.certified_until AS "certifiedUntil",g.last_success_at AS "lastSuccessfulAt",
  COALESCE(f.enabled AND NOT m.enabled AND a.active AND a.role='super_admin' AND g.certified_until>now(),false) AS enabled
  FROM saas_source_runtime g LEFT JOIN saas_feature_flags f ON f.name='source_refresh'
  LEFT JOIN saas_feature_flags m ON m.name='customer_maintenance' LEFT JOIN saas_admins a ON a.id=g.certified_by WHERE g.singleton`);
 return row??null;
}
// Actual retrieval is fenced by this same epoch, the live active owner, the flag and maintenance.
export const sourceRuntimeJoin=` FROM saas_source_runtime g JOIN saas_feature_flags f ON f.name='source_refresh' AND f.enabled
 JOIN saas_feature_flags maintenance ON maintenance.name='customer_maintenance' AND NOT maintenance.enabled
 JOIN saas_admins a ON a.id=g.certified_by AND a.active AND a.role='super_admin' WHERE g.singleton AND g.certified_until>$1::timestamptz AND g.certified_until>now()`;
export async function sourceRuntimeRevision(c,time,expected){
 if(expected!==undefined&&!validRevision(expected))return null;
 const clauses=expected===undefined?'':' AND g.revision=$2';
 // Gate row is locked exclusively for claim/commit, preventing lock upgrade races when recording success or budget. Never held over HTTP.
 const row=await one(c,'SELECT g.revision'+sourceRuntimeJoin+clauses+(expected===undefined?' FOR SHARE OF g,f,maintenance,a':' FOR UPDATE OF g FOR SHARE OF f,maintenance,a'),expected===undefined?[new Date(time)]:[new Date(time),expected]);
 return validRevision(row?.revision)?row.revision:null;
}
export async function changeSourceRuntime(c,principal,input){
 if(!exact(input,['action','expectedRevision','confirm','confirmLicensed'])||
    !['source_refresh_on','source_refresh_off'].includes(input.action)||!validRevision(input.expectedRevision)||
    input.confirm!==true||typeof input.confirmLicensed!=='boolean'||input.action==='source_refresh_on'&&!input.confirmLicensed)return invalid;
 const enable=input.action==='source_refresh_on';
 const gate=await one(c,'SELECT revision FROM saas_source_runtime WHERE singleton FOR UPDATE');
 if(!gate)return denied;
 if(gate.revision!==input.expectedRevision||gate.revision>=2147483646)return {status:409,body:{error:'revision_conflict'}};
 const flags=(await c.query("SELECT name,enabled FROM saas_feature_flags WHERE name IN ('source_refresh','customer_maintenance') ORDER BY name FOR UPDATE")).rows;
 if(flags.length!==2||enable&&flags.find(f=>f.name==='customer_maintenance')?.enabled!==false)return denied;
 await c.query(`UPDATE saas_source_runtime SET revision=revision+1,certified_by=$1,certified_at=CASE WHEN $1::uuid IS NULL THEN NULL ELSE now() END,
  certified_until=CASE WHEN $1::uuid IS NULL THEN NULL ELSE now()+interval '30 days' END WHERE singleton`,[enable?principal.id:null]);
 await c.query("UPDATE saas_feature_flags SET enabled=$1 WHERE name='source_refresh'",[enable]);
 await c.query('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES(NULL,$1,$2,$3)',[principal.id,enable?'admin.source_refresh_on':'admin.source_refresh_off','certified_public_sources']);
 return {status:200,body:{ok:true,sourceRuntime:await readSourceRuntime(c)}};
}

// Global network budget across worker processes. Every claimed fetch is charged,
// even if DNS/TLS fails; the minute bucket is never reset on owner state changes.
export async function admitSourceFetch(c,revision){
 const r=await c.query(`UPDATE saas_source_runtime
 SET fetch_window_at=date_trunc('minute',now()),fetch_window_count=CASE WHEN fetch_window_at<date_trunc('minute',now()) THEN 1 ELSE fetch_window_count+1 END
 WHERE singleton AND revision=$1 AND (fetch_window_at<date_trunc('minute',now()) OR fetch_window_count<4) RETURNING revision`,[revision]);
 return r.rows.length===1;
}
