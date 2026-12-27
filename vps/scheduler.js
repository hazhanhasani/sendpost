import {DatabaseSync} from 'node:sqlite';
import {nextDraftTime,isDraftTime,localDayStart} from '../src/schedule.js';

export function schedule({path,now,live,scheduled,manual}) {
 const queue=new DatabaseSync(path);
 queue.exec('PRAGMA synchronous=FULL;CREATE TABLE IF NOT EXISTS alarm(id INTEGER PRIMARY KEY CHECK(id=1),at INTEGER NOT NULL);CREATE TABLE IF NOT EXISTS draft(id INTEGER PRIMARY KEY,at INTEGER NOT NULL,job TEXT NOT NULL)');
 const read=()=>queue.prepare('SELECT at FROM alarm WHERE id=1').get()?.at;
 const set=at=>queue.prepare('INSERT OR REPLACE INTO alarm VALUES(1,?)').run(at);
 const duePlant=()=>{let at=read();if(!isDraftTime(at)){at=nextDraftTime(now());set(at)}return at};
 let running=false;
 if(live())duePlant();
 const api={getByName(name){
  if(name==='editorial-v1')return {async ensure(){return live()?duePlant():nextDraftTime(now())}};
  return {async enqueue(job){
   if(!live()||!Number.isSafeInteger(job.updateId)||name!=='draft:'+job.updateId)throw Error('invalid job');
   queue.prepare('INSERT OR IGNORE INTO draft VALUES(?,?,?)').run(job.updateId,now()+300,JSON.stringify(job));
  }};
 }};
 async function tick(){
  if(!live()||running)return;
  running=true;
  try{
   const time=now(),at=duePlant();
   if(at<=time){
    // Commit the next alarm before running any side effect. Never replay a past slot.
    set(nextDraftTime(time));
    if(time-at<1800000&&localDayStart(at)===localDayStart(time)&&live())await scheduled({scheduledTime:at});
   }
   if(!live())return;
   const job=queue.prepare('DELETE FROM draft WHERE id=(SELECT id FROM draft WHERE at<=? ORDER BY at,id LIMIT 1) RETURNING job').get(now());
   if(job)await manual(JSON.parse(job.job));
  }finally{running=false}
 }
 return {tick,api,inspect:()=>({running,next:live()?read():null,queued:queue.prepare('SELECT count(*) n FROM draft').get().n}),close:()=>queue.close()};
}
