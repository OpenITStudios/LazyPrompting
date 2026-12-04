// Authenticated metadata and explicit operator draft-read peer.
// No chrome API, storage, DOM access or background activation in this module.
// The service worker must supply a browser-derived route and an explicitly
// opened native port. The Helium-only worker owns activation.
const encoder=new TextEncoder();
const PAIR="lazyprompting-helium-pair-v1";
const FRAME="lazyprompting-helium-frame-v1";
const MAX_FRAME=4096,MAX_PAYLOAD=2048,DEADLINE=5000;
const MAX_DRAFT_REPLY_FRAME=64*1024,MAX_DRAFT_REPLY_PAYLOAD=32*1024,MAX_DRAFT_BYTES=12000;
const exact=(value,keys)=>value&&typeof value==="object"&&!Array.isArray(value)&&
 Object.keys(value).sort().join(",")===keys;
const bytes32=value=>Array.isArray(value)&&value.length===32&&
 value.every(n=>Number.isInteger(n)&&n>=0&&n<=255);
const concat=(...parts)=>{
 const out=new Uint8Array(parts.reduce((sum,part)=>sum+part.length,0));
 let at=0;for(const part of parts){out.set(part,at);at+=part.length;}
 return out;
};
const pairInput=(direction,id,client,host)=>concat(
 encoder.encode(PAIR+"\0"+direction+"\0"+id),client,host);
const frameInput=(direction,seq,payload)=>{
 const number=new Uint8Array(8);
 new DataView(number.buffer).setBigUint64(0,BigInt(seq),false);
 return concat(encoder.encode(FRAME+"\0"+direction+"\0"),number,encoder.encode(payload));
};
const routeValid=r=>exact(r,"attachId,documentId,tabId")&&
 Number.isInteger(r.tabId)&&r.tabId>=0&&r.tabId<=2147483647&&
 typeof r.documentId==="string"&&/^[A-Za-z0-9-]{1,128}$/.test(r.documentId)&&
 Number.isSafeInteger(r.attachId)&&r.attachId>0;
const sameRoute=(a,b)=>routeValid(a)&&a.tabId===b.tabId&&
 a.documentId===b.documentId&&a.attachId===b.attachId;
const size=value=>encoder.encode(JSON.stringify(value)).length;

// Exactly 32 bytes, canonical unpadded RFC 4648 base64url.
export const validPairingCode=code=>typeof code==="string"&&
 /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(code);
function decodePairingCode(code){
 if(!validPairingCode(code))throw Error("HELIUM_PAIR_INPUT");
 return Uint8Array.from(atob(code.replace(/-/g,"+").replace(/_/g,"/")+"="),c=>c.charCodeAt(0));
}

export function validTrustKey(key){
 return key?.type==="secret"&&key.extractable===false&&key.algorithm?.name==="HMAC"&&
 key.algorithm?.hash?.name==="SHA-256"&&key.algorithm?.length===256&&
 key.usages?.length===2&&key.usages.includes("sign")&&key.usages.includes("verify");
}

