import {readdirSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {relative} from 'node:path';
import ts from 'typescript';

const failures=[];
let checked=0;
function scan(dir){
 for(const e of readdirSync(dir,{withFileTypes:true})){
  if(e.name==='node_modules'||e.name.startsWith('.'))continue;
  const file=relative('.',dir+'/'+e.name);
  if(e.isDirectory()){scan(file);continue}
  if(!e.isFile()||!/[.](?:js|mjs|sh)$/.test(file))continue;
  const shell=file.endsWith('.sh');
  const r=spawnSync(shell?'bash':process.execPath,[shell?'-n':'--check',file],{encoding:'utf8'});
  if(r.status!==0)failures.push(file+' syntax');
  checked++;
  if(shell||file.startsWith('tests/')||file.includes('.test.'))continue;
  const code=readFileSync(file,'utf8');
  if(/-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----|\b[1-9]\d{6,14}:[A-Za-z0-9_-]{33,}\b/.test(code))
   failures.push(file+' possible secret');
  const src=ts.createSourceFile(file,code,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  function visit(n){
   if(ts.isCallExpression(n)||ts.isNewExpression(n)){
    if(['eval','Function'].includes(n.expression.getText(src)))failures.push(file+' dynamic execution');
    if(file.startsWith('web/')&&/\.(?:insertAdjacentHTML|write|writeln)$/.test(n.expression.getText(src)))failures.push(file+' unsafe document write');
   }
   if(file.startsWith('web/')&&ts.isBinaryExpression(n)&&n.operatorToken.kind===ts.SyntaxKind.EqualsToken&&/\.(?:innerHTML|outerHTML)$/.test(n.left.getText(src)))
    failures.push(file+' unsafe HTML assignment');
   if(ts.isObjectLiteralExpression(n)){
    const names=new Set();
    for(const entry of n.properties){
     if(!entry.name||ts.isComputedPropertyName(entry.name)||ts.isGetAccessorDeclaration(entry)||ts.isSetAccessorDeclaration(entry))continue;
     const key=entry.name.text;
     if(names.has(key))failures.push(file+' duplicate field '+key+' at line '+(1+src.getLineAndCharacterOfPosition(entry.getStart(src)).line));
     names.add(key);
    }
   }
   ts.forEachChild(n,visit);
  }
  visit(src);
 }
}
scan('.');
if(failures.length){console.error([...new Set(failures)].join('\n'));process.exitCode=1}
else console.log('Syntax, duplicate property and static safety checks passed for '+checked+' files.');
