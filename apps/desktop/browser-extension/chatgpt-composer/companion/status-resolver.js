/* One pure status decision for both Helium and WebView2.
 * No DOM, ChatGPT transport, timers, extra UI or message contents.
 */
(() => {
  "use strict";
  if(globalThis.__lpCompanionStatusResolver)return;
  const NONE=Object.freeze({id:"none",label:"",level:"",title:"",retry:false});
  const status=(id,label,level,title,retry=false)=>({id,label,level,title,retry});
  function resolve({
    meterLimit=false,responseError=false,notice=null,retryAvailable=false,
    tokens=null,
    newChatUnavailable=false
  }={}){
    // Explicit source order: confirmed limit > response error >
    // possible limit > context thresholds > normal.
    if(meterLimit===true)
      return status("limit","Limit hit","limit",
        "Limit hit reported by the separate Usage Meter; confirm in ChatGPT.");
    if(responseError===true||notice==="RESPONSE_ERROR_POSSIBLE")
      return status("error","Error","error",
        "ChatGPT response error. Retry uses the original Regenerate control.",
        retryAvailable===true&&notice!=="USAGE_CAP_POSSIBLE"&&notice!=="CHAT_LENGTH_POSSIBLE");
    if(notice==="USAGE_CAP_POSSIBLE")
      return status("possible-usage","Possible limit","advisory",
        "Unverified usage-limit notice. Check the ChatGPT page.");
    if(notice==="CHAT_LENGTH_POSSIBLE")
      return status("possible-chat","Possible limit","advisory",
        "Unverified chat-length notice. Check the ChatGPT page.");
    // Action failure uses this same slot; never overwrite its DOM directly.
    if(newChatUnavailable===true)
      return status("newchat-error","New Chat unavailable","advisory",
        "New Chat could not start. The current chat remains unchanged.");
    if(Number.isSafeInteger(tokens)&&tokens>=4_000_000)
      return status("switch","Switch chat","switch",
        "Planning warning from estimated tokens, not an official hard limit.");
    return NONE;
  }
  globalThis.__lpCompanionStatusResolver=Object.freeze({resolve});
})();

