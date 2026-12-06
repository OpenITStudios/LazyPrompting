// The toolbar calls this in the extension's isolated world on a status transition.
let hintWatch=null;
globalThis.__lpCompanionReportHint=hint=>{
 if(hint==="newchat-error")hint="none";
 if(!hintWatch||location.href!==hintWatch.url||
    !["none","error","limit","possible-usage","possible-chat","near-limit","switch"].includes(hint))return;
 const watch=hintWatch;
 if(watch.sending){watch.pending=hint;return;}
 if(hint===watch.last)return;
 watch.sending=true;
 chrome.runtime.sendMessage({type:"helium.document.hint",revision:watch.revision,hint})
  // A fulfilled message is not necessarily a native acknowledgement.
  // Unknown delivery invalidates the deduplication cache, not the route.
  .then(reply=>{watch.last=reply?.status==="ACKNOWLEDGED"?hint:null;},
   ()=>{watch.last=null;})
  .finally(()=>{
   watch.sending=false;
   const pending=watch.pending;
   watch.pending=null;
   if(hintWatch===watch&&pending!==null)globalThis.__lpCompanionReportHint(pending);
  });
};
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
 if(sender.id!==chrome.runtime.id||sender.tab)return;
 if(message?.type==="helium.document.watch"&&Object.keys(message).sort().join(",")==="revision,type"&&
    Number.isSafeInteger(message.revision)&&message.revision>0){
  hintWatch={revision:message.revision,url:location.href,last:null,pending:null,sending:false};
  globalThis.__lpCompanionReportHint(globalThis.__lpCompanionCurrentHint?.());
  respond(true);
  return;
 }
 if(message?.type!=="helium.document.request"||
    Object.keys(message).sort().join(",")!=="token,type"||
    typeof message.token!=="string"||!/^[-a-f0-9]{36}$/.test(message.token))return;
 chrome.runtime.sendMessage({type:"helium.document.attach",token:message.token})
  .then(respond,()=>respond({status:"ERROR"}));
 return true;
});
