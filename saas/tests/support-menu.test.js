import test from 'node:test';
import assert from 'node:assert/strict';
import {supportPanel,supportReplyText,normalizeSupportThread,splitSupportText,normalizeSupportTicket,openSupport,handleSupportAction,clearSupport,validSupportOffset} from '../bot/support-menu.js';
const date='2026-12-28T08:30:00Z';
const item=(id='ticket1',state='open')=>({ticketId:id,state,subject:'Fixture '+id});
const message=(body,author_kind='admin')=>({body,author_kind,created_at:date});
const raw=(state='open',items=[message('First','customer'),message('Staff response')])=>({ok:true,ticket:{id:'ticket1',state,subject:'Fixture'},items});
const b=(action,label)=>({action,label});
test('support thread preserves full Unicode messages across bounded Telegram pages',()=>{
 const long='🙂'.repeat(2000),chunks=splitSupportText(long);
 assert.ok(chunks.every(s=>s.length<=2600));assert.equal(chunks.join(''),long);
 const first=normalizeSupportThread(raw('open',[message(long)]),0),last=normalizeSupportThread(raw('open',[message(long)]));
 assert.equal(first.pageCount,2);assert.equal(last.pageCount,2);assert.equal(first.message.text+last.message.text,long);
 assert.equal(first.message.part,1);assert.equal(last.message.part,2);
 assert.equal(normalizeSupportThread(raw('closed',[])).ticket.state,'closed');
 assert.equal(normalizeSupportThread({ok:false}),null);assert.equal(normalizeSupportThread(raw(),201),null);
 assert.equal(normalizeSupportTicket({id:'bad/path',subject:'Fixture',state:'open'}),null);
 for(const offset of [0,8,192])assert.equal(validSupportOffset(offset),true);
 for(const offset of [7,200,-1,'8'])assert.equal(validSupportOffset(offset),false);
});
test('support reply input rejects slash commands, controls and excess length; NFC and emoji preserved',()=>{
 for(const bad of ['','/start','hi\u202e','hi\u0000','x'.repeat(2001)])assert.equal(supportReplyText(bad),null);
 assert.equal(supportReplyText('  e\u0301\n🙂  '),'é\n🙂');
 assert.equal(supportReplyText('🙂'.repeat(2000)),'🙂'.repeat(2000));
});
test('support bot requires a selected ticket, preview and explicit confirmation; handles closed or stale state',async()=>{
 const s={locale:'fa',stage:'home'},calls=[];let closed=false,mismatch=false;
 const store={contact:()=>true,supportPage:async(id,offset)=>{assert.equal(id,'42');calls.push(['list',offset]);return offset===0?{items:Array.from({length:8},(_,i)=>item('ticket'+(i+1))),hasNext:true}:{items:[item('ticket9')],hasNext:false}},
 supportThread:async(id,ticketId,page)=>{assert.equal(id,'42');calls.push(['thread',ticketId,page]);return {...normalizeSupportThread(raw(closed?'closed':'open'),page),ticket:item(mismatch?'wrong':ticketId,closed?'closed':'open')}},
 replyTicket:async(id,ticketId,text)=>{calls.push(['reply',id,ticketId,text]);return closed?{ok:false,code:'ticket_unavailable'}:{ok:true,messageId:'message-1'}}
 };
 const act=(action,text)=>handleSupportAction({s,store,userId:'42',action,message:text===undefined?undefined:{text}});
 await openSupport(s,store,'42');assert.equal(s.stage,'support');assert.equal(s.supportOptions.length,8);
 assert.equal(await act('support-ticket:'),'badInput');assert.equal(calls.filter(x=>x[0]==='thread').length,0);
 assert.equal(await act('support-list-next'),'');assert.equal(s.supportOffset,8);assert.equal(s.supportOptions[0].ticketId,'ticket9');
 assert.equal(await act('support-ticket:0'),'');assert.equal(s.stage,'supportThread');assert.match(supportPanel(s,b,'New').extra,/Staff response/);
 assert.equal(await act('support-prev'),'');assert.match(supportPanel(s,b,'New').extra,/First/);assert.equal(await act('support-next'),'');
 assert.equal(await act('support-reply'),'');assert.equal(await act(null,'Question'),'');assert.equal(s.stage,'supportReplyReview');assert.match(supportPanel(s,b,'New').extra,/Question/);assert.equal(calls.filter(x=>x[0]==='reply').length,0);
 assert.equal(await act('back'),'');assert.equal(s.supportReplyDraft,undefined);assert.equal(await act('support-confirm'),'badInput');
 await act(null,'Question');assert.equal(await act('support-confirm'),'supportSent');assert.equal(calls.filter(x=>x[0]==='reply').length,1);assert.deepEqual(calls.find(x=>x[0]==='reply'),['reply','42','ticket9','Question']);
 assert.equal(await act('support-confirm'),'badInput');
 await act('support-reply');await act(null,'Late');closed=true;assert.equal(await act('support-confirm'),'supportConflict');assert.equal(s.supportCurrent.ticket.state,'closed');
 assert.ok(!supportPanel(s,b,'New').a.flat().some(x=>x.action==='support-reply'));
 await act('back');mismatch=true;assert.equal(await act('support-ticket:0'),'supportUnavailable');assert.equal(s.stage,'support');clearSupport(s);assert.equal(s.supportCurrent,undefined);
});
test('support thread and reply controls have messages in all four customer locales',()=>{
 for(const locale of ['fa','ckb','en','ar']){
  const s={locale,stage:'supportThread',supportCurrent:normalizeSupportThread(raw('open'))};
  const panel=supportPanel(s,b,'New');assert.match(panel.extra,/Staff response/);const reply=panel.a.flat().find(x=>x.action==='support-reply');assert.ok(reply.label.length>4);
  s.supportCurrent.ticket.state='closed';assert.ok(!supportPanel(s,b,'New').a.flat().some(x=>x.action==='support-reply'));
 }
});
