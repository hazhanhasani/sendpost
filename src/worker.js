import {DurableObject} from 'cloudflare:workers';
import editorial from './index.js';
import {ensureDraftAlarm,runDraftAlarm} from './schedule.js';
export class EditorialAlarm extends DurableObject {
 async ensure(){return ensureDraftAlarm(this.ctx.storage,Date.now());}
 async alarm(info){return runDraftAlarm(this.ctx.storage,Date.now(),info,event=>editorial.scheduled(event,this.env));}
}
export default editorial;
