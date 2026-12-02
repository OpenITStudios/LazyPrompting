/* Strict recent history: CSS owns visibility for verified sibling turns.
 * Never delete or reparent ChatGPT DOM. Unknown structures stay visible. */
(() => {
  "use strict";
  if(globalThis.__lpHistoryVisibility)return;
  const CLASS="lp-history-hidden", OWNER="lp-verified-history";
  const KEEP=6;
  const TURN=':is(article,section)[data-turn="user"],:is(article,section)[data-turn="assistant"]';
  const NATIVE=Boolean(globalThis.CSS?.supports?.('selector(:nth-last-child(7 of article))'));
  let parent=null;
  function reset(doc){
    parent?.classList.remove(OWNER);parent=null;
    for(const el of doc.querySelectorAll("."+CLASS))el.classList.remove(CLASS);
  }
  function releaseDetached(){
    if(parent&&!parent.isConnected){parent.classList.remove(OWNER);parent=null;}
  }
  function apply(doc,{all=[]}={}){
    releaseDetached();
    const owner=all[0]?.parentElement;
    const native=owner&&NATIVE&&
      all.every(el=>el.parentElement===owner&&el.matches(TURN))&&
      owner.querySelectorAll(":scope > :is(article,section)[data-turn]").length===all.length;
    if(native){
      if(parent!==owner){reset(doc);parent=owner;owner.classList.add(OWNER);}
      return {status:"ACTIVE"};
    }
    if(parent)reset(doc);
    // Fallback for recognized structural turns without the sibling contract.
    const cutoff=Math.max(0,all.length-KEEP);
    const old=new Set(all.slice(0,cutoff));
    for(const el of doc.querySelectorAll("."+CLASS))if(!old.has(el))el.classList.remove(CLASS);
    for(const el of old)if(!el.classList.contains(CLASS))el.classList.add(CLASS);
    return {status:cutoff?"ACTIVE":"ALL"};
  }
  globalThis.__lpHistoryVisibility=Object.freeze({CLASS,apply,reset,releaseDetached});
})();
