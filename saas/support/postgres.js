import {supportPageSize} from './pagination.js';
import {randomUUID} from 'node:crypto';
import {tenantTransaction} from '../core/store.js';
const denied=()=>({ok:false,code:'permission_denied'});
const none=()=>({ok:false,code:'ticket_unavailable'});
const one=async(c,sql,p=[])=>(await c.query(sql,p)).rows[0]??null;
const customer=async(c,x)=>!!await one(c,"SELECT m.user_id FROM saas_members m JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=m.tenant_id WHERE m.tenant_id=$1 AND m.user_id=$2 AND m.role IN ('customer','channel_manager') AND NOT u.disabled AND NOT t.disabled FOR SHARE OF m,u,t",[x.tenantId,x.actorId]);
const admin=async(c,x)=>!!await one(c,"SELECT id FROM saas_admins WHERE id=$1::uuid AND active AND role=$2 AND role IN ('super_admin','administrator','support_agent') FOR SHARE",[x.principalId,x.role]);
const list=async(c,t)=>({ok:true,items:(await c.query("SELECT id,subject,state,created_at,updated_at,closed_at FROM saas_support_tickets WHERE tenant_id=$1 ORDER BY updated_at DESC,id LIMIT 100",[t])).rows});
const get=async(c,x,locked=false)=>one(c,"SELECT id,state FROM saas_support_tickets WHERE tenant_id=$1 AND id=$2"+(locked?" FOR UPDATE":""),[x.tenantId,x.ticketId]);
const messages=async(c,x)=>await get(c,x)?{ok:true,items:(await c.query("SELECT id,author_kind,body,created_at FROM saas_support_messages WHERE tenant_id=$1 AND ticket_id=$2 ORDER BY created_at,id LIMIT 100",[x.tenantId,x.ticketId])).rows}:none();
// Lock the selected ticket for a consistent thread/status snapshot. In the
// bot this read runs inside the existing authenticated update transaction.
const thread=async(c,x)=>{
 const ticket=await one(c,"SELECT id,subject,state,created_at,updated_at,closed_at FROM saas_support_tickets WHERE tenant_id=$1 AND id=$2 FOR SHARE",[x.tenantId,x.ticketId]);
 if(!ticket)return none();
 const items=(await c.query("SELECT id,author_kind,body,created_at FROM saas_support_messages WHERE tenant_id=$1 AND ticket_id=$2 ORDER BY created_at,id LIMIT 100",[x.tenantId,x.ticketId])).rows;
 return {ok:true,ticket,items};
};
const lock=async(c,t)=>c.query("SELECT pg_advisory_xact_lock(hashtext('sendpost.support:' || $1))",[t]);
const writeMessage=async(c,x,kind,actorId)=>{const count=await one(c,'SELECT count(*)::int AS n FROM saas_support_messages WHERE tenant_id=$1 AND ticket_id=$2',[x.tenantId,x.ticketId]);if(count.n>=100)return null;const messageId=randomUUID();await c.query('INSERT INTO saas_support_messages(tenant_id,ticket_id,id,author_kind,author_id,body,created_at) VALUES($1,$2,$3,$4,$5,$6,now())',[x.tenantId,x.ticketId,messageId,kind,actorId,x.text]);await c.query('UPDATE saas_support_tickets SET updated_at=now() WHERE tenant_id=$1 AND id=$2',[x.tenantId,x.ticketId]);await c.query('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES($1,$2,$3,$4)',[x.tenantId,actorId,'support.'+kind+'.reply',x.ticketId]);return messageId};
export function createSupportRepository(pool){return {
 customer:async x=>tenantTransaction(pool,x.tenantId,async c=>{
  if(!await customer(c,x))return denied();
  if(x.action==='list')return list(c,x.tenantId);
  if(x.action==='page')return {ok:true,items:(await c.query("SELECT id,subject,state,created_at,updated_at,closed_at FROM saas_support_tickets WHERE tenant_id=$1 ORDER BY updated_at DESC,id LIMIT $3 OFFSET $2",[x.tenantId,x.offset,supportPageSize+1])).rows};
  if(x.action==='messages')return messages(c,x);
  if(x.action==='thread')return thread(c,x);
  if(x.action==='notifications')return {ok:true,items:(await c.query('SELECT id,kind,target_id,created_at,read_at FROM saas_customer_notifications WHERE tenant_id=$1 AND recipient_id=$2 ORDER BY created_at DESC LIMIT 100',[x.tenantId,x.actorId])).rows};
  if(x.action==='ack'){const r=await c.query('UPDATE saas_customer_notifications SET read_at=COALESCE(read_at,now()) WHERE tenant_id=$1 AND recipient_id=$2 AND id::text=$3 RETURNING id',[x.tenantId,x.actorId,x.notificationId]);return r.rowCount?{ok:true}:none()}
  await lock(c,x.tenantId);
  if(x.action==='open'){
   const n=await one(c,"SELECT count(*) FILTER(WHERE state='open')::int AS open,count(*)::int AS total FROM saas_support_tickets WHERE tenant_id=$1",[x.tenantId]);if(n.open>=10||n.total>=200)return none();
   const ticketId=randomUUID();await c.query('INSERT INTO saas_support_tickets(tenant_id,id,subject,state) VALUES($1,$2,$3,\'open\')',[x.tenantId,ticketId,x.subject]);const messageId=await writeMessage(c,{...x,ticketId},'customer',x.actorId);if(!messageId)throw Error('ticket_invariant');return {ok:true,ticketId,messageId};
  }
  if(x.action==='reply'){const t=await get(c,x,true);if(t?.state!=='open')return none();const messageId=await writeMessage(c,x,'customer',x.actorId);return messageId?{ok:true,messageId}:none()}
  return denied();
 }),
 admin:async x=>tenantTransaction(pool,x.tenantId,async c=>{
  if(!await admin(c,x))return denied();
  if(x.action==='list')return list(c,x.tenantId);
  if(x.action==='messages')return messages(c,x);
  if(x.action!=='reply')return denied();
  await lock(c,x.tenantId);const t=await get(c,x,true);if(t?.state!=='open')return none();const messageId=await writeMessage(c,x,'admin',x.principalId);if(!messageId)return none();
  if(x.close)await c.query("UPDATE saas_support_tickets SET state='closed',closed_at=now(),updated_at=now() WHERE tenant_id=$1 AND id=$2",[x.tenantId,x.ticketId]);
  const members=(await c.query("SELECT m.user_id FROM saas_members m JOIN saas_users u ON u.id=m.user_id WHERE m.tenant_id=$1 AND m.role IN ('customer','channel_manager') AND NOT u.disabled ORDER BY m.user_id LIMIT 100",[x.tenantId])).rows;
  for(const m of members)await c.query('INSERT INTO saas_customer_notifications(tenant_id,recipient_id,id,kind,target_id,created_at) VALUES($1,$2,$3,$4,$5,now())',[x.tenantId,m.user_id,randomUUID(),x.close?'support_closed':'support_reply',x.ticketId]);
  return {ok:true,messageId,state:x.close?'closed':'open'};
 })
}}
