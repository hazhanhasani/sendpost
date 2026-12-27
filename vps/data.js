import {DatabaseSync} from 'node:sqlite';
import {statSync} from 'node:fs';

// Only the subset consumed by the editorial modules. A batch never yields mid-transaction.
export function openData(path) {
 if(!statSync(path).isFile())throw Error('missing snapshot');
 const db=new DatabaseSync(path,{enableForeignKeyConstraints:true});
 try {
  db.exec('PRAGMA busy_timeout=2500; PRAGMA trusted_schema=OFF; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL');
  if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok'||db.prepare('PRAGMA foreign_key_check').get())throw Error('bad snapshot');
  if(!db.prepare('SELECT paused,auto_publish,auto_image FROM settings WHERE id=1').get())throw Error('missing settings');
 } catch(err){db.close();throw err}
 function statement(sql,args=[]){
  const stmt=db.prepare(sql);
  const rows=()=>({results:stmt.all(...args),success:true});
  return {
   bind:(...values)=>statement(sql,values),
   async first(){return stmt.get(...args)??null},
   async run(){const {changes,lastInsertRowid}=stmt.run(...args);return {success:true,meta:{changes,last_row_id:lastInsertRowid}}},
   async all(){return rows()},rows
  };
 }
 return {prepare:statement,async batch(queries){
  db.exec('BEGIN IMMEDIATE');
  try{const data=queries.map(q=>q.rows());db.exec('COMMIT');return data}
  catch(err){db.exec('ROLLBACK');throw err}
 },close:()=>db.close()};
}

// A file lock guards a single process even across Docker restarts.
// Keep queue tables outside the 16-table, versioned editorial snapshot.
export function lease(file){
 const db=new DatabaseSync(file);
 try{db.exec('BEGIN EXCLUSIVE');return ()=>db.close()}catch(err){db.close();throw err}
}
