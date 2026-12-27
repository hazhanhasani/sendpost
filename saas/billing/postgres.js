import {randomUUID} from 'node:crypto';

/** pg Pool or a compatible implementation. All inputs parameterized; no live payment API here. */
export function createBillingRepository(pool) {
  return {async transaction(fn) {
    const scoped=pool.scoped; const db=scoped??await pool.connect();
    const q=(sql,params=[])=>db.query(sql,params);
    const one=async(...args)=>(await q(...args)).rows[0]??null;
    try {
      if(!scoped)await q('BEGIN');
      const tx={
        getPlan:id=>one(`SELECT p.id,p.active,v.id AS version_id,v.name,v.amount,v.currency,v.duration_days,v.limits
          FROM billing_plans p JOIN billing_plan_versions v ON v.id=p.current_version_id AND v.plan_id=p.id WHERE p.id=$1 AND p.active AND v.currency='XTR' AND v.amount>0`,[id]),
        currentVersion:v=>one(`SELECT p.id,p.active,v.id AS version_id,v.name,v.amount,v.currency,v.duration_days,v.limits
          FROM billing_plans p JOIN billing_plan_versions v ON p.current_version_id=v.id AND p.id=v.plan_id
          WHERE p.active AND v.id=$1 AND v.currency='XTR' AND v.amount>0 FOR SHARE OF p`,[v]),
        lookupIntent:(t,p,r)=>one(`SELECT o.*,i.channel_id FROM billing_invoice_intents i JOIN billing_orders o
          ON (i.order_id,i.tenant_id,i.payer_id)=(o.id,o.tenant_id,o.payer_id)
          WHERE i.tenant_id=$1 AND i.payer_id=$2 AND i.request_id=$3 FOR UPDATE OF o`,[t,p,r]),
        saveIntent:(t,p,r,c,id)=>q('INSERT INTO billing_invoice_intents(tenant_id,payer_id,request_id,channel_id,order_id) VALUES($1,$2,$3,$4,$5)',[t,p,r,c,id]),
        insertOrder:o=>one(`INSERT INTO billing_orders(id,tenant_id,payer_id,plan_id,plan_version_id,name,limits,amount,currency,duration_days,state,created_at,expires_at,promo_quote_id) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,[o.id,o.tenant_id,o.payer_id,o.plan_id,o.plan_version_id,o.name,JSON.stringify(o.limits),o.amount,o.currency,o.duration_days,o.state,o.created_at,o.expires_at,o.promo_quote_id??null]),
        findOrder:id=>one('SELECT id,tenant_id,payer_id FROM billing_orders WHERE id=$1',[id]),
        lockOrder:id=>one('SELECT * FROM billing_orders WHERE id=$1 FOR UPDATE',[id]),
        claimCheckout:(id,checkout,when)=>one("UPDATE billing_orders SET state='checkout',checkout_id=$2,checkout_at=$3 WHERE id=$1 AND state='pending' RETURNING *",[id,checkout,when]),
        getPayment:charge=>one('SELECT * FROM billing_payments WHERE charge_id=$1',[charge]),
        lockTenant:id=>one('SELECT id FROM saas_tenants WHERE id=$1 FOR UPDATE',[id]),
        lockPayer:id=>one('SELECT id FROM saas_users WHERE id=$1 FOR UPDATE',[id]),
        getMember:async(t,p)=>!!await one("SELECT 1 FROM saas_members m JOIN saas_users u ON u.id=m.user_id JOIN saas_tenants t ON t.id=m.tenant_id WHERE m.tenant_id=$1 AND m.user_id=$2 AND m.role='customer' AND NOT u.disabled AND NOT t.disabled FOR SHARE OF m",[t,p]),
        lockQuote:id=>one('SELECT * FROM billing_promo_quotes WHERE id=$1 FOR UPDATE',[id]),
        lockQuoteByOrder:id=>one('SELECT * FROM billing_promo_quotes WHERE order_id=$1 FOR UPDATE',[id]),
        bindPromoQuote:(id,order,when)=>one("UPDATE billing_promo_quotes SET state='bound',order_id=$2,bound_at=$3 WHERE id=$1 AND state='reserved' RETURNING *",[id,order,when]),
        settlePromoQuote:(id,charge,when)=>one("UPDATE billing_promo_quotes SET state='settled',charge_id=$2,settled_at=$3 WHERE id=$1 AND state='bound' RETURNING *",[id,charge,when]),
        promoAudit:a=>q('INSERT INTO billing_promo_audit(promotion_id,quote_id,event,at,admin_id) VALUES($1,$2,$3,$4,$5)',[a.promotion_id,a.quote_id,a.event,a.at,a.admin_id]),
        hasPaid:async(t,p)=>!!await one('SELECT 1 FROM billing_payments WHERE tenant_id=$1 OR payer_id=$2 LIMIT 1',[t,p]),
        hasOtherCheckout:async(t,p,id)=>!!await one("SELECT 1 FROM billing_orders WHERE id<>$3 AND state='checkout' AND (tenant_id=$1 OR payer_id=$2) LIMIT 1",[t,p,id]),
        hasFirstPurchaseCheckout:async(t,p,id)=>!!await one("SELECT 1 FROM billing_orders o JOIN billing_promo_quotes q ON q.id=o.promo_quote_id AND q.order_id=o.id WHERE o.id<>$3 AND o.state='checkout' AND q.first_purchase_only AND (o.tenant_id=$1 OR o.payer_id=$2) LIMIT 1",[t,p,id]),
        latestSubscription:id=>one('SELECT * FROM billing_subscriptions WHERE tenant_id=$1 AND revoked_at IS NULL ORDER BY ends_at DESC LIMIT 1',[id]),
        insertPayment:p=>one('INSERT INTO billing_payments(charge_id,order_id,tenant_id,payer_id,amount,currency,paid_at) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',[p.charge_id,p.order_id,p.tenant_id,p.payer_id,p.amount,p.currency,p.paid_at]),
        insertSubscription:s=>one('INSERT INTO billing_subscriptions(id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8) RETURNING *',[s.id,s.order_id,s.tenant_id,s.plan_id,s.plan_version_id,JSON.stringify(s.limits),s.starts_at,s.ends_at]),
        markPaid:id=>one("UPDATE billing_orders SET state='paid' WHERE id=$1 AND state='checkout' RETURNING *",[id]),
        entitlement:(id,at)=>one("SELECT id,order_id,tenant_id,plan_id,plan_version_id,limits,starts_at,ends_at,revoked_at,CASE WHEN order_id IS NULL THEN 'manual' ELSE 'paid' END AS source FROM billing_subscriptions WHERE tenant_id=$1 AND starts_at<=$2 AND ends_at>$2 AND revoked_at IS NULL ORDER BY starts_at DESC LIMIT 1",[id,at]),
        lockActiveOwner:id=>one("SELECT id FROM saas_admins WHERE id=$1::uuid AND active AND role='super_admin' FOR SHARE",[id]),
        // Admin-only operations; authorized admin/audited caller must invoke explicitly.
        publishPlanVersion:async ({planId,name,amount,durationDays,limits,active=false,actorId,starsEnabled=true,createOnly=false})=>{
          if(typeof planId!=='string'||!planId||typeof name!=='string'||!name.trim()||typeof starsEnabled!=='boolean'||(starsEnabled?(!Number.isSafeInteger(amount)||amount<1||amount>2147483647):amount!==null)||!Number.isSafeInteger(durationDays)||durationDays<1||durationDays>3660||!limits||typeof limits!=='object'||Array.isArray(limits)||typeof active!=='boolean')throw new Error('INVALID_PLAN');
          const created=await q('INSERT INTO billing_plans(id,name) VALUES($1,$2) ON CONFLICT(id) DO NOTHING',[planId,name]);
          if(createOnly && !created.rowCount)return null;
          await one('SELECT id FROM billing_plans WHERE id=$1 FOR UPDATE',[planId]);
          const ver=randomUUID();
          if(starsEnabled)await q("INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,duration_days,limits) VALUES($1,$2,$3,$4,'XTR',$5,$6::jsonb)",[ver,planId,name,amount,durationDays,JSON.stringify(limits)]);
          else await q("INSERT INTO billing_plan_versions(id,plan_id,name,amount,currency,stars_enabled,duration_days,limits) VALUES($1,$2,$3,NULL,NULL,false,$4,$5::jsonb)",[ver,planId,name,durationDays,JSON.stringify(limits)]);
          if(actorId)await q('INSERT INTO saas_audit(tenant_id,actor_id,action,target_id) VALUES(NULL,$1,$2,$3)',[actorId,'admin.plan.publish',planId]);
          return one('UPDATE billing_plans SET name=$2,current_version_id=$3,active=$4 WHERE id=$1 RETURNING *',[planId,name,ver,active]);
        },
        listPlans:async()=> (await q(`SELECT p.id,p.active,v.id AS version_id,v.name,v.amount,v.currency,v.duration_days,v.limits FROM billing_plans p JOIN billing_plan_versions v ON v.plan_id=p.id AND p.current_version_id=v.id WHERE p.active AND v.currency='XTR' AND v.amount>0 ORDER BY v.amount,p.id`)).rows,
      };
      const result=await fn(tx);if(!scoped)await q('COMMIT');return result;
    } catch (e) {if(!scoped){try{await q('ROLLBACK');}catch{}} throw e;} finally {if(!scoped)db.release();}
  }};
}

