// Helium only. One native port; reconnect on explicit demand/eligible browser events.
import {openMetadataPeer,validPairingCode,validTrustKey} from "./native-peer.mjs";
import {loadTrust,saveTrust} from "./native-trust.mjs";
const HOST="com.openitstudios.lazyprompting";
const MAX=10;
const runtime=chrome.runtime;
let peer=null,attempt=null,serial=Promise.resolve(),nextAttach=0;
const entries=new Map();
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join(",")===keys;
const popup=runtime.getURL("companion/pairing.html");
const fromPopup=s=>s?.id===runtime.id&&s.url===popup&&!s.tab&&!s.incognito;
const eligible=url=>{
 try{
  const u=new URL(url);
  return u.origin==="https://chatgpt.com"&&/^\/c\/[A-Za-z0-9_-]{1,128}\/?$/.test(u.pathname)&&!u.search&&!u.hash;
 }catch{return false;}
};
const senderRoute=s=>s?.id===runtime.id&&s.frameId===0&&s.origin==="https://chatgpt.com"&&
 s.documentLifecycle==="active"&&s.tab?.incognito===false&&Number.isInteger(s.tab.id)&&
 typeof s.documentId==="string"&&/^[A-Za-z0-9-]{1,128}$/.test(s.documentId)&&eligible(s.url);
