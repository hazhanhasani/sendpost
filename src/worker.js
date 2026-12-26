import {DurableObject} from 'cloudflare:workers';
import editorial from './index.js';
import {ensureDraftAlarm,runDraftAlarm} from './schedule.js';

export class EditorialAlarm extends DurableObject {
 isPublisher(){
  return this.ctx.id.equals(this.env.SCHEDULER.idFromName('editorial-v1'));
 }
 async ensure(){
  if(!this.isPublisher())throw new Error('wrong_alarm');
  return ensureDraftAlarm(this.ctx.storage,Date.now());
 }
 async enqueue(job){
  if(this.isPublisher()||!this.ctx.id.equals(this.env.SCHEDULER.idFromName('draft:'+job.updateId)))throw new Error('wrong_alarm');
  // One transient object per authenticated update. No source text, API keys,
  // photos or content are stored. A failed acknowledgement never starts another job.
  await this.ctx.storage.transaction(async tx=>{
   await tx.put('request',job);
   await tx.setAlarm(Date.now()+300);
  });
 }
 async alarm(info){
  if(this.isPublisher()){
   return runDraftAlarm(this.ctx.storage,Date.now(),info,event=>editorial.scheduled(event,this.env));
  }
  const job=await this.ctx.storage.get('request');
  if(!job)return;
  // Consume before making any paid request. The D1 reservation is a second guard.
  await this.ctx.storage.deleteAll();
  await editorial.manual(job,this.env);
 }
}

export default {fetch:editorial.fetch,scheduled:editorial.scheduled};
