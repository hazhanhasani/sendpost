import {randomUUID} from 'node:crypto';

/** pg Pool or a compatible implementation. All inputs parameterized; no live payment API here. */
export function createBillingRepository(pool) {
  return {async transaction(fn) {
    const db=await pool.connect();
    const q=(sql,params=[])=>db.query(sql,params);
    const one=async(...args)=>(await q(...args)).rows[0]??null;
    try {
      await q('BEGIN');
      const tx={
        getPlan:id=>one(`SELECT p.id,p.active,v.id AS version_id,v.name,v.amount,v.currency,v.duration_days,v.limits
          FROM billing_plans p JOIN billing_plan_versions v ON v.id=p.current_version_id AND v.plan_id=p.id WHERE p.id=$1 AND p.active`,[id]),
        insertOrder:o=>one(`INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,$13) RETURNING *`,[o.id,o.tenant_id,o.payer_id,o.plan_id,o.plan_version_id,o.name,JSON.stringify(o.limits),o.amount,o.currency,o.duration_days,o.state,o.created_at,o.expires_at]),
        lockOrder:id=>one('SELECT * FROM billing_orders WHERE id=$1 FOR UPDATE',[id]),
        claimCheckout:(id,checkout)=>one("UPDATE billing_orders SET state='checkout',checkout_id=$2 WHERE id=$1 AND state='pending' RETURNING *",[id,checkout]),
        getPayment:charge=>one('SELECT * FROM billing_payments WHERE charge_id=$1',[charge]),
        lockTenant:id=>one('SELECT id FROM saas_tenants WHERE id=$1 FOR UPDATE',[id]),
        latestSubscription:id=>one('SELECT * FROM billing_subscriptions WHERE tenant_id=$1 AND revoked_at IS NULL ORDER BY ends_at DESC LIMIT 1',[id]),
        insertPayment:p=>one('INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',[p.charge_id,p.order_id,p.tenant_id,p.payer_id,p.amount,p.currency,p.paid_at]),
        insertSubscription:s=>one('INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8) RETURNING *',[s.id,s.order_id,s.tenant_id,s.plan_id,s.plan_version_id,JSON.stringify(s.limits),s.starts_at,s.ends_at]),
        markPaid:id=>one("UPDATE billing_orders SET state='paid' WHERE id=$1 AND state='checkout' RETURNING *",[id]),
        entitlement:(id,at)=>one('SELECT * FROM billing_subscriptions WHERE tenant_id=$1 AND starts_at<=$2 AND ends_at>$2 AND revoked_at IS NULL ORDER BY starts_at DESC LIMIT 1',[id,at]),
        // Admin-only operations; authorized admin/audited caller must invoke explicitly.
        publishPlanVersion:async ({planId,name,amount,durationDays,limits,active=false,actorId})=>{
          if(typeof planId!=='string'||!planId||typeof name!=='string'||!name.trim()||!Number.isSafeInteger(amount)||amount<1||amount>2147483647||!Number.isSafeInteger(durationDays)||durationDays<1||durationDays>3660||!limits||typeof limits!=='object'||Array.isArray(limits)||typeof active!=='boolean')throw new Error('INVALID_PLAN');
          await q('INSERT INTO billing_plans(id,name) VALUES($1,$2) ON CONFLICT(id) DO NOTHING',[planId,name]);
          await one('SELECT id FROM billing_plans WHERE id=$1 FOR UPDATE',[planId]);
          const ver=randomUUID();
          await q("INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES($1,$2,$3,$4,'XTR',$5,$6::jsonb)",[ver,planId,name,amount,durationDays,JSON.stringify(limits)]);
          if(actorId)await q('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES(NULL,$1,$2,$3)',[actorId,'admin.plan.publish',planId]);
          return one('UPDATE billing_plans SET name=$2,current_version_id=$3,active=$4 WHERE id=$1 RETURNING *',[planId,name,ver,active]);
        },
        listPlans:async()=> (await q(`SELECT p.id,p.active,v.id AS version_id,v.name,v.amount,v.currency,v.duration_days,v.limits FROM billing_plans p JOIN billing_plan_versions v ON v.plan_id=p.id AND p.current_version_id=v.id WHERE p.active ORDER BY v.amount,p.id`)).rows,
      };
      const result=await fn(tx);await q('COMMIT');return result;
    } catch (e) {try{await q('ROLLBACK');}catch{} throw e;} finally {db.release();}
  }};
}
