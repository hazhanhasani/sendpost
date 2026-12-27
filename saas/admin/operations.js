import {canAdmin} from './auth.js';
import {transaction} from '../core/store.js';
import {readSourceRuntime,changeSourceRuntime} from '../sources/runtime.js';

const denied={status:403,body:{error:'permission_denied'}};
const invalid={status:400,body:{error:'invalid_request'}};
const allowed=['text','image','album','mixed','video','poll','file'];
const exact=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
const number=x=>Number.isSafeInteger(x)&&x>0&&x<=2147483647;
const valid=x=>exact(x,['id','name','channels','posts','postTypes','revision']) &&
 typeof x.id==='string'&&/^[a-z0-9_-]{1,64}$/.test(x.id)&&typeof x.name==='string'&&x.name.trim()&&x.name.length<=128&&
 !/[\x00-\x1f\x7f]/.test(x.name)&&number(x.revision)&&[x.channels,x.posts].every(n=>n===null||number(n))&&
 Array.isArray(x.postTypes)&&x.postTypes.length>0&&x.postTypes.every(k=>allowed.includes(k))&&new Set(x.postTypes).size===x.postTypes.length;
/** @param {any} pool @param {{publicationAdmission?:any,automaticAdmission?:any,sourceRuntime?:boolean}} [options] */
export function createOperations(pool,{publicationAdmission,automaticAdmission,sourceRuntime=false}={}){
 return {
  async maintenance(){
   // Fail closed on a missing control row.
   return (await pool.query("SELECT enabled FROM saas_feature_flags WHERE name='customer_maintenance'")).rows[0]?.enabled!==false;
  },
  async handle(principal,section,method,input){
   const templates=section==='plan-templates';
   if(!templates&&section!=='operations')return invalid;
   if(templates?!canAdmin(principal,'billing.write'):!canAdmin(principal,'system.write')||principal.role!=='super_admin')return denied;
   return transaction(pool,async c=>{
    if(!(await c.query('SELECT id FROM saas_admins WHERE id=$1 AND role=$2 AND active FOR SHARE',[principal.id,principal.role])).rows.length)return denied;
    if(templates&&method==='GET'){
     const rows=await c.query('SELECT id,name,channels,posts,post_types AS "postTypes",revision FROM billing_plan_templates ORDER BY channels NULLS LAST,id');
     return {status:200,body:{items:rows.rows}};
    }
    if(!templates&&method==='GET'){
     const status=await c.query('SELECT state,requested_at,last_attempt,last_success FROM saas_backup_status WHERE singleton');
     return {status:200,body:{backup:status.rows[0],...(publicationAdmission?{textPublication:await publicationAdmission.status(c)}:{}),...(automaticAdmission?{automaticPublication:await automaticAdmission.status(c)}:{}),...(sourceRuntime?{sourceRuntime:await readSourceRuntime(c)}:{})}};
    }
    if(method!=='POST'||input?.confirm!==true)return invalid;
    if(!templates&&sourceRuntime&&['source_refresh_on','source_refresh_off'].includes(input.action))return changeSourceRuntime(c,principal,input);
    let action,target;
    if(templates){
     if(!exact(input,['template','confirm'])||!valid(input.template))return invalid;
     const v=input.template;
     const r=await c.query(`UPDATE billing_plan_templates SET name=$2,channels=$3,posts=$4,post_types=$5,revision=revision+1
      WHERE id=$1 AND revision=$6 RETURNING revision`,[v.id,v.name.trim(),v.channels,v.posts,v.postTypes,v.revision]);
     if(!r.rows.length)return {status:409,body:{error:'revision_conflict'}};
     action='plan.template';target=v.id;
    }else{
     if(['enable_text_publication','enable_automatic_publication'].includes(input.action)){
      const admission=input.action==='enable_automatic_publication'?automaticAdmission:publicationAdmission;
      if(!admission||!exact(input,['action','expectedRevision','botRevision','botEpoch','confirm']))return invalid;
      if(!await admission.enable(c,input))return {status:409,body:{error:'publication_admission_changed'}};
      action=input.action;target='customer';
     }else{
     if(!exact(input,['action','confirm'])||!['maintenance_on','maintenance_off','stop_publication','stop_automatic_publication','backup'].includes(input.action))return invalid;
     action=input.action;target='customer';
     if(action==='backup'){
      const r=await c.query(`UPDATE saas_backup_status SET requested_at=now() WHERE singleton AND requested_at IS NULL
       AND (last_attempt IS NULL OR last_attempt<now()-interval '1 hour') RETURNING singleton`);
      if(!r.rows.length)return {status:409,body:{error:'backup_cooldown'}};
     }else if(action==='stop_automatic_publication'){
      if(!automaticAdmission)return invalid;await automaticAdmission.stop(c);await c.query("UPDATE saas_feature_flags SET enabled=false WHERE name='customer_auto_publish'");
     }else if(action==='stop_publication'){
      if(publicationAdmission)await publicationAdmission.stop(c);
      if(automaticAdmission)await automaticAdmission.stop(c);
      await c.query("UPDATE saas_feature_flags SET enabled=false WHERE name IN ('customer_publish','customer_auto_publish','schedule_planning','media_publish','media_publication_simulation')");
     }else{
      const changed=await c.query("UPDATE saas_feature_flags SET enabled=$1 WHERE name='customer_maintenance' RETURNING enabled",[action==='maintenance_on']);
      if(changed.rows.length!==1)throw Error('control_unavailable');
     }
     }
    }
    await c.query('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES(NULL,$1,$2,$3)',[principal.id,'admin.'+action,target]);
    return {status:200,body:{ok:true}};
   });
  }
 };
}
