// Helium only. One native port; reconnect on explicit demand/eligible browser events.
import {openMetadataPeer} from "./native-peer.mjs";
const HOST="com.openitstudios.lazyprompting";
const MAX=10;
const runtime=chrome.runtime;
let peer=null,attempt=null,serial=Promise.resolve(),nextAttach=0;
let connecting=null,selecting=null,trailingSelection=null;
const entries=new Map();
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join(",")===keys;
const popup=runtime.getURL("companion/pairing.html");
const wake=runtime.getURL("companion/wake.html");
const fromWake=s=>s?.id===runtime.id&&s.url===wake&&s.frameId===0&&s.documentLifecycle==="active"&&
 s.tab?.incognito===false&&Number.isInteger(s.tab.id);
const fromPopup=s=>s?.id===runtime.id&&s.url===popup&&!s.tab&&!s.incognito;
const eligible=url=>{
 try{
  // Match the native bookmark's exact serialized URL, including the
  // absence of empty query/fragment delimiters. Do not normalize chat IDs.
  return /^https:\/\/chatgpt\.com\/c\/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(new URL(url).href);
 }catch{return false;}
};
async function chatDigest(url){
 const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(new URL(url).href));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
const senderRoute=s=>s?.id===runtime.id&&s.frameId===0&&s.origin==="https://chatgpt.com"&&
 s.documentLifecycle==="active"&&s.tab?.incognito===false&&Number.isInteger(s.tab.id)&&
 typeof s.documentId==="string"&&/^[A-Za-z0-9-]{1,128}$/.test(s.documentId)&&eligible(s.url);