export async function openMetadataPeer({port,extensionId,code,credential,persistTrust,cryptoImpl=globalThis.crypto}) {
 if(!port||!/^[a-p]{32}$/.test(extensionId??"")||
    (persistTrust!==undefined&&typeof persistTrust!=="function")||
    !(credential===undefined?validPairingCode(code):code===undefined&&validTrustKey(credential)&&persistTrust===undefined)||!cryptoImpl?.subtle){
  try{port?.disconnect()}catch{}
  throw Error("HELIUM_PAIR_INPUT");
 }
 let closed=false,pending=null,key=null,incoming=0,outgoing=0,busy=false;
 const close=()=>{
  if(closed)return;
  closed=true;key=null;
  if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(Error("HELIUM_LINK_CLOSED"));}
  port.onMessage.removeListener(onMessage);
  port.onDisconnect.removeListener(onDisconnect);
  try{port.disconnect()}catch{}
 };
 const onMessage=message=>{
  if(closed||!pending){close();return;}
  const p=pending;pending=null;clearTimeout(p.timer);
  try{
   if(size(message)>p.responseLimit)throw Error("HELIUM_FRAME_SIZE");
   p.resolve(message);
  }catch(error){p.reject(error);close();}
 };
 const onDisconnect=()=>close();
 port.onMessage.addListener(onMessage);
 port.onDisconnect.addListener(onDisconnect);
 function exchange(value,responseLimit=MAX_FRAME){
  if(closed||pending||size(value)>MAX_FRAME)throw Error("HELIUM_LINK_UNAVAILABLE");
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>close(),DEADLINE);
   pending={resolve,reject,timer,responseLimit};
   try{port.postMessage(value)}catch{close();}
  });
 }
 const importKey=raw=>cryptoImpl.subtle.importKey("raw",raw,
  {name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
 const sign=(secret,data)=>cryptoImpl.subtle.sign("HMAC",secret,data);
 const verify=(secret,mac,data)=>cryptoImpl.subtle.verify("HMAC",secret,new Uint8Array(mac),data);
 async function readSigned(frame,payloadLimit=MAX_PAYLOAD){
  if(closed||!key||!exact(frame,"mac,payload,seq")||!bytes32(frame.mac)||
     !Number.isSafeInteger(frame.seq)||frame.seq!==incoming+1||
     typeof frame.payload!=="string"||!frame.payload||
     encoder.encode(frame.payload).length>payloadLimit||
     !await verify(key,frame.mac,frameInput("host-to-client",frame.seq,frame.payload)))
   throw Error("HELIUM_SIGNED_PROOF");
  if(closed)throw Error("HELIUM_LINK_CLOSED");
  incoming=frame.seq;
  return JSON.parse(frame.payload);
 }
 try{
  let secret=credential;
  if(!secret){
   const raw=decodePairingCode(code);
   code=null;
   try{secret=await importKey(raw)}finally{raw.fill(0)}
  }
  credential=null;
  const client=cryptoImpl.getRandomValues(new Uint8Array(32));
  const challenge=await exchange({extensionId,clientNonce:Array.from(client),provision:!!persistTrust});
  if(!exact(challenge,"hostNonce,hostProof")||!bytes32(challenge.hostNonce)||!bytes32(challenge.hostProof))
   throw Error("HELIUM_PAIR_CHALLENGE");
  const host=new Uint8Array(challenge.hostNonce);
  if(!await verify(secret,challenge.hostProof,pairInput("host-proof",extensionId,client,host)))
   throw Error("HELIUM_PAIR_HOST_PROOF");
  const proof=await sign(secret,pairInput("client-proof",extensionId,client,host));
  const derived=new Uint8Array(await sign(secret,pairInput("session-key",extensionId,client,host)));
  let trust=null;
  if(persistTrust){
   const trustBytes=new Uint8Array(await sign(secret,pairInput("provision-key",extensionId,client,host)));
   try{trust=await importKey(trustBytes)}finally{trustBytes.fill(0)}
  }
  secret=null;
  try{key=await importKey(derived)}finally{derived.fill(0)}
  const paired=await readSigned(await exchange(Array.from(new Uint8Array(proof))));
  if(!exact(paired,"type")||paired.type!==(persistTrust?"provisioned":"paired"))throw Error("HELIUM_PAIR_RECEIPT");
  if(persistTrust){await persistTrust(trust);trust=null;}
  if(closed)throw Error("HELIUM_LINK_CLOSED");
 }catch(error){close();throw error;}

 // Reuse the same authenticated frame exchange for all metadata messages.
 async function signedExchange(request,validate){
  if(closed||busy)throw Error("HELIUM_ROUTE_UNAVAILABLE");
  busy=true;
  try{
   const seq=outgoing+1,payload=JSON.stringify(request);
   if(!Number.isSafeInteger(seq)||encoder.encode(payload).length>MAX_PAYLOAD)
    throw Error("HELIUM_SIGNED_SEQUENCE");
   const mac=Array.from(new Uint8Array(await sign(key,frameInput("client-to-host",seq,payload))));
   if(closed)throw Error("HELIUM_LINK_CLOSED");
   outgoing=seq;
   const draft=request.type==="draftRead";
   const reply=await readSigned(await exchange({seq,payload,mac},draft?MAX_DRAFT_REPLY_FRAME:MAX_FRAME),
    draft?MAX_DRAFT_REPLY_PAYLOAD:MAX_PAYLOAD);
   if(!validate(reply))throw Error("HELIUM_ROUTE_RECEIPT");
   return reply;
  }catch(error){close();throw error;}
  finally{busy=false;}
 }
 async function routeExchange(type,route,chatDigest){
  if(!routeValid(route)||(type==="attach"&&!/^[0-9a-f]{64}$/.test(chatDigest??"")))
   throw Error("HELIUM_ROUTE_UNAVAILABLE");
  const target={tabId:route.tabId,documentId:route.documentId,attachId:route.attachId};
  return signedExchange(type==="attach"?{type,route:target,chatDigest}:{type,route:target},reply=>
   type==="attach"?
    exact(reply,"type,value")&&reply.type==="status"&&
    exact(reply.value,"bindingRevision,route,status,workspaceCandidate")&&sameRoute(reply.value.route,target)&&
    reply.value.status==="disconnected"&&reply.value.bindingRevision===null&&
    (reply.value.workspaceCandidate===null||/^workspace-(0[1-9]|10)$/.test(reply.value.workspaceCandidate)):
    exact(reply,"route,type")&&reply.type==="detached"&&sameRoute(reply.route,target));
 }
 const validId=n=>Number.isSafeInteger(n)&&n>0;
 const failures=["NO_MATCHING_TAB","AMBIGUOUS_TABS","TAB_CAPACITY","ATTACHMENT_UNAVAILABLE"];
 async function workspaceTarget(){
  const reply=await signedExchange({type:"workspaceTarget"},r=>
   exact(r,"type,value")&&r.type==="workspaceTarget"&&(r.value===null||
    (exact(r.value,"chatDigest,requestId")&&validId(r.value.requestId)&&
     typeof r.value.chatDigest==="string"&&/^[0-9a-f]{64}$/.test(r.value.chatDigest))));
  return reply.value;
 }
 async function workspaceResult(requestId,route,failure){
  if(!validId(requestId)||!(routeValid(route)&&failure===null||route===null&&failures.includes(failure)))
   throw Error("HELIUM_SELECTION_INVALID");
  return signedExchange({type:"workspaceResult",requestId,route,failure},r=>
   exact(r,"bindingRevision,requestId,status,type")&&r.type==="workspaceResult"&&r.requestId===requestId&&
   (r.status==="BOUND_METADATA_ONLY"?route!==null&&validId(r.bindingRevision):
    ["BLOCKED","STALE"].includes(r.status)&&r.bindingRevision===null));
 }
 async function draftRead(workspaceId){
  if(typeof workspaceId!=="string"||!/^workspace-(0[1-9]|10)$/.test(workspaceId)||workspaceId.length!==12)
   throw Error("HELIUM_DRAFT_WORKSPACE_INVALID");
  return signedExchange({type:"draftRead",workspaceId},r=>
   exact(r,"draftPrompt,status,type,workspaceId")&&r.type==="draftRead"&&r.workspaceId===workspaceId&&
   (r.status==="PENDING_REVIEW"?typeof r.draftPrompt==="string"&&!!r.draftPrompt.trim()&&
    encoder.encode(r.draftPrompt).length<=MAX_DRAFT_BYTES:
    ["EMPTY","UNAVAILABLE"].includes(r.status)&&r.draftPrompt===null));
 }
 async function uiHint(route,bindingRevision,hint){
  if(!routeValid(route)||!validId(bindingRevision)||
     !["none","error","limit","possible-usage","possible-chat","near-limit","switch"].includes(hint))
   throw Error("HELIUM_HINT_INVALID");
  const reply=await signedExchange({type:"uiHint",route,bindingRevision,hint},r=>
   (exact(r,"type")&&r.type==="hintIgnored")||
   (exact(r,"type,value")&&r.type==="status"&&
    exact(r.value,"bindingRevision,route,status,workspaceCandidate")&&sameRoute(r.value.route,route)&&
    r.value.bindingRevision===bindingRevision&&r.value.status==="disconnected"&&r.value.workspaceCandidate===null));
  return reply.type==="status";
 }
 return Object.freeze({attach:(route,digest)=>routeExchange("attach",route,digest),
  detach:route=>routeExchange("detach",route),workspaceTarget,workspaceResult,draftRead,uiHint,close,isOpen:()=>!closed});
}
