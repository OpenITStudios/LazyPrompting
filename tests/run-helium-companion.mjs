/* Single production Helium manifest contract, authored not run. */
import assert from "node:assert/strict";
import {runInNewContext as draftVM} from "node:vm";
import {readFile,mkdtemp,mkdir,writeFile,copyFile,rm,readdir} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {heliumManifest,nativeHostManifest,packageHelium} from "../scripts/package-helium-companion.mjs";
const read=async path=>readFile(new URL("../"+path,import.meta.url),"utf8");
const canonical="apps/desktop/browser-extension/extension/";
const source=JSON.parse(await read(canonical+"manifest.json"));
const helium=heliumManifest(source);
// A draft manifest is separate from packaging and registration.
const hostExe=String.raw`C:\Program Files\LazyPrompting\lazyprompting-desktop.exe`;
const installedId="a".repeat(32);
assert.deepEqual(nativeHostManifest(hostExe,installedId),{
 name:"com.openitstudios.lazyprompting",description:"LazyPrompting metadata relay",
 path:hostExe,type:"stdio",allowed_origins:["chrome-extension://"+installedId+"/"]
});
for(const path of ["lazyprompting-desktop.exe","C:lazyprompting-desktop.exe",
 "/tmp/lazyprompting-desktop.exe","C:/other.exe","C:/bad*/lazyprompting-desktop.exe"])
 assert.throws(()=>nativeHostManifest(path,installedId),/HELIUM_HOST_EXECUTABLE_PATH_REQUIRED/);
for(const id of ["*","a".repeat(31),"q".repeat(32),"A".repeat(32),"chrome-extension://"+installedId+"/"])
 assert.throws(()=>nativeHostManifest(hostExe,id),/HELIUM_EXTENSION_ID_REQUIRED/);

assert.deepEqual(source.permissions,[]);
assert.equal(source.background,undefined);
assert.equal(source.action,undefined);
assert.equal(source.optional_permissions,undefined);
for(const mutate of [
 m=>m.name="Other extension",
 m=>m.content_scripts[0].matches.push("http://127.0.0.1/*"),
 m=>m.content_scripts[0].js.push("../content-script.js"),
 m=>m.content_scripts[0].js.push(m.content_scripts[0].js[0]),
 m=>m.content_scripts[0].all_frames=true,
 m=>m.externally_connectable={matches:["https://chatgpt.com/*"]},
 m=>m.permissions="",
 m=>m.host_permissions="https://chatgpt.com/*",
 m=>m.content_scripts[0].js={},
 m=>m.content_scripts[0].js.push("companion/native-session.js"),
 m=>m.content_scripts[0].world="MAIN",
 m=>m.web_accessible_resources=[{resources:["*"],matches:["<all_urls>"]}]
]){
 const candidate=structuredClone(source);mutate(candidate);
 assert.throws(()=>heliumManifest(candidate),/HELIUM_CANONICAL_MANIFEST_REQUIRED/);
}
assert.equal(helium.name,"LazyPrompting Extension");
assert.deepEqual(helium.permissions,[]);
assert.deepEqual(helium.host_permissions,["https://chatgpt.com/*"]);
assert.deepEqual(helium.action,{default_popup:"companion/pairing.html"});
assert.equal(helium.options_page,undefined);
assert.deepEqual(helium.background,{service_worker:"companion/native-worker.mjs",type:"module"});
assert.deepEqual(helium.optional_permissions,["nativeMessaging"]);
assert.equal(helium.web_accessible_resources,undefined);
assert.equal(helium.incognito,"not_allowed");
assert.deepEqual(helium.content_scripts[0].js,[
 "companion/core.js",
 "companion/history-visibility.js",
 "companion/limit-notice.js",
 "companion/usage-meter-signal.js",
 "companion/new-chat.js",
 "companion/status-resolver.js",
 "companion/toolbar.js",
 "companion/native-session.js"
]);
assert.deepEqual(helium.content_scripts[0].css,["companion/toolbar.css"]);
for(const asset of [...helium.content_scripts[0].js,...helium.content_scripts[0].css]){
 const body=await read(canonical+asset);
 assert.ok(body.length>50,"missing shared file "+asset);
}
// Exercise the real packager in a disposable directory only, never the
// operator's package or installed browser. Missing late asset must roll back.
const packageTemp=await mkdtemp(join(tmpdir(),"lp-helium-package-"));
try{
 const sourceDir=join(packageTemp,"source"),outputDir=join(packageTemp,"output");
 await mkdir(join(sourceDir,"companion"),{recursive:true});
 await writeFile(join(sourceDir,"manifest.json"),JSON.stringify(source));
 const packageAssets=[...helium.content_scripts[0].js,...helium.content_scripts[0].css,
  helium.background.service_worker,helium.action.default_popup,
  "companion/native-peer.mjs","companion/pairing.mjs",
  "companion/wake.html","companion/wake.mjs"];
 const copyAsset=asset=>copyFile(fileURLToPath(new URL("../"+canonical+asset,import.meta.url)),join(sourceDir,asset));
 for(const asset of packageAssets.slice(0,-1))await copyAsset(asset);
 await assert.rejects(packageHelium({sourceDir,outputDir}),{code:"ENOENT"});
 assert.equal((await readdir(packageTemp)).includes("output"),false);
 await copyAsset(packageAssets.at(-1));
 assert.equal(await packageHelium({sourceDir,outputDir}),outputDir);
 assert.deepEqual(JSON.parse(await readFile(join(outputDir,"manifest.json"),"utf8")),helium);
 assert.deepEqual((await readdir(join(outputDir,"companion"))).sort(),
  [...packageAssets.map(asset=>asset.split("/")[1]),"native-install-key.bin"].sort());
 const keyPath="companion/native-install-key.bin";
 const key=await readFile(join(outputDir,keyPath));
 assert.equal(key.length,32);
 const otherOutput=join(packageTemp,"other-install");
 await packageHelium({sourceDir,outputDir:otherOutput});
 assert.notDeepEqual(await readFile(join(otherOutput,keyPath)),key);
 for(const asset of packageAssets)assert.deepEqual(await readFile(join(outputDir,asset)),await readFile(join(sourceDir,asset)));
 const sentinel=join(outputDir,"preserve.txt");
 await writeFile(sentinel,"existing");
 await assert.rejects(packageHelium({sourceDir,outputDir}),{code:"EEXIST"});
 assert.equal(await readFile(sentinel,"utf8"),"existing");
}finally{await rm(packageTemp,{recursive:true,force:true});}
const packageSource=await read("scripts/package-helium-companion.mjs");
assert.ok(packageSource.includes("optional_permissions"));
assert.ok(packageSource.includes("manifest.content_scripts[0].js"));
assert.ok(!packageSource.includes("compact-controller.js"));
assert.ok(!packageSource.includes("standalone-meter.js"));
const toolbar=await read(canonical+"companion/toolbar.js");
const visible=await read(canonical+"companion/history-visibility.js");
assert.ok(toolbar.includes('button("",newChat,"New Chat")'));
assert.ok(toolbar.includes("appIcon()"));
assert.ok(toolbar.includes("chatMetric,statusSpacer,status,newButton"));
assert.ok(toolbar.includes('C.mutationKind(records)'));
assert.ok((await read(canonical+"companion/new-chat.js")).includes('resultFor:()=>null'));

