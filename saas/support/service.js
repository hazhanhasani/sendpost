import {validSupportOffset} from './pagination.js';
import {canAdmin} from '../admin/auth.js';
const fail=code=>{throw Error(code)};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(x);
const actor=x=>typeof x==='string'&&/^[1-9][0-9]{0,15}$/.test(x);
const body=(x,max)=>{if(typeof x!=='string'||x!==x.trim()||!x||Array.from(x).length>max||Buffer.byteLength(x)>max*4||/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(x))fail('invalid_ticket');return x.normalize('NFC')};
const scope=x=>{if(!x||!id(x.tenantId)||!actor(x.actorId))fail('invalid_ticket');return {tenantId:x.tenantId,actorId:x.actorId}};
const ticket=x=>{if(!id(x))fail('invalid_ticket');return x};
const adminScope=(x,perm)=>{if(!x||!canAdmin(x.principal,perm)||!id(x.tenantId))fail('permission_denied');return {tenantId:x.tenantId,principalId:x.principal.id,role:x.principal.role}};
export function createSupportService(repo){
 if(typeof repo?.customer!=='function'||typeof repo?.admin!=='function')fail('support_unavailable');
 return {
  async open(x){return repo.customer({...scope(x),action:'open',subject:body(x.subject,160),text:body(x.text,2000)})},
  async reply(x){return repo.customer({...scope(x),action:'reply',ticketId:ticket(x.ticketId),text:body(x.text,2000)})},
  async tickets(x){return repo.customer({...scope(x),action:'list'})},
  async page(x){if(!validSupportOffset(x?.offset))fail('invalid_ticket');return repo.customer({...scope(x),action:'page',offset:x.offset})},
  async messages(x){return repo.customer({...scope(x),action:'messages',ticketId:ticket(x.ticketId)})},
  async thread(x){return repo.customer({...scope(x),action:'thread',ticketId:ticket(x.ticketId)})},
  async notifications(x){return repo.customer({...scope(x),action:'notifications'})},
  async acknowledge(x){return repo.customer({...scope(x),action:'ack',notificationId:ticket(x.notificationId)})},
  async adminTickets(x){return repo.admin({...adminScope(x,'support.read'),action:'list'})},
  async adminMessages(x){return repo.admin({...adminScope(x,'support.read'),action:'messages',ticketId:ticket(x.ticketId)})},
  async adminReply(x){const s=adminScope(x,'support.write');if(typeof x.close!=='boolean')fail('invalid_ticket');return repo.admin({...s,action:'reply',ticketId:ticket(x.ticketId),text:body(x.text,2000),close:x.close})}
 }
}
