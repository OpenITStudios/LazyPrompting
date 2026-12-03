const $=id=>document.getElementById(id);
$("extension-id").textContent=chrome.runtime.id;
const code=$("code");
const status=$("status");
const buttons=["pair","attach","detach","end"].map($);
let busy=false;
const call=message=>chrome.runtime.sendMessage(message);
function render(result){
 status.textContent=result?.status==="PAIRED_METADATA_ONLY"?
  "Paired (metadata only) — "+result.routes+" attached tab(s)":
  result?.status==="PAIRING"?"Pairing…":
  result?.status==="DISCONNECTED"?"Disconnected":"Connection failed. Check registration and desktop pairing.";
}
async function action(type,pairCode=null){
 if(busy)return;
 busy=true;buttons.forEach(b=>b.disabled=true);
 try{
  if(type==="helium.pair"){
   if(!/^[0-9a-f]{64}$/.test(pairCode??""))throw Error("Invalid code");
   if(!await chrome.permissions.request({permissions:["nativeMessaging"]}))throw Error("Permission denied");
  }
  if(type==="helium.end"){render(await call({type}));return;}
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  if(!Number.isInteger(tab?.id)||tab.incognito)throw Error("No regular tab");
  render(await call(type==="helium.pair"?{type,tabId:tab.id,code:pairCode}:{type,tabId:tab.id}));
 }catch{render({status:"ERROR"});}
 finally{pairCode=null;busy=false;buttons.forEach(b=>b.disabled=false);}
}
$("pair-form").addEventListener("submit",event=>{
 event.preventDefault();const value=code.value.trim();code.value="";void action("helium.pair",value);
});
$("attach").addEventListener("click",()=>void action("helium.attach"));
$("detach").addEventListener("click",()=>void action("helium.detach"));
$("end").addEventListener("click",()=>void action("helium.end"));
void call({type:"helium.status"}).then(render,()=>render({status:"ERROR"}));