assert.ok(toolbar.includes("const chatId=current;"));
assert.ok(toolbar.includes("R.begin(chatId)"));
assert.ok(toolbar.includes("!event?.isTrusted"));
const rollover=await read(canonical+"companion/new-chat.js");
assert.ok(rollover.includes('globalThis.location.assign("https://chatgpt.com/")'));
for(const forbidden of ["delete-conversation-confirm-button","delete-chat-menu-item",
 "DELETE_ATTEMPTED","requestDelete(","sessionStorage","chrome.storage","backend-api"])
 assert.ok(!rollover.includes(forbidden),"Helium New Chat cannot perform "+forbidden);
assert.ok(toolbar.includes("Previous chat stays"));
const toolbarCss=await read(canonical+"companion/toolbar.css");
assert.ok(toolbarCss.includes(".lp-new-chat"));
assert.ok(toolbarCss.includes(".lp-metric"));
assert.ok(toolbarCss.includes(".lp-brand svg"));
assert.ok(!toolbarCss.includes(".lp-settings-icon"));

const statusSource=await read(canonical+"companion/status-resolver.js");
assert.ok(statusSource.includes('status("limit","Limit hit"'));
assert.ok(statusSource.includes('status("error","Error","error"'));
assert.ok(toolbar.includes("P.resolve({"));
assert.ok(toolbar.includes("bar.dataset.statusKind=chosen.id"));
assert.ok(!toolbar.includes("window.postMessage("));
assert.ok(toolbar.includes("control.click()"));
const notice=await read(canonical+"companion/limit-notice.js");
assert.ok(notice.includes("observeLatestError,isGenerating,retryControl"));
assert.ok(!visible.includes("Show earlier messages"));
assert.ok(!toolbar.includes("Bookmark"));
console.log("Helium packages one canonical Companion (source-only assertion).");


