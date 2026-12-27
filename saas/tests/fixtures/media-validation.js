// Test-only adapter fixtures. Never imported by production runtime.
import {createHash} from 'node:crypto';
import {createMediaQuarantine} from '../../media/quarantine.js';
const hash=b=>createHash('sha256').update(b).digest('hex');
export const fixtureQuarantine=({verdict='clean',scan=()=>verdict}={})=>createMediaQuarantine({
 scanner:{id:'fixture-scanner',version:'1',inspect:async ({bytes})=>({verdict:scan(),digest:hash(bytes),definitionsUpdatedAt:Date.now()})},
 decoder:{id:'fixture-decoder',version:'1',inspect:async ({bytes,mime,kind})=>({digest:hash(bytes),mime,kind,fullyDecoded:true,activeContent:false,embeddedFiles:false,privateMetadata:false,trailingBytes:false,metadata:{chars:bytes.toString('utf8').length}})},
 policy:{timeoutMs:1000,maxConcurrent:2,maxFileBytes:1024*1024,maxDefinitionAgeMs:3600000,maxPixels:1000,maxDecodedPixels:10000,maxAudioSamples:1000000,maxFrames:2,maxDurationMs:5000,maxAudioChannels:2,maxSampleRate:48000,maxStreams:2,maxPages:2,maxTextChars:1000}
});
