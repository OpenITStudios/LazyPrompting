// One extension-owned activation page. No polling, key transfer or chat access.
const status=document.getElementById("status");
try{
 const result=await chrome.runtime.sendMessage({type:"helium.wake"});
 status.textContent=result?.selection==="BOUND_METADATA_ONLY"?
  "Workspace bound locally (metadata only).":result?.selection==="BLOCKED"?
  "Workspace attachment blocked.":result?.selection==="STALE"?
  "Workspace attachment expired or was superseded.":result?.status==="PAIRED_METADATA_ONLY"?
  "Connected locally (metadata only).":result?.status==="PAIRING"?
  "Connection in progress.":"Connection unavailable. Check LazyPrompting.";
 // Close only this exact extension page, and only if another tab exists
 // in its window. Never close the last tab or any ChatGPT page.
 if(result?.status==="PAIRED_METADATA_ONLY"&&
    (result.selection===undefined||result.selection==="BOUND_METADATA_ONLY")){
  const own=await chrome.tabs.getCurrent();
  if(own?.id!==undefined&&own.url===location.href&&
     (await chrome.tabs.query({windowId:own.windowId})).some(tab=>tab.id!==own.id)){
   const current=await chrome.tabs.get(own.id);
   if(current.url===location.href)await chrome.tabs.remove(own.id);
  }
 }
}catch{status.textContent="Connection unavailable. Check LazyPrompting.";}