// Independent Node HMAC fixture for the browser peer. No browser, native
// listener, credentials, registration or actual runtime acceptance implied.
const {createHash,createHmac,webcrypto}=await import("node:crypto");
const {openMetadataPeer,validPairingCode}=await import("../"+canonical+"companion/native-peer.mjs");
const id="a".repeat(32),secret=Buffer.alloc(32,0x17),code=secret.toString("base64url");
assert.equal(code,"FxcXFxcXFxcXFxcXFxcXFxcXFxcXFxcXFxcXFxcXFxc");
assert.equal(code.length,43);
assert.ok(validPairingCode(code));
for(const invalid of ["123456","17".repeat(32),code+"=",code.slice(0,-1)+"B",code.slice(1)," "+code])assert.equal(validPairingCode(invalid),false);
function fakePort({tamperChallenge=false,tamperReceipt=false,provision=false,pairSecret=secret,onProvisioned=()=>{},workspaceCandidate=null,workspaceTarget=null,draftReply=null}={}){
 const listeners=new Set(),disconnects=new Set();
 let phase=0,client,key,host=Buffer.alloc(32,8),out=0,inc=0,targetOffered=false,targetSettled=false;
 const pair=(direction)=>createHmac("sha256",pairSecret)
  .update("lazyprompting-helium-pair-v1\0"+direction+"\0"+id)
  .update(client).update(host).digest();
 const mac=(direction,seq,payload)=>{
  const n=Buffer.alloc(8);n.writeBigUInt64BE(BigInt(seq));
  return createHmac("sha256",key).update("lazyprompting-helium-frame-v1\0"+direction+"\0")
   .update(n).update(payload).digest();
 };
 const signed=value=>{
  const seq=++out,payload=JSON.stringify(value),tag=mac("host-to-client",seq,payload);
  if(tamperReceipt&&seq>1)tag[0]^=1;
  return {seq,payload,mac:Array.from(tag)};
 };
 const emit=value=>queueMicrotask(()=>{for(const f of listeners)f(value)});
 return {
  onMessage:{addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f)},
  onDisconnect:{addListener:f=>disconnects.add(f),removeListener:f=>disconnects.delete(f)},
  disconnect(){for(const f of [...disconnects])f();},
  postMessage(value){
   if(phase===0){
    assert.equal(value.extensionId,id);assert.equal(value.provision,provision);client=Buffer.from(value.clientNonce);
    const proof=pair("host-proof");if(tamperChallenge)proof[0]^=1;
    phase++;emit({hostNonce:Array.from(host),hostProof:Array.from(proof)});return;
   }
   if(phase===1){
    assert.deepEqual(Buffer.from(value),pair("client-proof"));
    key=pair("session-key");
    if(provision)onProvisioned(pair("provision-key"));
    phase++;emit(signed({type:provision?"provisioned":"paired"}));return;
   }
   assert.equal(value.seq,++inc);
   assert.deepEqual(Buffer.from(value.mac),mac("client-to-host",value.seq,value.payload));
   const request=JSON.parse(value.payload);
   if(request.type==="uiHint"){
    assert.deepEqual(Object.keys(request).sort(),["bindingRevision","hint","route","type"]);
    emit(signed(request.bindingRevision===1?
     {type:"status",value:{route:request.route,status:"disconnected",bindingRevision:1,workspaceCandidate:null}}:
     {type:"hintIgnored"}));
    return;
   }
   if(request.type==="draftRead"){
    emit(signed(draftReply??{type:"draftRead",workspaceId:request.workspaceId,status:"EMPTY",draftPrompt:null}));return;
   }
   if(request.type==="workspaceTarget"){
    assert.deepEqual(request,{type:"workspaceTarget"});
    const target=targetOffered?null:workspaceTarget;
    targetOffered=true;
    emit(signed({type:"workspaceTarget",value:target}));return;
   }
   if(request.type==="workspaceResult"){
    assert.equal(request.requestId,workspaceTarget.requestId);
    const result=!targetOffered||targetSettled?"STALE":request.route?"BOUND_METADATA_ONLY":"BLOCKED";
    targetSettled=true;
    emit(signed({type:"workspaceResult",requestId:request.requestId,status:result,
     bindingRevision:result==="BOUND_METADATA_ONLY"?1:null}));return;
   }
   assert.ok(["attach","detach"].includes(request.type));
   if(request.type==="attach")assert.match(request.chatDigest,/^[0-9a-f]{64}$/);
   emit(signed(request.type==="attach"?
    {type:"status",value:{route:request.route,status:"disconnected",bindingRevision:null,workspaceCandidate}}:
    {type:"detached",route:request.route}));
  }
 };
}
const route={tabId:7,documentId:"synthetic-doc",attachId:1},digest="a".repeat(64);
const peer=await openMetadataPeer({port:fakePort(),extensionId:id,code,cryptoImpl:webcrypto});
assert.equal((await peer.attach(route,digest)).value.bindingRevision,null);
assert.equal(await peer.uiHint(route,1,"switch"),true);
assert.equal(await peer.uiHint(route,1,"near-limit"),true);
assert.equal(await peer.uiHint(route,2,"error"),false);
await assert.rejects(peer.uiHint(route,1,"raw warning text"),/HELIUM_HINT_INVALID/);
assert.equal(peer.isOpen(),true);
assert.equal((await peer.detach(route)).type,"detached");
assert.equal(peer.send,undefined);
assert.deepEqual(await peer.draftRead("workspace-01"),{type:"draftRead",workspaceId:"workspace-01",status:"EMPTY",draftPrompt:null});
await assert.rejects(peer.draftRead("workspace-11"),/HELIUM_DRAFT_WORKSPACE_INVALID/);
const fullDraft='"\\\n'.repeat(4000);
const draftReply={type:"draftRead",workspaceId:"workspace-01",status:"PENDING_REVIEW",draftPrompt:fullDraft};
const draftPeer=await openMetadataPeer({port:fakePort({draftReply}),extensionId:id,code,cryptoImpl:webcrypto});
assert.equal((await draftPeer.draftRead("workspace-01")).draftPrompt,fullDraft);
draftPeer.close();
const wrongDraft=await openMetadataPeer({port:fakePort({draftReply}),extensionId:id,code,cryptoImpl:webcrypto});
await assert.rejects(wrongDraft.draftRead("workspace-02"),/HELIUM_ROUTE_RECEIPT/);
assert.equal(wrongDraft.isOpen(),false);
const oversizedDraft=await openMetadataPeer({port:fakePort({draftReply:{...draftReply,draftPrompt:"x".repeat(12001)}}),extensionId:id,code,cryptoImpl:webcrypto});
await assert.rejects(oversizedDraft.draftRead("workspace-01"),/HELIUM_ROUTE_RECEIPT/);
await assert.rejects(peer.attach({...route,workspaceId:"workspace-01"},digest),/HELIUM_ROUTE_UNAVAILABLE/);
peer.close();assert.equal(peer.isOpen(),false);
await assert.rejects(peer.attach(route,digest),/HELIUM_ROUTE_UNAVAILABLE/);
await assert.rejects(openMetadataPeer({port:fakePort({tamperChallenge:true}),extensionId:id,code,cryptoImpl:webcrypto}),/HELIUM_PAIR_HOST_PROOF/);
const bad=await openMetadataPeer({port:fakePort({tamperReceipt:true}),extensionId:id,code,cryptoImpl:webcrypto});
await assert.rejects(bad.attach(route,digest),/HELIUM_SIGNED_PROOF/);
assert.equal(bad.isOpen(),false);

const worker=await read(canonical+"companion/native-worker.mjs");
const session=await read(canonical+"companion/native-session.js");
// Binding requires the same serialized ordinary-chat URL as the native
// bookmark owner, not the broader local monitoring chat ID.
const identity=draftVM(worker.slice(worker.indexOf("const eligible="),worker.indexOf("const senderRoute="))+
 "\n({eligible,chatDigest})",{URL,crypto:webcrypto,TextEncoder,Uint8Array});
