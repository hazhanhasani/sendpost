import {canAdmin} from '../admin/auth.js';
import {transaction} from '../core/store.js';
const bounds={hourly_toman:10000000,server_percent:100,usd_toman:10000000,reserve_percent:100,support_toman:100000000,minimum_ai_cents:100000};
const columns=Object.keys(bounds);
const ceil=(n,d)=>(n+d-1n)/d;
export function validateCosts(input){
 return !!input&&typeof input==='object'&&Object.keys(input).length===columns.length+1&&Number.isSafeInteger(input.revision)&&input.revision>=0&&input.revision<2147483647&&
  columns.every(k=>Number.isSafeInteger(input[k])&&input[k]>=(k==='usd_toman'?1:0)&&input[k]<=bounds[k]);
}
// One package per customer per term. The AI minimum is shared across the cohort.
// Arithmetic stays in integer toman and integer micro-USD. No provider requests.
export function estimatePlan(row,inputs){
 if(!validateCosts(inputs)||!Number.isInteger(row.duration_days)||row.duration_days<1||!Number.isInteger(row.amount_toman)||
  row.amount_toman<1||!/^\d{1,15}$/.test(String(row.micro)))return null;
 const n=BigInt(row.amount_toman),days=BigInt(row.duration_days),fx=BigInt(inputs.usd_toman);
 const server=ceil(days*24n*BigInt(inputs.hourly_toman)*BigInt(inputs.server_percent),100n);
 const ai=ceil(BigInt(row.micro)*fx,1000000n);
 const minimum=ceil(BigInt(inputs.minimum_ai_cents)*fx*ceil(days,30n),100n);
 const reserve=ceil(n*BigInt(inputs.reserve_percent),100n);
 const net=n-reserve-BigInt(inputs.support_toman),unit=net-ai;
 const cover=unit>0n?[1n,ceil(server,unit),ceil(server+minimum,net)].reduce((a,b)=>a>b?a:b):null;
 return {name:row.name,days:row.duration_days,price:row.amount_toman,server:String(server),ai:String(ai),reserve:String(reserve),
  contribution:String(unit),minimumCustomers:cover===null?null:String(cover)};
}
export function createEconomics(pool){
 return async function readOrUpdate(principal,body){
  if(!canAdmin(principal,'system.write')||principal.role!=='super_admin')return {status:403,body:{error:'permission_denied'}};
  if(body!==undefined&&!validateCosts(body))return {status:400,body:{error:'invalid_inputs'}};
  return transaction(pool,async db=>{
   if(!(await db.query("SELECT 1 FROM saas_admins WHERE id=$1 AND role='super_admin' AND active FOR SHARE",[principal.id])).rows.length)
    return {status:403,body:{error:'permission_denied'}};
   const read=async()=>(await db.query('SELECT revision,'+columns.join(',')+' FROM saas_plan_costs WHERE singleton=1')).rows[0]??null;
   if(body!==undefined){
    await db.query("SELECT pg_advisory_xact_lock(hashtext('saas.plan.costs'))");
    const previous=await read();
    if(body.revision!==(previous?.revision??0))return {status:409,body:{error:'revision_conflict'}};
    await db.query(`INSERT INTO saas_plan_costs(singleton,revision,hourly_toman,server_percent,usd_toman,reserve_percent,support_toman,minimum_ai_cents)
     VALUES(1,$1,$2,$3,$4,$5,$6,$7) ON CONFLICT(singleton) DO UPDATE SET revision=$1,hourly_toman=$2,server_percent=$3,
     usd_toman=$4,reserve_percent=$5,support_toman=$6,minimum_ai_cents=$7,updated_at=now()`,[body.revision+1,...columns.map(k=>body[k])]);
    await db.query("INSERT INTO saas_audit(actor_id,action,target_id) VALUES($1,'admin.cost_assumptions',$2)",[principal.id,String(body.revision+1)]);
   }
   const inputs=await read();
   const plans=(await db.query(`SELECT v.name,v.duration_days,b.amount_toman,v.limits->'ai'->'tenant'->>'monthlyMicrousd' AS micro
    FROM billing_plans p JOIN billing_plan_versions v ON p.id=v.plan_id AND p.current_version_id=v.id
    JOIN billing_bluepal_current_prices x ON x.plan_version_id=v.id JOIN billing_bluepal_prices b ON x.price_id=b.id AND b.plan_version_id=v.id
    ORDER BY b.amount_toman LIMIT 100`)).rows;
   return {status:200,body:{ok:true,inputs,plans:inputs?plans.map(r=>estimatePlan(r,inputs)).filter(Boolean):[]}};
  });
 };
}
