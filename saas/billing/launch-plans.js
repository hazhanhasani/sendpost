import {canAdmin} from '../admin/auth.js';

// One-time, editable launch proposal, never a runtime price or entitlement fallback.
// All actual checkout prices are versioned in the BluePal pricebook.
const rows=[
 {id:'basic',name:'Basic',channels:1,posts:3,toman:119000,micro:100000,tokens:1000000,media:30,host:20000,proposedImages:10},
 {id:'plus',name:'Plus',channels:2,posts:6,toman:249000,micro:250000,tokens:2500000,media:100,host:40000,proposedImages:30},
 {id:'pro',name:'Pro',channels:5,posts:12,toman:579000,micro:600000,tokens:5000000,media:250,host:80000,proposedImages:60},
 {id:'business',name:'Business',channels:8,posts:20,toman:1099000,micro:1150000,tokens:10000000,media:500,host:150000,proposedImages:100}
];
const FX=310000; // planning assumption, not exchange rate at checkout
export function launchPlanProposals(){
 return rows.map(({id,name,channels,posts,toman,micro,tokens,host,media,proposedImages},i)=>{
  const cap={dailyTokens:Math.ceil(tokens/10),monthlyTokens:tokens,dailyMicrousd:Math.ceil(micro/10),monthlyMicrousd:micro,concurrency:i<2?1:2};
  const imageMicrousd=proposedImages*1800;
  const textToman=Math.ceil(micro*FX/1_000_000),futureImageToman=Math.ceil(imageMicrousd*FX/1_000_000);
  const feeToman=Math.min(Math.ceil(toman*12/1000),15000),additionalReserveToman=Math.ceil(toman*4/100)-feeToman;
  const estimatedContributionToman=toman-textToman-host-feeToman-additionalReserveToman;
  return {plan:{planId:id,name,starsEnabled:false,amount:null,durationDays:30,active:false,limits:{
    channels,posts,postTypes:i===0?['text','image']:['text','image','album'],
    ai:{allowedModelIds:i<2?['gpt-6-luna','claude-haiku-5.5']:['gpt-6-luna','claude-haiku-5.5','gpt-6.2-astra'],
      tenant:{...cap},channel:{...cap},model:{...cap},maxOutputTokens:512,maxAttempts:3,maxChars:2000,requiresSources:false},
    media:{maxFileBytes:8*1024*1024,maxTenantBytes:media*8*1024*1024,maxTenantAssets:media}
   }},amountToman:toman,monthlyTextMicrousd:micro,textToman,hostingSupportAllowanceToman:host,
   estimatedBluePalFeeBeforeTaxToman:feeToman,additionalReserveToman,estimatedContributionToman,estimatedContributionTwoMonthlyBucketsToman:estimatedContributionToman-textToman,
   proposedFutureImages:{count:proposedImages,monthlyMicrousd:imageMicrousd,estimatedToman:futureImageToman,enabled:false},
   estimatedContributionIfImagesLaterEnabledToman:estimatedContributionToman-futureImageToman};
 });
}
/**
 * Creates only absent plan IDs, never overwrites an existing owner's terms.
 * Pricing uses the same admin API as subsequent edits, and each new draft is inactive
 * before any pricebook write. If a pricebook write fails, report the incomplete draft
 * so the owner can set the price manually; retries do not overwrite existing plans.
 */
export function createLaunchPlanSetup(repo,bluepal){
 return {preview(principal){
  if(!canAdmin(principal,'billing.read'))throw Error('permission_denied');
  return launchPlanProposals();
 },async seed(principal,{confirm}={}){
  if(!canAdmin(principal,'billing.write')||principal.role!=='super_admin')throw Error('permission_denied');
  if(confirm!==true)throw Error('explicit_confirmation_required');
  if(typeof bluepal?.admin!=='function')throw Error('pricebook_unavailable');
  const results={created:[],skipped:[],pricePending:[]};
  for(const proposal of launchPlanProposals()){
   const saved=await repo.transaction(async tx=>{
    if(!await tx.lockActiveOwner(principal.id))throw Error('permission_denied');
    return tx.publishPlanVersion({...proposal.plan,actorId:principal.id,createOnly:true});
   });
   if(!saved){results.skipped.push(proposal.plan.planId);continue}
   try{
    const price=await bluepal.admin(principal,{action:'set-price',planVersionId:saved.current_version_id,amountToman:proposal.amountToman,expectedPriceId:null,confirm:true});
    results.created.push({planId:saved.id,planVersionId:saved.current_version_id,...price});
   }catch{results.pricePending.push({planId:saved.id,planVersionId:saved.current_version_id,amountToman:proposal.amountToman})}
  }
  return results;
 }};
}
