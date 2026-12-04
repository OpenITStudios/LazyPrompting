import {validPairingCode} from "./native-peer.mjs";
const $=id=>document.getElementById(id);
$("extension-id").textContent=chrome.runtime.id;
const code=$("code");
const status=$("status");
const buttons=["pair","connect","attach","detach","end"].map($);
let currentStatus="DISCONNECTED";
function controls(){
 const paired=currentStatus==="PAIRED_METADATA_ONLY",pairing=currentStatus==="PAIRING";
 $("pair-form").hidden=paired||pairing;
 $("connect").hidden=paired||pairing;$("attach").hidden=!paired;$("detach").hidden=!paired;$("end").hidden=!paired&&!pairing;
 buttons.forEach(b=>b.disabled=busy);
}
let busy=false;
const call=message=>chrome.runtime.sendMessage(message);
function render(result){
 currentStatus=result?.status??"ERROR";
 controls();
 status.textContent=result?.status==="PAIRED_METADATA_ONLY"?
  "Paired (metadata only) — "+result.routes+" attached tab(s)"+
   (result.workspaceCandidate?" · Saved bookmark match: "+result.workspaceCandidate:""):
  result?.status==="PAIRING"?"Pairing…":
  result?.status==="DISCONNECTED"?"Disconnected":"Connection unavailable. Check native host demand or setup.";
 if(result?.operationFailed)status.textContent+=" · Operation failed.";
}
async function action(type,pairCode=null){
 if(busy)return;
 busy=true;controls();
 try{
  if(type==="helium.pair"){
   if(!validPairingCode(pairCode))throw Error("Invalid code");
   if(!await chrome.permissions.request({permissions:["nativeMessaging"]}))throw Error("Permission denied");
  }
  if(type==="helium.pair"){render(await call({type,code:pairCode}));return;}
  if(type==="helium.end"||type==="helium.connect"){render(await call({type}));return;}
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  if(!Number.isInteger(tab?.id)||tab.incognito)throw Error("No regular tab");
  render(await call({type,tabId:tab.id}));
 }catch{
  // Local failure is not proof that the existing native link closed.
  try{render({...await call({type:"helium.status"}),operationFailed:true});}
  catch{status.textContent="Operation failed. Connection status unavailable.";}
 }
 finally{pairCode=null;busy=false;controls();}
}
$("pair-form").addEventListener("submit",event=>{
 event.preventDefault();const value=code.value.trim();code.value="";void action("helium.pair",value);
});
$("connect").addEventListener("click",()=>void action("helium.connect"));
$("attach").addEventListener("click",()=>void action("helium.attach"));
$("detach").addEventListener("click",()=>void action("helium.detach"));
$("end").addEventListener("click",()=>void action("helium.end"));
controls();
void call({type:"helium.status"}).then(render,()=>render({status:"ERROR"}));