function close(){
 const old=peer;peer=null;
 const pending=attempt;attempt=null;
 for(const entry of entries.values())entry.cancelled=true;
 entries.clear();nextAttach=0;
 old?.close();
 try{pending?.disconnect()}catch{}
}
function status(){
 return {status:peer?.isOpen()?"PAIRED_METADATA_ONLY":attempt?"PAIRING":"DISCONNECTED",routes:entries.size};
}
function queue(entry,fn){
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
  void queue(entry,owner=>owner.detach(entry.route)).then(()=>{
   if(entries.size===0&&peer===entry.owner)close();
  }).catch(()=>{});
 }else if(entries.size===0&&!entry.attaching){
  close();
 }
}
async function attachFromDocument(message,sender){
 if(!senderRoute(sender))throw Error("HELIUM_SENDER");
 const entry=entries.get(sender.tab.id);
 if(!entry||entry.cancelled||entry.token!==message.token||entry.attaching||entry.route||
    entry.owner!==peer)throw Error("HELIUM_ATTACH_NOT_REQUESTED");
 entry.attaching=true;
 return queue(entry,async owner=>{
  if(entry.cancelled)throw Error("HELIUM_STALE_DOCUMENT");
  const route={tabId:sender.tab.id,documentId:sender.documentId,attachId:++nextAttach};
  await owner.attach(route);
  if(entry.cancelled||entries.get(route.tabId)!==entry){
   await owner.detach(route);
   if(entries.size===0&&peer===owner)close();
   return {status:"DISCONNECTED"};
  }
  entry.route=route;
  return {status:"PAIRED_METADATA_ONLY"};
 });
}
async function requestAttach(tabId){
 const owner=peer;
 if(!owner?.isOpen()||!Number.isInteger(tabId)||tabId<0)throw Error("HELIUM_LINK_UNAVAILABLE");
 if(entries.has(tabId))throw Error("HELIUM_TAB_ALREADY_REQUESTED");
 if(entries.size>=MAX)throw Error("HELIUM_ROUTE_CAPACITY");
 const tab=await chrome.tabs.get(tabId);
 if(peer!==owner||!owner.isOpen()||tab.incognito!==false||!eligible(tab.url)||
    entries.has(tabId)||entries.size>=MAX)throw Error("HELIUM_TAB_NOT_ELIGIBLE");
 const entry={owner,token:crypto.randomUUID(),route:null,attaching:false,cancelled:false};
 entries.set(tabId,entry);
 let timer;
 try{
  const result=await Promise.race([
   chrome.tabs.sendMessage(tabId,{type:"helium.document.request",token:entry.token},{frameId:0}),
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("HELIUM_ATTACH_TIMEOUT")),10000);})
  ]);
  if(result?.status!=="PAIRED_METADATA_ONLY"||entries.get(tabId)!==entry||!entry.route)
   throw Error("HELIUM_ATTACH_FAILED");
  return status();
 }catch(error){
  if(entries.get(tabId)===entry)invalidate(tabId);
  if(peer===owner&&entries.size===0)close();
  throw error;
 }finally{clearTimeout(timer);}
}
// Shared activation path: manual one-time setup, optional manual reconnect,
// or a browser event after MCP has opened the provisioned host listener.
async function activate(tabId,code){
 if(peer?.isOpen()||attempt)throw Error("HELIUM_ALREADY_PAIRED");
 const setup=code!==undefined;
 if(setup&&!validPairingCode(code))throw Error("HELIUM_PAIR_INPUT");
 const reservation={disconnect(){}};
 let own=reservation,connected=null;
 attempt=reservation;
 try{
  const tab=await chrome.tabs.get(tabId);
  if(attempt!==reservation||tab.incognito!==false||!eligible(tab.url)||
     !await chrome.permissions.contains({permissions:["nativeMessaging"]}))
   throw Error("HELIUM_PAIR_UNAVAILABLE");
  const credential=setup?undefined:await loadTrust();
  if(!setup&&!validTrustKey(credential))throw Error("HELIUM_TRUST_NOT_PROVISIONED");
  if(attempt!==reservation)throw Error("HELIUM_PAIR_CANCELLED");
  const port=runtime.connectNative(HOST);
  attempt=port;own=port;
  port.onDisconnect.addListener(()=>{
   void runtime.lastError;
   if(attempt===port||(connected!==null&&peer===connected))close();
  });
  connected=await openMetadataPeer({port,extensionId:runtime.id,code,credential,
   persistTrust:setup?saveTrust:undefined});
  if(attempt!==port||!connected.isOpen()){connected.close();throw Error("HELIUM_PAIR_CANCELLED");}
  peer=connected;attempt=null;serial=Promise.resolve();
  return await requestAttach(tabId);
 }catch(error){
  if(attempt===own||(connected!==null&&peer===connected))close();
  throw error;
 }
}
// No polling, no automatic permission request, no new tab or prompt send.
// Presence is unbound metadata only. An idle browser cannot be awakened by
// this source; an actual eligible document event or optional manual action
// must occur after the host has opened a demand listener.
async function handle(message,sender){
 if(fromPopup(sender)){
  if(exact(message,"type")&&message.type==="helium.status")return status();
  if(exact(message,"type")&&message.type==="helium.end"){close();return status();}
  if(exact(message,"code,tabId,type")&&message.type==="helium.pair")return activate(message.tabId,message.code);
  if(exact(message,"tabId,type")&&message.type==="helium.attach")return peer?.isOpen()?requestAttach(message.tabId):activate(message.tabId);
  if(exact(message,"tabId,type")&&message.type==="helium.detach"){invalidate(message.tabId);return status();}
 }else if(exact(message,"token,type")&&message.type==="helium.document.attach"&&typeof message.token==="string"){
  return attachFromDocument(message,sender);
 }
 throw Error("HELIUM_MESSAGE_DENIED");
}
runtime.onMessage.addListener((message,sender,respond)=>{
 void handle(message,sender).then(respond,()=>respond({status:"ERROR"}));
 return true;
});
chrome.tabs.onRemoved.addListener(invalidate);
chrome.tabs.onReplaced.addListener((_added,removed)=>invalidate(removed));
chrome.tabs.onUpdated.addListener((id,change,tab)=>{
 // Loading or URL change invalidates the prior exact document, including SPA.
 if(change.status==="loading"||Object.hasOwn(change,"url"))invalidate(id);
 if((change.status==="complete"||(Object.hasOwn(change,"url")&&tab?.status==="complete"))&&tab?.incognito===false&&eligible(tab.url)&&!peer?.isOpen()&&!attempt)
  void activate(id).catch(()=>{});
});
chrome.permissions.onRemoved.addListener(p=>{
 if(p.permissions?.includes("nativeMessaging"))close();
});
