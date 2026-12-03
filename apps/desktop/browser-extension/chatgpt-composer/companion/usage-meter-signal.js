/* Local mounted-text estimate. Legacy asset filename retained for native packaging.
 * Only Text.length is counted; no transcript, private API, layout read or persistence.
 * The approximation is not the model's context window or a usage-limit signal. */
(() => {
  "use strict";
  if(globalThis.__lpCompanionContext)return;
  const C=globalThis.__lpCompanionCore;
  if(!C)return;
  const MAX_TEXT_NODES=100_000;
  function estimate(doc,turns,previousTurn=null){
    // SPA navigation may change the URL before the old conversation unmounts.
    if(!turns.length||turns.includes(previousTurn))return null;
    let chars=0,nodes=0;
    for(const turn of turns){
      for(const message of turn.querySelectorAll(C.MESSAGE)){
        if(message.parentElement?.closest(C.MESSAGE))continue;
        // SHOW_TEXT: no concatenation or read of actual message contents.
        const walker=doc.createTreeWalker(message,4);
        for(let node=walker.nextNode();node;node=walker.nextNode()){
          if(++nodes>MAX_TEXT_NODES)return null;
          chars+=node.length;
        }
      }
    }
    return chars>0?Math.ceil(chars/4):null;
  }
  function format(n){
    if(!Number.isSafeInteger(n)||n<1)return "—";
    if(n>=1_000_000)return "~"+(n/1_000_000).toFixed(1).replace(/\.0$/,"")+"M";
    if(n>=1_000)return "~"+(n/1_000).toFixed(1).replace(/\.0$/,"")+"K";
    return "~"+n.toLocaleString("en-US");
  }
  globalThis.__lpCompanionContext=Object.freeze({estimate,format});
})();