const bindingUrl="https://chatgpt.com/c/12345678-abcd-4def-9012-123456789abc";
const upperBindingUrl="https://chatgpt.com/c/12345678-ABCD-4DEF-9012-123456789ABC";
for(const url of [bindingUrl,upperBindingUrl]){
 assert.equal(identity.eligible(url),true,url);
 assert.equal(await identity.chatDigest(url),createHash("sha256").update(url).digest("hex"));
}
for(const url of [bindingUrl+"?",bindingUrl+"#",bindingUrl+"?x=1",bindingUrl+"#h",
 bindingUrl+"?temporary-chat=true",bindingUrl+"/extra",bindingUrl.replace("/c/","/C/"),
 bindingUrl.replace("https:","http:"),bindingUrl.replace("chatgpt.com","chatgpt.com.evil"),
 bindingUrl.replace("chatgpt.com","chatgpt.com:444"),bindingUrl.replace("chatgpt.com","user@chatgpt.com"),
 "https://chatgpt.com/","https://chatgpt.com/c/invalid"]){
 assert.equal(identity.eligible(url),false,url);
}
let watch, finishHint, rejectHint;
const sentHints=[];
const sessionContext={
 location:{href:"https://chatgpt.com/c/00000000-0000-0000-0000-000000000001"},
 __lpCompanionCurrentHint:()=>"limit",
 chrome:{runtime:{id,onMessage:{addListener:f=>{watch=f;}},sendMessage:message=>{
  sentHints.push(message);
  return new Promise((resolve,reject)=>{finishHint=resolve;rejectHint=reject;});
 }}}
};
draftVM(session,sessionContext);
const startWatch={type:"helium.document.watch",revision:4};
watch(startWatch,{id:"other-extension"},()=>{throw Error("foreign sender")});
assert.equal(sentHints.length,0);
watch(startWatch,{id},()=>{});
sessionContext.__lpCompanionReportHint("error");
sessionContext.__lpCompanionReportHint("switch");
assert.equal(sentHints.length,1);
finishHint({status:"ACKNOWLEDGED"});
await new Promise(resolve=>setImmediate(resolve));
assert.deepEqual(sentHints.map(x=>[x.hint,x.revision]),[["limit",4],["switch",4]]);
sessionContext.location.href="https://chatgpt.com/c/00000000-0000-0000-0000-000000000002";
sessionContext.__lpCompanionReportHint("none");
finishHint({status:"ACKNOWLEDGED"});
await new Promise(resolve=>setImmediate(resolve));
assert.equal(sentHints.length,2);
// A new document watch samples its current advisory. Only a positive native
// receipt may suppress a repeated value, and failure alone must not resend.
const flushHints=()=>new Promise(resolve=>setImmediate(resolve));
watch({type:"helium.document.watch",revision:5},{id},()=>{});
assert.equal(sentHints.at(-1).revision,5);
for(const receipt of [{status:"IGNORED"},{status:"ERROR"},undefined,{status:"UNKNOWN"}]){
 const count=sentHints.length;
 finishHint(receipt);
 await flushHints();
 assert.equal(sentHints.length,count);
 sessionContext.__lpCompanionReportHint("limit");
 assert.equal(sentHints.length,count+1);
}
const beforeReject=sentHints.length;
rejectHint(Error("port lost"));
await flushHints();
assert.equal(sentHints.length,beforeReject);
sessionContext.__lpCompanionReportHint("limit");
assert.equal(sentHints.length,beforeReject+1);
finishHint({status:"ACKNOWLEDGED"});
await flushHints();
const acknowledged=sentHints.length;
sessionContext.__lpCompanionReportHint("limit");
assert.equal(sentHints.length,acknowledged);
// If B may have reached the host, the earlier acknowledged A is no
// longer reliable. Publish a pending A from the same watch.
sessionContext.__lpCompanionReportHint("error");
sessionContext.__lpCompanionReportHint("limit");
finishHint({status:"ERROR"});
await flushHints();
assert.deepEqual(sentHints.slice(-2).map(x=>[x.hint,x.revision]),[["error",5],["limit",5]]);
// An old watch's delayed receipt must not drain its pending advisory
// into a replacement watch.
sessionContext.__lpCompanionReportHint("switch");
const finishOld=finishHint;
watch({type:"helium.document.watch",revision:6},{id},()=>{});
const beforeOldReceipt=sentHints.length;
finishOld({status:"ACKNOWLEDGED"});
await flushHints();
assert.equal(sentHints.length,beforeOldReceipt);
finishHint({status:"ACKNOWLEDGED"});
await flushHints();
sessionContext.__lpCompanionReportHint("limit");
assert.equal(sentHints.length,beforeOldReceipt);
assert.equal((worker.match(/runtime\.connectNative\(/g)??[]).length,1);
assert.ok(worker.includes('senderRoute(sender)'));
assert.ok(worker.includes('s.documentLifecycle==="active"'));
assert.ok(worker.includes('s.tab?.incognito===false'));
assert.ok(worker.includes('chrome.tabs.onRemoved.addListener'));
assert.ok(worker.includes('chrome.tabs.onUpdated.addListener'));
assert.ok(!session.includes("connectNative"));
assert.ok(!session.includes("MutationObserver"));
assert.ok(!session.includes("code:"));
assert.ok(!worker.includes("chrome.storage"));
assert.ok(worker.includes("loadInstallationKey"));
assert.ok(worker.includes("void connectForDemand()"));
// Authentication is profile-scoped; it cannot attach or choose a chat.
const activateSource=worker.slice(worker.indexOf("async function activate()"),worker.indexOf("function connectForDemand()"));
assert.ok(activateSource.includes("return status()"));
assert.ok(!activateSource.includes("chrome.tabs.get("));
assert.ok(!activateSource.includes("requestAttach("));
assert.ok(worker.includes('message.type==="helium.connect"'));
// Exercise actual message routing; only the exact extension-owned popup may
// read the host draft. No tab attachment or chat host content script involved.
const handler=worker.slice(worker.indexOf("async function handle(message,sender)"),worker.indexOf("runtime.onMessage.addListener"));
const readScope=runInNewContextForDraft(handler);
async function runDraftRouting(){
 const message={type:"helium.draft.read",workspaceId:"workspace-01"};
 const loaded=await readScope.handle(message,{kind:"popup"});
 assert.equal(loaded.draftPrompt,"review me");
 assert.equal(loaded.connection.status,"PAIRED_METADATA_ONLY");
 await assert.rejects(readScope.handle({...message,extra:true},{kind:"popup"}),/HELIUM_MESSAGE_DENIED/);
 await assert.rejects(readScope.handle(message,{kind:"content"}),/HELIUM_MESSAGE_DENIED/);
 await assert.rejects(readScope.handle({...message,workspaceId:"workspace-11"},{kind:"popup"}),/HELIUM_DRAFT_WORKSPACE_INVALID/);
}
await runDraftRouting();
function runInNewContextForDraft(source){
 return draftVM(`
 const fromWake=()=>false,fromPopup=s=>s.kind==="popup";
 const exact=(v,k)=>Object.keys(v).sort().join(",")===k;
 const peer={isOpen:()=>true,draftRead:async workspaceId=>({type:"draftRead",workspaceId,status:"PENDING_REVIEW",draftPrompt:"review me"})};
 const connectForDemand=async()=>{},queue=fn=>fn(peer);
 const status=()=>({status:"PAIRED_METADATA_ONLY",routes:0});
 ${source}
 ({handle})
 `);
}
assert.ok(worker.includes('message.type==="helium.attach")return requestAttach(message.tabId)'));
const nativeSource=await read("apps/desktop/src-tauri/src/helium_native_message.rs");
assert.ok(nativeSource.includes("timeout(UNBOUND_LINK_TTL, read_pipe_payload"));
const popupSource=await read(canonical+"companion/pairing.mjs");
assert.ok(!popupSource.includes("helium.pair"));
assert.ok(popupSource.includes('type==="helium.end"||type==="helium.connect"'));

// Initial setup derives the same persistent key on independent peers.
// A fresh handshake uses that key without a second code or browser export.
let storedTrust,expectedTrust;
const setupPeer=await openMetadataPeer({port:fakePort({provision:true,onProvisioned:key=>{expectedTrust=key;}}),
 extensionId:id,code,persistTrust:async key=>{storedTrust=key;},cryptoImpl:webcrypto});
assert.equal(storedTrust.extractable,false);
assert.equal(expectedTrust.length,32);
assert.notDeepEqual(expectedTrust,secret);
await assert.rejects(webcrypto.subtle.exportKey("raw",storedTrust));
setupPeer.close();
const reconnectPeer=await openMetadataPeer({port:fakePort({pairSecret:expectedTrust}),extensionId:id,
 credential:storedTrust,cryptoImpl:webcrypto});
assert.equal((await reconnectPeer.attach(route,digest)).value.status,"disconnected");
reconnectPeer.close();
await assert.rejects(openMetadataPeer({port:fakePort(),extensionId:id,credential:storedTrust,cryptoImpl:webcrypto}),/HELIUM_PAIR_HOST_PROOF/);
await assert.rejects(openMetadataPeer({port:fakePort(),extensionId:id,credential:storedTrust,code,cryptoImpl:webcrypto}),/HELIUM_PAIR_INPUT/);
let wrote=false;
await assert.rejects(openMetadataPeer({port:fakePort({provision:true,tamperChallenge:true}),extensionId:id,code,
 persistTrust:async()=>{wrote=true;},cryptoImpl:webcrypto}),/HELIUM_PAIR_HOST_PROOF/);
assert.equal(wrote,false);

// A signed bookmark candidate is advisory, never a usable binding.
const candidatePeer=await openMetadataPeer({port:fakePort({workspaceCandidate:"workspace-03"}),extensionId:id,code,cryptoImpl:webcrypto});
const candidate=await candidatePeer.attach(route,digest);
assert.equal(candidate.value.workspaceCandidate,"workspace-03");
assert.equal(candidate.value.bindingRevision,null);
assert.equal(candidate.value.status,"disconnected");
candidatePeer.close();
const wake=await read(canonical+"companion/wake.mjs");
assert.ok(wake.includes('type:"helium.wake"'));
assert.ok(!wake.includes("setInterval"));
assert.ok(worker.includes('fromWake(sender)'));
assert.ok(worker.includes('crypto.subtle.digest("SHA-256"'));
assert.ok(nativeSource.includes('BROWSER_ACTIVATION_REQUESTED'));

// Host-selected target and result reuse the authenticated sequence; no
// workspace self-assignment and no provider execution authority.
const selectedPeer=await openMetadataPeer({port:fakePort({
 workspaceTarget:{requestId:7,chatDigest:digest},workspaceCandidate:"workspace-03"
}),extensionId:id,code,cryptoImpl:webcrypto});
assert.deepEqual(await selectedPeer.workspaceTarget(),{requestId:7,chatDigest:digest});
await selectedPeer.attach(route,digest);
const binding=await selectedPeer.workspaceResult(7,route,null);
assert.equal(binding.status,"BOUND_METADATA_ONLY");
assert.equal(binding.bindingRevision,1);
const stale=await selectedPeer.workspaceResult(7,null,"AMBIGUOUS_TABS");
assert.equal(stale.status,"STALE");assert.equal(stale.bindingRevision,null);
assert.equal(await selectedPeer.workspaceTarget(),null);
await assert.rejects(selectedPeer.workspaceResult(7,route,"NO_MATCHING_TAB"),/HELIUM_SELECTION_INVALID/);
selectedPeer.close();
const ambiguousPeer=await openMetadataPeer({port:fakePort({workspaceTarget:{requestId:8,chatDigest:digest}}),extensionId:id,code,cryptoImpl:webcrypto});
assert.deepEqual(await ambiguousPeer.workspaceTarget(),{requestId:8,chatDigest:digest});
assert.equal((await ambiguousPeer.workspaceResult(8,null,"AMBIGUOUS_TABS")).status,"BLOCKED");
ambiguousPeer.close();
assert.ok(worker.includes('chrome.tabs.query({url:"https://chatgpt.com/c/*"})'));
assert.ok(worker.includes('if(match)return {failure:"AMBIGUOUS_TABS"}'));
assert.ok(worker.includes('requestAttach(id,target.chatDigest)'));
assert.ok(worker.includes('entry.digest!==target.chatDigest'));
assert.ok(!worker.includes("chrome.tabs.create("));
assert.ok(nativeSource.includes("SELECTION_TTL"));

// Exercise the actual worker cancellation functions with isolated deferred
// connection/selection operations. This is not a Chrome or native test.
const {runInNewContext}=await import("node:vm");
// Preserve capacity-before-ambiguity, unique exact selection, and the
// loading/pending-URL hold. Stop scanning metadata at the 65th eligible tab.
let selectionTabs=[],eligibilityChecks=0,digestChecks=0;
const matchingTabFixture=runInNewContext(
 worker.slice(worker.indexOf("async function matchingTab("),worker.indexOf("async function selectWorkspace("))+
 "\nmatchingTab",{
 chrome:{tabs:{query:async()=>selectionTabs}},
 eligible:url=>{eligibilityChecks++;return typeof url==="string";},
 chatDigest:async url=>{digestChecks++;return url;}
 });
const tab=(id,url="target",status="complete")=>({id,url,status,incognito:false});
selectionTabs=Array.from({length:80},(_,i)=>tab(i));
assert.equal((await matchingTabFixture("target")).failure,"TAB_CAPACITY");
assert.equal(eligibilityChecks,65);
assert.equal(digestChecks,0);
selectionTabs=[tab(1),tab(2),tab(3,"different")];
assert.equal((await matchingTabFixture("target")).failure,"AMBIGUOUS_TABS");
assert.equal(digestChecks,2);
selectionTabs=[tab(1,"different"),tab(2)];
assert.equal((await matchingTabFixture("target")).tab.id,2);
selectionTabs=[tab(2,"target","loading")];
assert.equal((await matchingTabFixture("target")).failure,"ATTACHMENT_UNAVAILABLE");
selectionTabs=[{...tab(2),pendingUrl:"other"}];
assert.equal((await matchingTabFixture("target")).failure,"ATTACHMENT_UNAVAILABLE");
selectionTabs=[{...tab(2),incognito:true}];
assert.equal((await matchingTabFixture("target")).failure,"NO_MATCHING_TAB");

// Exercise the actual selection owner with a deferred signed queue and
// receipt. Simulated invalidation represents the existing tab-event path;
// native detach and browser event delivery still need runtime acceptance.
const selectionLifecycleSource=`
 const route={tabId:1,documentId:"doc",attachId:1};
 const calls=[],watches=[];
 let finishQueue,finishReceipt,finishWatch,rejectWatch;
 const owner={isOpen:()=>true,workspaceTarget:async()=>({requestId:1,chatDigest:"digest"}),
  workspaceResult:(id,route,failure)=>{
   calls.push({id,route,failure});
   return new Promise(resolve=>{finishReceipt=resolve;});
  }};
 let peer=owner;
 const entry={route,owner,digest:"digest",cancelled:false};
 const entries=new Map([[1,entry]]);
 const queue=fn=>finishQueue===undefined?
  (finishQueue=null,fn(owner)):new Promise((resolve,reject)=>{
   finishQueue=()=>{Promise.resolve().then(()=>fn(owner)).then(resolve,reject);};
  });
 const matchingTab=async()=>({tab:{id:1}});
 const requestAttach=()=>{throw Error("UNEXPECTED_ATTACH");};
 const invalidate=id=>{entry.cancelled=true;entries.delete(id);};
 const status=()=>({status:"PAIRED_METADATA_ONLY"});
 const requestDocument=(...args)=>{
  watches.push(args);
  return new Promise((resolve,reject)=>{finishWatch=resolve;rejectWatch=reject;});
 };
 ${worker.slice(worker.indexOf("async function selectWorkspace("),worker.indexOf("function selectForDemand()"))}
 ({start:()=>selectWorkspace(owner),invalidate:()=>invalidate(1),replace:()=>{peer={isOpen:()=>true};},
  queued:()=>typeof finishQueue==="function",dispatch:()=>finishQueue(),
  received:()=>typeof finishReceipt==="function",finish:result=>finishReceipt(result),
  calls:()=>calls,watches:()=>watches,finishWatch:value=>finishWatch(value),
  rejectWatch:()=>rejectWatch(Error("document missing")),hasRoute:()=>entries.has(1),
  revokeRevision:()=>{entry.bindingRevision=null;}})

`;
const flushSelection=()=>new Promise(resolve=>setImmediate(resolve));
for(const mode of ["before-dispatch","after-dispatch","peer-replaced","current",
 "watch-rejected","watch-false","watch-revision-revoked","watch-route-revoked","watch-peer-replaced"]){
 const lifecycle=runInNewContext(selectionLifecycleSource);
 const pending=lifecycle.start();
 const outcome=Promise.allSettled([pending]);
 await flushSelection();
 assert.equal(lifecycle.queued(),true);
 if(mode==="before-dispatch")lifecycle.invalidate();
 lifecycle.dispatch();
 await flushSelection();
 assert.equal(lifecycle.received(),true);
 assert.equal(lifecycle.calls().length,1);
 if(mode==="before-dispatch"){
  assert.equal(lifecycle.calls()[0].route,null);
  assert.equal(lifecycle.calls()[0].failure,"ATTACHMENT_UNAVAILABLE");
  lifecycle.finish({status:"BLOCKED",bindingRevision:null});
 }else{
  assert.equal(lifecycle.calls()[0].route.documentId,"doc");
  if(mode==="after-dispatch")lifecycle.invalidate();
  if(mode==="peer-replaced")lifecycle.replace();
  lifecycle.finish({status:"BOUND_METADATA_ONLY",bindingRevision:2});
 }
 const watchExpected=mode==="current"||mode.startsWith("watch-");
 await flushSelection();
 assert.equal(lifecycle.watches().length,watchExpected?1:0);
 if(watchExpected){
  const [tabId,message,options,timeoutCode]=lifecycle.watches()[0];
  assert.equal(tabId,1);
  assert.equal(message.type,"helium.document.watch");
  assert.equal(message.revision,2);
  assert.equal(options.documentId,"doc");
  assert.equal(timeoutCode,"HELIUM_WATCH_TIMEOUT");
  if(mode==="watch-route-revoked")lifecycle.invalidate();
  if(mode==="watch-peer-replaced")lifecycle.replace();
  if(mode==="watch-revision-revoked")lifecycle.revokeRevision();
  if(mode==="watch-rejected")lifecycle.rejectWatch();
  else lifecycle.finishWatch(mode!=="watch-false");
 }
 const [settled]=await outcome;
 if(mode==="peer-replaced"||mode==="watch-peer-replaced")assert.equal(settled.status,"rejected");
 else{
  assert.equal(settled.status,"fulfilled");
  const expected=mode==="current"?"BOUND_METADATA_ONLY":
   ["after-dispatch","watch-route-revoked"].includes(mode)?"STALE":"BLOCKED";
  assert.equal(settled.value.selection,expected);
 }
 if(["watch-rejected","watch-false","watch-revision-revoked","watch-route-revoked"].includes(mode))
  assert.equal(lifecycle.hasRoute(),false);
 if(mode==="current")assert.equal(lifecycle.hasRoute(),true);
}

// The actual worker handler must not forward a late native acknowledgement
// or clear a newer binding after a document, revision or peer changes.
const hintLifecycleSource=`
 const route={tabId:1,documentId:"doc",attachId:1};
 let open=true,finishHint;
 const owner={isOpen:()=>open,uiHint:()=>new Promise(resolve=>{finishHint=resolve;})};
 let peer=owner;
 const entry={route,owner,digest:"digest",bindingRevision:1,cancelled:false};
 const entries=new Map([[1,entry]]);
 const fromWake=()=>false,fromPopup=()=>false,senderRoute=()=>true;
 const exact=(v,keys)=>Object.keys(v).sort().join(",")===keys;
 const chatDigest=async()=>"digest";
 const queue=fn=>fn(owner);
 ${worker.slice(worker.indexOf("async function handle("),worker.indexOf("runtime.onMessage.addListener("))}
 ({start:()=>handle({type:"helium.document.hint",revision:1,hint:"switch"},
   {tab:{id:1},documentId:"doc",url:"exact"}),
  finish:accepted=>finishHint(accepted),ready:()=>typeof finishHint==="function",
  change:mode=>{
   if(mode==="detached"){entry.cancelled=true;entries.delete(1);}
   if(mode==="replacement route")entries.set(1,{...entry,bindingRevision:2});
   if(mode==="replacement peer")peer={isOpen:()=>true};
   if(mode==="new revision")entry.bindingRevision=2;
   if(mode==="closed")open=false;
  },
  revision:()=>entries.get(1)?.bindingRevision})
`;
for(const mode of ["current","detached","replacement route","replacement peer","new revision","closed"]){
 for(const accepted of [true,false]){
  const fixture=runInNewContext(hintLifecycleSource);
  const pending=fixture.start();
  await flushSelection();
  assert.equal(fixture.ready(),true);
  fixture.change(mode);
  fixture.finish(accepted);
  assert.equal((await pending).status,mode==="current"&&accepted?"ACKNOWLEDGED":"IGNORED",mode);
  const expected=mode==="current"&&!accepted?null:
   mode==="detached"?undefined:["replacement route","new revision"].includes(mode)?2:1;
  assert.equal(fixture.revision(),expected,mode);
 }
}

// Cancellation after permission resolution but before key loading must
// not start file/crypto work or a native connection.
let permissionReply,keyReads=0,portsOpened=0;
const cancelledActivation=runInNewContext(`
 let peer=null,attempt=null;
 const chrome={permissions:{contains:()=>new Promise(resolve=>{permissionReply(resolve);})}};
 const loadInstallationKey=async()=>{keyRead();throw Error("UNEXPECTED_KEY_READ");};
 const runtime={connectNative:()=>{portOpened();throw Error("UNEXPECTED_PORT");}};
 const close=()=>{attempt=null;};
 ${worker.slice(worker.indexOf("async function activate()"),worker.indexOf("// Coalesce a wake page"))}
 ({activate,cancel:()=>{attempt=null;}})
`,{permissionReply:resolve=>{permissionReply=resolve;},keyRead:()=>{keyReads++;},portOpened:()=>{portsOpened++;}});
const cancelledBeforeKey=cancelledActivation.activate();
cancelledActivation.cancel();
permissionReply(true);
await assert.rejects(cancelledBeforeKey,/HELIUM_PAIR_CANCELLED/);
assert.equal(keyReads,0);
assert.equal(portsOpened,0);
const readInstallKey=runInNewContext(
 worker.slice(worker.indexOf("async function loadInstallationKey"),worker.indexOf("async function activate()"))+
 "\nloadInstallationKey",
 {runtime:{getURL:path=>path},crypto:webcrypto,Uint8Array,fetch:async path=>{
  assert.equal(path,"companion/native-install-key.bin");
  return {ok:true,arrayBuffer:async()=>Uint8Array.from(installBytes).buffer};
 }}
);
let installBytes=secret;
const installKey=await readInstallKey();
assert.equal(installKey.extractable,false);
const installedPeer=await openMetadataPeer({port:fakePort(),extensionId:id,
 credential:installKey,cryptoImpl:webcrypto});
assert.equal(installedPeer.isOpen(),true);
installedPeer.close();
installBytes=new Uint8Array(31);
await assert.rejects(readInstallKey(),/HELIUM_INSTALL_KEY_INVALID/);
const workerCancellation=runInNewContext(`
 let peer=null,attempt=null,connecting=null,selecting=null,trailingSelection=null,nextAttach=0;
 const entries=new Map();
 let starts=0,selected=0,finishConnection,finishSelection;
 const connectForDemand=()=>{starts++;return new Promise(resolve=>{finishConnection=resolve;});};
 const selectWorkspace=()=>{selected++;return new Promise(resolve=>{finishSelection=resolve;});};
 ${worker.slice(worker.indexOf("function close(){"),worker.indexOf("function status(){"))}
 ${worker.slice(worker.indexOf("function selectForDemand(){"),worker.indexOf("// No polling, automatic permission request"))}
 ({select:selectForDemand,close,connect:()=>{peer={isOpen:()=>true,close(){}};finishConnection();},
 finish:()=>finishSelection(),counts:()=>[starts,selected]})
`);
// Disconnect before authentication completes: the old demand cannot select a
// new peer, and its queued follow-up cannot initiate another connection.
const first=workerCancellation.select();
const queued=workerCancellation.select();
const cancelled=Promise.allSettled([first,queued]);
workerCancellation.close();
workerCancellation.connect();
assert.deepEqual((await cancelled).map(x=>x.status),["rejected","rejected"]);
assert.deepEqual(Array.from(workerCancellation.counts()),[1,0]);
// A genuinely new demand can proceed; disconnect while selecting must also
// cancel the queued follow-up, without suppressing later explicit demand.
const fresh=workerCancellation.select();
workerCancellation.connect();
await Promise.resolve();
await Promise.resolve();
assert.deepEqual(Array.from(workerCancellation.counts()),[2,1]);
const trailing=workerCancellation.select();
const trailingCancelled=Promise.allSettled([fresh,trailing]);
workerCancellation.close();
workerCancellation.finish();
assert.deepEqual((await trailingCancelled).map(x=>x.status),["rejected","rejected"]);
assert.deepEqual(Array.from(workerCancellation.counts()),[2,1]);
const finalDemand=workerCancellation.select();
workerCancellation.connect();
await Promise.resolve();
await Promise.resolve();
workerCancellation.finish();
await finalDemand;
assert.deepEqual(Array.from(workerCancellation.counts()),[3,2]);

// A failed attach must leave Disconnect available for a paired link.
const popupElements=new Map(),popupCalls=[],copied=[];
let permissionRequests=0,permissionGranted=false;
const popupSandbox={document:{getElementById:id=>{
 if(!popupElements.has(id))popupElements.set(id,{hidden:id==="draft-text"||id==="draft-copy",
  value:"",handlers:{},addEventListener(name,handler){this.handlers[name]=handler;}});
 return popupElements.get(id);
}},chrome:{runtime:{id,sendMessage:async message=>{
 popupCalls.push(message.type);
 return message.type==="helium.draft.read"?
  {type:"draftRead",workspaceId:message.workspaceId,status:"PENDING_REVIEW",draftPrompt:"Review me",connection:{status:"PAIRED_METADATA_ONLY",routes:0}}:
  {status:"DISCONNECTED",routes:0};
}},permissions:{request:async request=>{
  assert.equal(request.permissions[0],"nativeMessaging");
  permissionRequests++;
  return permissionGranted;
 }}},navigator:{clipboard:{writeText:async text=>{copied.push(text);}}}};
const popup=runInNewContext(popupSource+"\n({render,action})",popupSandbox);
await Promise.resolve();
await Promise.resolve();
popup.render({status:"PAIRED_METADATA_ONLY",routes:1,operationFailed:true});
assert.equal(popupElements.get("end").hidden,false);
assert.match(popupElements.get("status").textContent,/Operation failed/);
popup.render({status:"DISCONNECTED",routes:0,operationFailed:true});
assert.equal(popupElements.get("end").hidden,true);
popupElements.get("connect").handlers.click({isTrusted:false});
assert.equal(permissionRequests,0);
await popup.action("helium.connect");
assert.equal(permissionRequests,1);
assert.ok(!popupCalls.includes("helium.connect"));
permissionGranted=true;
await popup.action("helium.connect");
assert.equal(permissionRequests,2);
assert.ok(popupCalls.includes("helium.connect"));
const picker=popupElements.get("draft-workspace"),load=popupElements.get("draft-load");
const preview=popupElements.get("draft-text"),copy=popupElements.get("draft-copy");
picker.value="workspace-01";picker.handlers.change();
await load.handlers.click({isTrusted:false});
assert.equal(popupCalls.filter(type=>type==="helium.draft.read").length,0);
await load.handlers.click({isTrusted:true});
assert.equal(preview.value,"Review me");
assert.equal(preview.hidden,false);
assert.equal(popupElements.get("end").hidden,false);
assert.equal(copied.length,0);
await copy.handlers.click({isTrusted:false});
assert.equal(copied.length,0);
await copy.handlers.click({isTrusted:true});
assert.deepEqual(copied,["Review me"]);
picker.value="workspace-02";picker.handlers.change();
assert.equal(preview.value,"");
assert.equal(preview.hidden,true);

// Retain failed wake selections for operator diagnosis.
for(const selection of ["BLOCKED","STALE","BOUND_METADATA_ONLY"]){
 let removed=0;
 const output={};
 const href="chrome-extension://"+id+"/companion/wake.html";
 const context={document:{getElementById:()=>output},location:{href},
  chrome:{runtime:{sendMessage:async()=>({status:"PAIRED_METADATA_ONLY",selection})},
   tabs:{getCurrent:async()=>({id:1,url:href,windowId:1}),query:async()=>[{id:2}],
    get:async()=>({url:href}),remove:async()=>{removed++;}}}};
 await runInNewContext("(async()=>{"+wake+"})()",context);
 assert.equal(removed,selection==="BOUND_METADATA_ONLY"?1:0);
 assert.match(output.textContent,selection==="STALE"?/expired/:selection==="BLOCKED"?/blocked/:/bound/);
}

// The shared document request deadline must cover both attach and watch,
// including a missing response. Use fake timers, no real wait.
const documentRequestSource=worker.slice(worker.indexOf("async function requestDocument("),worker.indexOf("async function requestAttach("));
let expireDocument,documentTimerClears=0,documentReply;
const documentRequest=draftVM(documentRequestSource+"\nrequestDocument",{
 chrome:{tabs:{sendMessage:()=>new Promise(resolve=>{documentReply=resolve;})}},
 setTimeout:(fn,delay)=>{assert.equal(delay,10000);expireDocument=fn;return 1;},
 clearTimeout:timer=>{assert.equal(timer,1);documentTimerClears++;}
});
for(const code of ["HELIUM_ATTACH_TIMEOUT","HELIUM_WATCH_TIMEOUT"]){
 const pending=documentRequest(1,{}, {},code);
 const rejected=assert.rejects(pending,new RegExp(code));
 expireDocument();
 await rejected;
}
const successfulDocument=documentRequest(1,{},{},"HELIUM_WATCH_TIMEOUT");
documentReply(true);
assert.equal(await successfulDocument,true);
assert.equal(documentTimerClears,3);

// Manual attachment pins the observed URL and rejects an unsettled tab.
const attachSource=worker.slice(worker.indexOf("async function requestDocument("),worker.indexOf("// Authenticate the single profile link"));
const manualAttach=runInNewContext(`
 const entries=new Map(),peer={isOpen:()=>true},MAX=10;
 const eligible=()=>true,chatDigest=async url=>url,crypto={randomUUID:()=>"token"};
 const status=()=>({status:"PAIRED_METADATA_ONLY"}),invalidate=id=>entries.delete(id),close=()=>{};
 const chrome={tabs:{get:async()=>tab,sendMessage:async id=>{
  const entry=entries.get(id);observed=entry.expectedDigest;entry.route={tabId:id};
  return {status:"PAIRED_METADATA_ONLY"};
 }}};
 let observed=null,tab={url:"exact-url",incognito:false,status:"complete"};
 ${attachSource}
 ({requestAttach,observed:()=>observed,setTab:value=>{tab=value;}})
`,{setTimeout,clearTimeout});
await manualAttach.requestAttach(1);
assert.equal(manualAttach.observed(),"exact-url");
manualAttach.setTab({url:"other-url",incognito:false,status:"loading"});
await assert.rejects(manualAttach.requestAttach(2),/HELIUM_TAB_NOT_ELIGIBLE/);
