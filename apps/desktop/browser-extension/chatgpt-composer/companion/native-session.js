// No page observer, page message bridge, credentials or chat data.
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
 if(sender.id!==chrome.runtime.id||sender.tab||message?.type!=="helium.document.request"||
    Object.keys(message).sort().join(",")!=="token,type"||
    typeof message.token!=="string"||!/^[-a-f0-9]{36}$/.test(message.token))return;
 chrome.runtime.sendMessage({type:"helium.document.attach",token:message.token})
  .then(respond,()=>respond({status:"ERROR"}));
 return true;
});