function close(){
 const old=peer;peer=null;
 const pending=attempt;attempt=null;
 // Pending demand belongs to the closed link, not a future connection.
 connecting=null;selecting=null;trailingSelection=null;
 for(const entry of entries.values())entry.cancelled=true;
 entries.clear();nextAttach=0;
 old?.close();
 try{pending?.disconnect()}catch{}
}
function status(){
 return {status:peer?.isOpen()?"PAIRED_METADATA_ONLY":attempt?"PAIRING":"DISCONNECTED",
  routes:Array.from(entries.values()).filter(entry=>entry.route&&!entry.cancelled).length};
}
function queue(fn){
 const owner=peer;
 const run=serial.then(async()=>{
  if(!owner||peer!==owner||!owner.isOpen())throw Error("HELIUM_LINK_CLOSED");
  return fn(owner);
 });
 serial=run.catch(()=>{if(peer===owner)close();});
 return run;
}
function invalidate(tabId){
 const entry=entries.get(tabId);
 if(!entry)return;
 entry.cancelled=true;
 entries.delete(tabId);
 if(entry.route){
  void queue(owner=>owner.detach(entry.route)).then(()=>{
   if(entries.size===0&&peer===entry.owner&&!selecting)close();
  }).catch(()=>{});
 }else if(entries.size===0&&!entry.attaching&&!selecting){
  close();
 }
}
async function attachFromDocument(message,sender){
 if(!senderRoute(sender))throw Error("HELIUM_SENDER");
 const entry=entries.get(sender.tab.id);
 if(!entry||entry.cancelled||entry.token!==message.token||entry.attaching||entry.route||
    entry.owner!==peer)throw Error("HELIUM_ATTACH_NOT_REQUESTED");
 entry.attaching=true;
 return queue(async owner=>{
  if(entry.cancelled)throw Error("HELIUM_STALE_DOCUMENT");
  const route={tabId:sender.tab.id,documentId:sender.documentId,attachId:++nextAttach};
  // Browser-supplied exact document URL, never page text or a model argument.
  const digest=await chatDigest(sender.url);
  if(entry.expectedDigest&&entry.expectedDigest!==digest)throw Error("HELIUM_STALE_DOCUMENT");
  if(entry.cancelled||entries.get(route.tabId)!==entry||peer!==owner)throw Error("HELIUM_STALE_DOCUMENT");
  const reply=await owner.attach(route,digest);
  if(entry.cancelled||entries.get(route.tabId)!==entry){
   await owner.detach(route);
   if(entries.size===0&&peer===owner&&!selecting)close();
   return {status:"DISCONNECTED"};
  }
  entry.route=route;entry.digest=digest;
  return {status:"PAIRED_METADATA_ONLY",workspaceCandidate:reply.value.workspaceCandidate};
 });
}
// Both document requests are bounded by the same existing attach deadline.
async function requestDocument(tabId,message,options,timeoutCode){
 let timer;
 try{
  return await Promise.race([
   chrome.tabs.sendMessage(tabId,message,options),
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(timeoutCode)),10000);})
  ]);
 }finally{clearTimeout(timer);}
}
async function requestAttach(tabId,expectedDigest=null){
 const owner=peer;
 if(!owner?.isOpen()||!Number.isInteger(tabId)||tabId<0)throw Error("HELIUM_LINK_UNAVAILABLE");
 if(entries.has(tabId))throw Error("HELIUM_TAB_ALREADY_REQUESTED");
 if(entries.size>=MAX)throw Error("HELIUM_ROUTE_CAPACITY");
 const tab=await chrome.tabs.get(tabId);
 if(peer!==owner||!owner.isOpen()||tab.incognito!==false||!eligible(tab.url)||
    tab.status!=="complete"||tab.pendingUrl||entries.has(tabId)||entries.size>=MAX)throw Error("HELIUM_TAB_NOT_ELIGIBLE");
 // Manual attachment also pins the exact URL observed before the request.
 const digest=await chatDigest(tab.url);
 if(expectedDigest&&digest!==expectedDigest)throw Error("HELIUM_STALE_DOCUMENT");
 if(peer!==owner||!owner.isOpen()||entries.has(tabId)||entries.size>=MAX)throw Error("HELIUM_STALE_DOCUMENT");
 const entry={owner,token:crypto.randomUUID(),route:null,digest:null,expectedDigest:digest,attaching:false,cancelled:false};
 entries.set(tabId,entry);
 try{
  const result=await requestDocument(tabId,{type:"helium.document.request",token:entry.token},
   {frameId:0},"HELIUM_ATTACH_TIMEOUT");
  if(result?.status!=="PAIRED_METADATA_ONLY"||entries.get(tabId)!==entry||!entry.route)
   throw Error("HELIUM_ATTACH_FAILED");
  return {...status(),workspaceCandidate:result.workspaceCandidate??null};
 }catch(error){
  if(entries.get(tabId)===entry)invalidate(tabId);
  if(peer===owner&&entries.size===0&&!selecting)close();
  throw error;
 }
}
// Authenticate the single profile link independently of any chat tab.
// A route is requested separately; pairing never chooses a workspace.
async function loadInstallationKey(){
 const response=await fetch(runtime.getURL("companion/native-install-key.bin"));
 if(!response.ok)throw Error("HELIUM_INSTALL_KEY_UNAVAILABLE");
 const bytes=new Uint8Array(await response.arrayBuffer());
 try{
  if(bytes.length!==32)throw Error("HELIUM_INSTALL_KEY_INVALID");
  return await crypto.subtle.importKey("raw",bytes,{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
 }finally{bytes.fill(0);}
}

async function activate(){
 if(peer?.isOpen()||attempt)throw Error("HELIUM_ALREADY_PAIRED");
 const reservation={disconnect(){}};
 let own=reservation,connected=null;
 attempt=reservation;
 try{
  if(!await chrome.permissions.contains({permissions:["nativeMessaging"]}))
   throw Error("HELIUM_PAIR_UNAVAILABLE");
  if(attempt!==reservation)throw Error("HELIUM_PAIR_CANCELLED");
  const credential=await loadInstallationKey();
  if(attempt!==reservation)throw Error("HELIUM_PAIR_CANCELLED");
  const port=runtime.connectNative(HOST);
  attempt=port;own=port;
  port.onDisconnect.addListener(()=>{
   void runtime.lastError;
   if(attempt===port||(connected!==null&&peer===connected))close();
  });
  connected=await openMetadataPeer({port,extensionId:runtime.id,credential});
  if(attempt!==port||!connected.isOpen()){connected.close();throw Error("HELIUM_PAIR_CANCELLED");}
  peer=connected;attempt=null;serial=Promise.resolve();
  return status();
 }catch(error){
  if(attempt===own||(connected!==null&&peer===connected))close();
  throw error;
 }
}
// Coalesce a wake page and a simultaneous ordinary browser event.
function connectForDemand(){
 if(peer?.isOpen())return Promise.resolve(status());
 if(connecting)return connecting;
 if(attempt)return Promise.reject(Error("HELIUM_LINK_BUSY"));
 const run=activate();
 connecting=run;
 void run.finally(()=>{if(connecting===run)connecting=null;}).catch(()=>{});
 return run;
}

// Only the host can select the digest. Query current browser metadata,
// not page content. Never open, navigate or choose a duplicate chat.
async function matchingTab(digest){
 const tabs=await chrome.tabs.query({url:"https://chatgpt.com/c/*"});
 const eligibleTabs=[];
 for(const tab of tabs){
  if(tab.incognito!==false||!Number.isInteger(tab.id)||!eligible(tab.url))continue;
  if(eligibleTabs.length===64)return {failure:"TAB_CAPACITY"};
  eligibleTabs.push(tab);
 }
 let match=null;
 for(const tab of eligibleTabs){
  if(await chatDigest(tab.url)!==digest)continue;
  if(match)return {failure:"AMBIGUOUS_TABS"};
  match=tab;
 }
 if(!match)return {failure:"NO_MATCHING_TAB"};
 return match.status==="complete"&&!match.pendingUrl?{tab:match}:{failure:"ATTACHMENT_UNAVAILABLE"};
}

async function selectWorkspace(owner){
 const target=await queue(p=>p.workspaceTarget());
 if(!target)return status();
 let route=null,failure=null,created=null;
 try{
  const match=await matchingTab(target.chatDigest);
  failure=match.failure??null;
  if(!failure){
   if(peer!==owner||!owner.isOpen())throw Error("HELIUM_LINK_CLOSED");
   const id=match.tab.id;
   const existing=entries.get(id);
   if(!existing){
    await requestAttach(id,target.chatDigest);
    created=entries.get(id);
   }
   // Recheck after attach/async work, including same-document navigation.
   const current=await matchingTab(target.chatDigest);
   const entry=entries.get(id);
   if(current.failure){failure=current.failure;}
   else if(current.tab.id!==id||!entry?.route||entry.digest!==target.chatDigest||
      entry.cancelled||entry.owner!==owner||peer!==owner){
    failure="ATTACHMENT_UNAVAILABLE";
   }else route=entry.route;
  }
 }catch{failure="ATTACHMENT_UNAVAILABLE";}
 if(peer!==owner||!owner.isOpen())throw Error("HELIUM_LINK_CLOSED");
 // Navigation can invalidate the route while this result waits in the
 // signed queue. Never offer a revoked route or report its late receipt
 // as a current binding. Invalidation owns the existing detach path.
 const currentRoute=()=>{
  const entry=route&&entries.get(route.tabId);
  return entry?.route===route&&entry?.owner===owner&&!entry.cancelled&&peer===owner&&owner.isOpen();
 };
 const result=await queue(p=>{
  if(route&&!currentRoute()){
   route=null;failure="ATTACHMENT_UNAVAILABLE";
  }
  return p.workspaceResult(target.requestId,route,failure);
 });
 if(peer!==owner||!owner.isOpen())throw Error("HELIUM_LINK_CLOSED");
 if(result.status==="BOUND_METADATA_ONLY"){
  if(!route||!currentRoute())return {...status(),selection:"STALE"};
  const entry=entries.get(route.tabId);
  entry.bindingRevision=result.bindingRevision;
  // A native binding receipt precedes document monitoring. Require the
  // exact document's watch acknowledgement before returning wake success.
  const watched=await requestDocument(route.tabId,{type:"helium.document.watch",revision:result.bindingRevision},
   {documentId:route.documentId},"HELIUM_WATCH_TIMEOUT").catch(()=>false);
  if(peer!==owner||!owner.isOpen())throw Error("HELIUM_LINK_CLOSED");
  if(!currentRoute())return {...status(),selection:"STALE"};
  if(entry.bindingRevision!==result.bindingRevision||watched!==true){
   // Retire only this current route; a later host demand can attach again.
   invalidate(route.tabId);
   return {...status(),selection:"BLOCKED"};
  }
 }
 if(result.status!=="BOUND_METADATA_ONLY"&&created?.route&&
    entries.get(created.route.tabId)===created)invalidate(created.route.tabId);
 return {...status(),selection:result.status};
}

function selectForDemand(){
 if(selecting){
  if(trailingSelection)return trailingSelection;
  const queued=selecting.catch(()=>{}).then(()=>{
   if(trailingSelection!==queued)throw Error("HELIUM_LINK_CLOSED");
   trailingSelection=null;
   return selectForDemand();
  });
  trailingSelection=queued;
  return queued;
 }
 const run=connectForDemand().then(async()=>{
  if(selecting!==run||!peer?.isOpen())throw Error("HELIUM_LINK_CLOSED");
  const result=await selectWorkspace(peer);
  if(selecting!==run)throw Error("HELIUM_LINK_CLOSED");
  return result;
 });
 selecting=run;
 void run.finally(()=>{if(selecting===run)selecting=null;}).catch(()=>{});
 return run;
}

// No polling, automatic permission request, arbitrary URL or prompt send.
// The fixed extension-owned wake page asks for a host-selected target.
async function handle(message,sender){
 if(fromWake(sender)&&exact(message,"type")&&message.type==="helium.wake"){
  return selectForDemand();
 }
 if(fromPopup(sender)){
  if(exact(message,"type")&&message.type==="helium.status")return status();
  if(exact(message,"type")&&message.type==="helium.end"){close();return status();}
  if(exact(message,"type")&&message.type==="helium.connect")return connectForDemand();
  if(exact(message,"type,workspaceId")&&message.type==="helium.draft.read"){
   if(typeof message.workspaceId!=="string"||!/^workspace-(0[1-9]|10)$/.test(message.workspaceId)||message.workspaceId.length!==12)
    throw Error("HELIUM_DRAFT_WORKSPACE_INVALID");
   await connectForDemand();
   const owner=peer;
   const draft=await queue(p=>p.draftRead(message.workspaceId));
   if(peer!==owner||!owner?.isOpen())throw Error("HELIUM_LINK_CLOSED");
   return {...draft,connection:status()};
  }
  if(exact(message,"tabId,type")&&message.type==="helium.attach")return requestAttach(message.tabId);
  if(exact(message,"tabId,type")&&message.type==="helium.detach"){invalidate(message.tabId);return status();}
 }else if(exact(message,"hint,revision,type")&&message.type==="helium.document.hint"){
  if(!senderRoute(sender)||!["none","error","limit","possible-usage","possible-chat","near-limit","switch"].includes(message.hint))
   throw Error("HELIUM_HINT_INVALID");
  const entry=entries.get(sender.tab.id),route=entry?.route;
  if(!route||route.documentId!==sender.documentId||entry.bindingRevision!==message.revision||
     await chatDigest(sender.url)!==entry.digest)return {status:"IGNORED"};
  // A navigation/disconnect may have invalidated this route during hashing.
  // Do not enqueue an obsolete advisory on the replacement peer.
  if(entry.cancelled||entries.get(route.tabId)!==entry||entry.owner!==peer||
     entry.bindingRevision!==message.revision)return {status:"IGNORED"};
  return queue(async owner=>{
   if(entry.cancelled||entries.get(route.tabId)!==entry||entry.owner!==owner||
      entry.bindingRevision!==message.revision)return {status:"IGNORED"};
   const accepted=await owner.uiHint(route,message.revision,message.hint);
   // A signed acknowledgement belongs to the original live route, not
   // a replacement document, binding revision or reconnected peer.
   if(peer!==owner||!owner.isOpen()||entry.cancelled||
      entries.get(route.tabId)!==entry||entry.owner!==owner||
      entry.bindingRevision!==message.revision)return {status:"IGNORED"};
   if(!accepted)entry.bindingRevision=null;
   return {status:accepted?"ACKNOWLEDGED":"IGNORED"};
  });
 }else if(exact(message,"token,type")&&message.type==="helium.document.attach"&&typeof message.token==="string"){
  return attachFromDocument(message,sender);
 }
 throw Error("HELIUM_MESSAGE_DENIED");
}
runtime.onMessage.addListener((message,sender,respond)=>{
 void handle(message,sender).then(respond,()=>respond(fromPopup(sender)?
  {...status(),operationFailed:true}:{status:"ERROR"}));
 return true;
});
chrome.tabs.onRemoved.addListener(invalidate);
chrome.tabs.onReplaced.addListener((_added,removed)=>invalidate(removed));
chrome.tabs.onUpdated.addListener((id,change,tab)=>{
 // Loading or URL change invalidates the prior exact document, including SPA.
 if(change.status==="loading"||Object.hasOwn(change,"url"))invalidate(id);
 if(!peer?.isOpen()&&!attempt&&(change.status==="complete"||(Object.hasOwn(change,"url")&&tab?.status==="complete"))&&tab?.incognito===false&&eligible(tab.url))
  void connectForDemand().catch(()=>{});
});
chrome.permissions.onRemoved.addListener(p=>{
 if(p.permissions?.includes("nativeMessaging"))close();
});
