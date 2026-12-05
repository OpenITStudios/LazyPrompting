import {createHash} from 'node:crypto';
import {readFile, lstat, realpath, opendir} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {dirname, join, resolve, sep, posix} from 'node:path';
import {fileURLToPath} from 'node:url';
import {collectGatewayImports} from './gateway-import-graph.mjs';

// Read-only installer input gate. No network, staging, install or MCP launch.
// These pins must remain in sync with stage-gateway-resources.mjs.
export const NODE_SHA256='58e74bf02fc5bbacc41dcb8bef089961cd5bddd37830b87784e4fc624d145d1f';
export const LICENSE_SHA256='4573185d56580da2b890ba34a85a409257640f1c5632eade4300137266194d18';
const HASH=/^[a-f0-9]{64}$/;
const sha=b=>createHash('sha256').update(b).digest('hex');
const requireValid=(ok,reason)=>{if(!ok)throw Error(reason);};
const inside=(root,path)=>path.startsWith(root+sep);
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
function safePath(p){
 return typeof p==='string'&&p.length>0&&p.length<300&&
   !p.includes('\\')&&!p.startsWith('/')&&!p.endsWith('/')&&
   p.split('/').every(part=>part!==''&&part!=='.'&&part!=='..'&&!part.includes(':'));
}
async function checkedFile(file,insideRoot){
 const canonical=await realpath(file);
 requireValid(inside(insideRoot,canonical),'STAGE_FILE_OUTSIDE_ROOT');
 const stat=await lstat(file);
 requireValid(stat.isFile()&&!stat.isSymbolicLink(),'STAGE_FILE_NOT_REGULAR');
 return canonical;
}
const chunks=path=>createReadStream(path,{highWaterMark:64*1024});
async function fileHash(path){
 const hash=createHash('sha256');
 for await(const chunk of chunks(path))hash.update(chunk);
 return hash.digest('hex');
}
async function readManifest(path){
 const parts=[];
 let length=0;
 for await(const chunk of chunks(path)){
  length+=chunk.length;
  requireValid(length<=1024*1024,'STAGE_MANIFEST_SIZE_INVALID');
  parts.push(chunk);
 }
 requireValid(length>0,'STAGE_MANIFEST_SIZE_INVALID');
 return Buffer.concat(parts,length);
}
const ENTRY='src/gateway/mcp-gateway.mjs';
const WRAPPER='import "./src/gateway/mcp-gateway.mjs";\n';
const ACORN=['node_modules/acorn/package.json','node_modules/acorn/dist/acorn.mjs','node_modules/acorn/LICENSE'];
// Reuse the staging parser, but independently traverse the verified current
// source edges. Every reachable file must be present in the manifest.
function verifyClosure(files,edges){
 const required=new Set(['mcp-gateway.mjs','NODE-LICENSE.txt']);
 const visit=name=>{
  if(required.has(name))return;
  requireValid(Object.hasOwn(files,name)&&edges.has(name),'STAGE_CLOSURE_MISSING:'+name);
  required.add(name);
  for(const spec of edges.get(name)){
   if(spec.startsWith('node:'))continue;
   if(spec==='acorn'&&name==='src/gateway/code-mode-runtime.mjs'){
    for(const asset of ACORN){
     requireValid(Object.hasOwn(files,asset),'STAGE_CLOSURE_MISSING:'+asset);
     required.add(asset);
    }
    continue;
   }
   requireValid(spec.startsWith('.'),'STAGE_EXTERNAL_IMPORT:'+spec);
   const next=posix.normalize(posix.join(posix.dirname(name),spec));
   requireValid(safePath(next)&&next.startsWith('src/'),'STAGE_ENTRY_INVALID');
   visit(next);
  }
 };
 visit(ENTRY);
 requireValid(required.size===Object.keys(files).length,'STAGE_CLOSURE_EXTRA');
}
// The installer includes the entire staging directory. Refuse unlisted
// files/directories (including links) rather than accidentally bundling them.
async function verifyLayout(root,files){
 const expected=new Set(['node.exe','manifest.json',...Object.keys(files)]);
 const dirs=new Set(['']);
 for(const name of expected){
  let parent=posix.dirname(name);
  while(parent!=='.'){dirs.add(parent);parent=posix.dirname(parent);}
 }
 for(const dir of dirs){
  const entries=await opendir(join(root,dir));
  for await(const entry of entries){
   const name=dir?dir+'/'+entry.name:entry.name;
   requireValid(entry.isDirectory()?dirs.has(name):entry.isFile()&&expected.has(name),
    'STAGE_UNLISTED_ENTRY:'+name);
  }
 }
}

