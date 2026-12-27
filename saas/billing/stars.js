// Customer bot adapter only. No HTTP checkout surface or external gateway here.
// The handler already rechecks customer and bot permissions before starting an invoice.
export function createStarsAdapter({store,billing,receiptRecovery,enabled=false}){
 if(enabled!==false && (enabled!==true||typeof receiptRecovery?.acceptSuccessful!=='function'))throw Error('checkout_not_ready');
 return {
  async startCheckout({userId,planId,channelId,requestId}){
   if(!enabled)return null;
   const u=await store.getCustomer(userId);
   if(!u||u.role!=='customer'||u.id!==userId)return null;
   const result=await billing.createTelegramInvoice({
    tenantId:u.tenantId,payerId:u.id,planVersionId:planId,channelId,requestId
   });
   return result?.invoice??null;
  },
  async preCheckout(q){return enabled&&(await billing.preCheckout(q)).ok===true},
  async successfulPayment(receipt){
   if(!receiptRecovery)throw Error('receipt_recovery_unavailable');
   return receiptRecovery.acceptSuccessful(receipt);
  },
  async isEntitled({userId,planId}){
   const u=await store.getCustomer(userId);if(!u)return false;
   const active=await billing.entitlement(u.tenantId);
   return !!active&&active.plan_version_id===planId;
  }
 };
}
