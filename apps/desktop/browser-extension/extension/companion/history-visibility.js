/* Strict recent history: CSS owns visibility for verified sibling turns.
 * Never delete or reparent chat page DOM. Unknown structures stay visible. */
(() => {
  "use strict";
  if(globalThis.__lpHistoryVisibility)return;
  const CLASS="lp-history-hidden", OWNER="lp-verified-history";
  const KEEP=6;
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
    // One direct-child query proves membership and order. Avoid per-turn
    // selector matching and parent traversal on the native path.
    const siblings=owner&&NATIVE?owner.querySelectorAll(":scope > :is(article,section)[data-turn]"):null;
    const native=siblings&&siblings.length===all.length&&all.every((el,i)=>{
      const role=el.getAttribute("data-turn");
      return siblings[i]===el&&(role==="user"||role==="assistant");
    });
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
