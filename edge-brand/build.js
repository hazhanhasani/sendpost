import {build} from 'esbuild';
import {copyFile,mkdir} from 'node:fs/promises';
await mkdir('dist',{recursive:true});
await build({entryPoints:['worker.js'],bundle:true,format:'esm',platform:'browser',target:'es2022',outfile:'dist/worker.js',external:['cloudflare:workers','node:buffer','./webp_dec.wasm'],minify:true,legalComments:'inline'});
await copyFile('node_modules/@jsquash/webp/codec/dec/webp_dec.wasm','dist/webp_dec.wasm');
