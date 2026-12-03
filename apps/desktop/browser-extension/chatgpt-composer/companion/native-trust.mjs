// One extension-origin IndexedDB record; no storage permission, raw key,
// page storage or sync. Non-exportable means Web Crypto API restriction,
// not hardware protection or resistance to same-user malware.
import {validTrustKey} from "./native-peer.mjs";
const DB="lazyprompting-local-metadata";
function open(){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open(DB,1);
  let blocked=false;
  req.onupgradeneeded=()=>req.result.createObjectStore("trust");
  req.onsuccess=()=>{if(blocked)req.result.close();else resolve(req.result);};
  req.onerror=()=>reject(Error("HELIUM_TRUST_UNAVAILABLE"));
  req.onblocked=()=>{blocked=true;reject(Error("HELIUM_TRUST_UNAVAILABLE"));};
 });
}
async function access(write,key){
 const db=await open();
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction("trust",write?"readwrite":"readonly");
  const store=tx.objectStore("trust");
  const req=write?store.put(key,"local"):store.get("local");
  tx.oncomplete=()=>resolve(req.result);
  tx.onabort=tx.onerror=()=>reject(Error("HELIUM_TRUST_UNAVAILABLE"));
 });}finally{db.close();}
}
export async function loadTrust(){
 const key=await access(false);
 if(key===undefined)return undefined;
 if(!validTrustKey(key))throw Error("HELIUM_TRUST_INVALID");
 return key;
}
export async function saveTrust(key){
 if(!validTrustKey(key))throw Error("HELIUM_TRUST_INVALID");
 await access(true,key);
}