export async function verifyGatewayStage({repoRoot,nodeSha=NODE_SHA256,licenseSha=LICENSE_SHA256}={}){
 requireValid(typeof repoRoot==='string'&&repoRoot.trim(),'STAGE_REPO_ROOT_REQUIRED');
 requireValid(HASH.test(nodeSha)&&HASH.test(licenseSha),'STAGE_PIN_INVALID');
 const root=await realpath(repoRoot);
 const stage=join(root,'apps/desktop/src-tauri/resources/gateway');
 let stageRoot;
 try{stageRoot=await realpath(stage);}catch{throw Error('GATEWAY_STAGE_MISSING');}
 requireValid(inside(root,stageRoot),'GATEWAY_STAGE_OUTSIDE_REPO');
 const manifestBytes=await readManifest(await checkedFile(join(stageRoot,'manifest.json'),stageRoot));
 let manifest;
 try{manifest=JSON.parse(manifestBytes.toString('utf8'));}catch{throw Error('STAGE_MANIFEST_INVALID');}
 requireValid(plain(manifest)&&Object.keys(manifest).sort().join(',')==='files,nodeSha256'&&
  manifest.nodeSha256===nodeSha&&plain(manifest.files),'STAGE_MANIFEST_INVALID');
 const files=Object.entries(manifest.files);
 requireValid(files.length>=3&&files.length<=512&&!Object.hasOwn(manifest.files,'node.exe'),
  'STAGE_FILE_LIST_INVALID');
 requireValid(['mcp-gateway.mjs','src/gateway/mcp-gateway.mjs','NODE-LICENSE.txt']
   .every(k=>Object.hasOwn(manifest.files,k)),'STAGE_GATEWAY_ENTRY_MISSING');
 let sourceFiles=0;
 const edges=new Map();
 for(const [name,expected] of [['node.exe',nodeSha],...files]){
  requireValid(safePath(name)&&typeof expected==='string'&&HASH.test(expected),'STAGE_ENTRY_INVALID');
  let actual;
  try{actual=await fileHash(await checkedFile(join(stageRoot,...name.split('/')),stageRoot));}
  catch(e){if(e.message==='STAGE_FILE_OUTSIDE_ROOT'||e.message==='STAGE_FILE_NOT_REGULAR')throw e;
    throw Error('STAGE_FILE_MISSING:'+name);}
  requireValid(actual===expected,'STAGE_HASH_MISMATCH:'+name);
  if(name==='NODE-LICENSE.txt')requireValid(expected===licenseSha,'STAGE_LICENSE_PIN_MISMATCH');
  if(name==='mcp-gateway.mjs')requireValid(expected===sha(WRAPPER),'STAGE_GATEWAY_WRAPPER_INVALID');
  if(name.startsWith('src/')||ACORN.includes(name)){
   let source;
   try{source=await checkedFile(join(root,...name.split('/')),root);}
   catch{throw Error('STAGE_SOURCE_MISSING:'+name);}
   if(name.startsWith('src/')){
    // The parser needs source text; reuse these same bytes for parity.
    const bytes=await readFile(source);
    requireValid(sha(bytes)===expected,'STAGE_SOURCE_STALE:'+name);
    edges.set(name,collectGatewayImports(bytes.toString('utf8')));
   }else requireValid(await fileHash(source)===expected,'STAGE_SOURCE_STALE:'+name);
   sourceFiles++;
  }
 }
 verifyClosure(manifest.files,edges);
 await verifyLayout(stageRoot,manifest.files);
 const stagingSource=await readFile(join(root,'scripts/stage-gateway-resources.mjs'),'utf8');
 requireValid(stagingSource.includes('const expectedHash="'+nodeSha+'"')&&
   stagingSource.includes('licenseHash!=="'+licenseSha+'"'),'STAGE_SOURCE_PIN_DRIFT');
 return Object.freeze({status:'SOURCE_STAGE_VERIFIED',filesChecked:files.length+1,
  sourceFilesChecked:sourceFiles,manifestSha256:sha(manifestBytes),
  nativeBuildVerified:false,installedAppVerified:false});
}

const self=process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url);
if(self){
 const repoRoot=resolve(dirname(fileURLToPath(import.meta.url)),'..');
 try{const result=await verifyGatewayStage({repoRoot});console.log(JSON.stringify(result));}
 catch(e){console.error('BLOCKED_GATEWAY_STAGE: '+(e.message||'UNAVAILABLE'));process.exitCode=1;}
}
