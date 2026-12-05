import assert from 'node:assert/strict';
import {collectGatewayImports} from '../scripts/gateway-import-graph.mjs';
import {mkdtemp,mkdir,readFile,rm,writeFile,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createReadStream,createWriteStream} from 'node:fs';
import {pipeline} from 'node:stream/promises';
import {runInNewContext} from 'node:vm';
import {verifyGatewayStage,NODE_SHA256,LICENSE_SHA256} from '../scripts/verify-gateway-stage.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const base=await mkdtemp(join(tmpdir(),'lazy-stage-check-'));
let n=0;const eq=(a,b,m)=>{assert.deepEqual(a,b,m);n++};
const fail=async(text)=>{await assert.rejects(verifyGatewayStage({repoRoot:base,
 nodeSha:hash('synthetic-node'),licenseSha:hash('synthetic-license')}),e=>e.message.includes(text));n++;};
try{
 // The installer dependency graph must include real syntax only:
 // comments and string literals are not executable import edges.
 const importSample=[
  'import {one,',
  ' two} from "./static.mjs";',
  'export {value} from "./named.mjs";',
  'export * from "./star.mjs";',
  'const text="import(\'./not-an-import.mjs\')";',
  '// import("./not-an-import-either.mjs")',
  'export async function run(){return import /*comment*/ ("./dynamic.mjs");}'
 ].join("\n");
 eq(collectGatewayImports(importSample),[
  "./static.mjs","./named.mjs","./star.mjs","./dynamic.mjs"
 ],"Acorn import graph includes multiline/static/dynamic edges without false positives");
 assert.throws(()=>collectGatewayImports('const path="./hidden.mjs"; import(path);'),
  /DYNAMIC_IMPORT_UNRESOLVED/,"unknown runtime import must fail closed");n++;
 // Exercise the actual source streaming helper with synthetic binary data.
 // No Windows executable, installation or release is produced.
 const stagingCode=await readFile(new URL('../scripts/stage-gateway-resources.mjs',import.meta.url),'utf8');
 const helperStart=stagingCode.indexOf('async function stagePinnedNode(');
 const helperEnd=stagingCode.indexOf('\nif(!licensePath',helperStart);
 assert.ok(helperStart>=0&&helperEnd>helperStart);
 const stagePinnedNode=runInNewContext(stagingCode.slice(helperStart,helperEnd)+'\nstagePinnedNode',
  {createHash,createReadStream,createWriteStream,pipeline,Error});
 const binary=Buffer.from(Array.from({length:128*1024+17},(_,i)=>i%251));
 const inputNode=join(base,'source-node.bin'),outputNode=join(base,'copied-node.bin');
 await writeFile(inputNode,binary);
 eq(await stagePinnedNode(inputNode,outputNode,hash(binary)),hash(binary),'streamed pin');
 eq(await readFile(outputNode),binary,'exact multi-chunk binary copy');
 await assert.rejects(stagePinnedNode(inputNode,outputNode,hash(binary)),{code:'EEXIST'});n++;
 await assert.rejects(stagePinnedNode(inputNode,join(base,'bad-pin.bin'),hash('wrong')),
  /NODE_SHA256_MISMATCH/);n++;
 assert.ok(stagingCode.includes('if(!published)await rm(temporary,{recursive:true,force:true})'));
 assert.ok(stagingCode.indexOf('const digest=await stagePinnedNode(')<stagingCode.indexOf('await rename(temporary,target)'));
 assert.ok(stagingCode.indexOf('GATEWAY_STAGE_ALREADY_EXISTS')<stagingCode.indexOf('await collect(source)'));
 const stage=join(base,'apps/desktop/src-tauri/resources/gateway');
 await fail('GATEWAY_STAGE_MISSING');
 await mkdir(join(stage,'src/gateway'),{recursive:true});
 await mkdir(join(base,'src/gateway'),{recursive:true});
 await mkdir(join(base,'scripts'),{recursive:true});
 await writeFile(join(stage,'node.exe'),'synthetic-node');
 await writeFile(join(stage,'NODE-LICENSE.txt'),'synthetic-license');
 const source='export const worker="test";\n';
 await writeFile(join(stage,'src/gateway/mcp-gateway.mjs'),source);
 await writeFile(join(base,'src/gateway/mcp-gateway.mjs'),source);
 await writeFile(join(stage,'mcp-gateway.mjs'),'import "./src/gateway/mcp-gateway.mjs";\n');
 const nodeHash=hash('synthetic-node'),licenseHash=hash('synthetic-license');
 await writeFile(join(base,'scripts/stage-gateway-resources.mjs'),
  'const expectedHash="'+nodeHash+'";if(licenseHash!=="'+licenseHash+'")throw Error();');
 let entries={'NODE-LICENSE.txt':licenseHash,'src/gateway/mcp-gateway.mjs':hash(source),
  'mcp-gateway.mjs':hash('import "./src/gateway/mcp-gateway.mjs";\n')};
 const publish=async()=>writeFile(join(stage,'manifest.json'),
  JSON.stringify({nodeSha256:nodeHash,files:entries}));
 await publish();
 const verified=await verifyGatewayStage({repoRoot:base,nodeSha:nodeHash,licenseSha:licenseHash});
 eq(verified.status,'SOURCE_STAGE_VERIFIED','valid staged tree');
 eq(verified.filesChecked,4,'file count');
 eq(verified.sourceFilesChecked,1,'source closure');
 eq(verified.nativeBuildVerified,false,'stage not Rust build');
 eq(verified.installedAppVerified,false,'stage not installation');
 await writeFile(join(base,'src/gateway/mcp-gateway.mjs'),'different');await fail('STAGE_SOURCE_STALE');
 await writeFile(join(base,'src/gateway/mcp-gateway.mjs'),source);
 await writeFile(join(stage,'src/gateway/mcp-gateway.mjs'),'tampered');await fail('STAGE_HASH_MISMATCH');
 await writeFile(join(stage,'src/gateway/mcp-gateway.mjs'),source);
 entries={'../escape':hash('x'),...entries};await publish();await fail('STAGE_ENTRY_INVALID');
 delete entries['../escape'];await publish();
 await writeFile(join(stage,'node.exe'),'wrong');await fail('STAGE_HASH_MISMATCH');
 await writeFile(join(stage,'node.exe'),'synthetic-node');
 await unlink(join(stage,'NODE-LICENSE.txt'));await fail('STAGE_FILE_MISSING');
 await writeFile(join(stage,'NODE-LICENSE.txt'),'synthetic-license');
 // Missing static/dynamic imports must fail even if listed files hash correctly.
 const child='export const child=1;\n';
 const graphSource='import "./child.mjs"; export const later=()=>import("./lazy.mjs");\n';
 for(const root of [base,stage])await writeFile(join(root,'src/gateway/mcp-gateway.mjs'),graphSource);
 entries['src/gateway/mcp-gateway.mjs']=hash(graphSource);
 await publish();await fail('STAGE_CLOSURE_MISSING:src/gateway/child.mjs');
 for(const root of [base,stage])await writeFile(join(root,'src/gateway/child.mjs'),child);
 entries['src/gateway/child.mjs']=hash(child);
 await publish();await fail('STAGE_CLOSURE_MISSING:src/gateway/lazy.mjs');
 for(const root of [base,stage])await writeFile(join(root,'src/gateway/lazy.mjs'),child);
 entries['src/gateway/lazy.mjs']=hash(child);
 await publish();
 eq((await verifyGatewayStage({repoRoot:base,nodeSha:nodeHash,licenseSha:licenseHash})).sourceFilesChecked,3,'static and deferred closure');
 await writeFile(join(stage,'extra.txt'),'unlisted');await fail('STAGE_UNLISTED_ENTRY');
 entries['extra.txt']=hash('unlisted');await publish();await fail('STAGE_CLOSURE_EXTRA');
 delete entries['extra.txt'];await unlink(join(stage,'extra.txt'));
 // Keep the executable pin authoritative, not a duplicate manifest entry.
 entries['node.exe']=nodeHash;await publish();await fail('STAGE_FILE_LIST_INVALID');
 delete entries['node.exe'];
 // The parser is admitted only by its actual gateway consumer, with all
 // three pinned package assets. No full node_modules distribution.
 const parserEntry='import "./code-mode-runtime.mjs";\n';
 const parserSource='import {parse} from "acorn"; export {parse};\n';
 for(const root of [base,stage]){
  await unlink(join(root,'src/gateway/child.mjs'));
  await unlink(join(root,'src/gateway/lazy.mjs'));
  await writeFile(join(root,'src/gateway/mcp-gateway.mjs'),parserEntry);
  await writeFile(join(root,'src/gateway/code-mode-runtime.mjs'),parserSource);
  await mkdir(join(root,'node_modules/acorn/dist'),{recursive:true});
  await writeFile(join(root,'node_modules/acorn/LICENSE'),'MIT');
  await writeFile(join(root,'node_modules/acorn/package.json'),'{"name":"acorn","type":"module"}');
  await writeFile(join(root,'node_modules/acorn/dist/acorn.mjs'),'export const parse=()=>null;');
 }
 delete entries['src/gateway/child.mjs'];delete entries['src/gateway/lazy.mjs'];
 entries['src/gateway/mcp-gateway.mjs']=hash(parserEntry);
 entries['src/gateway/code-mode-runtime.mjs']=hash(parserSource);
 entries['node_modules/acorn/LICENSE']=hash('MIT');
 await publish();await fail('STAGE_CLOSURE_MISSING:node_modules/acorn/package.json');
 for(const asset of ['node_modules/acorn/package.json','node_modules/acorn/dist/acorn.mjs'])
  entries[asset]=hash(await readFile(join(base,asset)));
 await publish();
 const withParser=await verifyGatewayStage({repoRoot:base,nodeSha:nodeHash,licenseSha:licenseHash});
 eq(withParser.sourceFilesChecked,5,'complete parser source parity');
 await writeFile(join(base,'node_modules/acorn/LICENSE'),'tampered');
 await fail('STAGE_SOURCE_STALE');
 await writeFile(join(base,'node_modules/acorn/LICENSE'),'MIT');
 const badWrapper='export const skipped=true;\n';
 await writeFile(join(stage,'mcp-gateway.mjs'),badWrapper);
 entries['mcp-gateway.mjs']=hash(badWrapper);await publish();await fail('STAGE_GATEWAY_WRAPPER_INVALID');
 await writeFile(join(stage,'manifest.json'),Buffer.alloc(1024*1024+1,120));await fail('STAGE_MANIFEST_SIZE_INVALID');
 await writeFile(join(stage,'manifest.json'),'not json');await fail('STAGE_MANIFEST_INVALID');
 const rootStage=await readFile(join(base,'scripts/stage-gateway-resources.mjs'),'utf8');
 eq(rootStage.includes(nodeHash),true,'pin from staging source');
 // Assert production constants still match the source-controlled stage pins.
 const own=await readFile(new URL('../scripts/stage-gateway-resources.mjs',import.meta.url),'utf8').catch(()=>null);
 if(own){eq(own.includes('const expectedHash="'+NODE_SHA256+'"'),true,'node pin parity');
  eq(own.includes('licenseHash!=="'+LICENSE_SHA256+'"'),true,'license pin parity');}
 console.log('Gateway stage verification tests: PASS ('+n+' assertions, fake files only)');
}finally{await rm(base,{recursive:true,force:true});}
