/* Original LazyPrompting Extension utilities. Structural navigation only.
 * No provider API, fetch interception, response text, cookies, or credentials. */
(() => {
  "use strict";
  if (globalThis.__lpCompanionCore) return;
  const CHAT=/^\/c\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
  const safeChatId=(url)=>{
    try{
      const u=new URL(url);
      if(u.protocol!=="https:"||u.hostname!=="chatgpt.com"||u.username||
         u.password||u.port||[...u.searchParams.keys()].some(k=>
          /^temporary[-_]?chat$/i.test(k)))return null;
      return CHAT.exec(u.pathname)?.[1]?.toLowerCase()??null;
    }catch{return null;}
  };
  const turns=(root,max=500)=>{
    if(!root?.querySelectorAll)return [];
    // Only mounted DOM, NOT the entire chat. Choose the newest loaded
    // turns so navigation and compact mode never mistake the first 500
    // for the latest 500 in a very long conversation.
    const limit=max===Infinity?Infinity:Number.isSafeInteger(max)?Math.max(1,Math.min(3001,max)):500;
    for(const selector of [
      'main [data-testid^="conversation-turn-"]:not([data-testid="conversation-turn-error"])',
      'main [data-testid="conversation-turn"]',
      'main section[data-turn]',
      'main article[data-turn]'
    ]){
      const nodes=root.querySelectorAll(selector);
      if(nodes.length)return limit===Infinity?Array.from(nodes):Array.from({length:Math.min(limit,nodes.length)},(_,i)=>nodes[nodes.length-Math.min(limit,nodes.length)+i]);
    }
    return [];
  };
  const turnMarker=(el)=>el?.getAttribute?.("data-testid")||
    el?.getAttribute?.("data-turn")||null;
  const OWNED="#lp-companion";
  const TURN='[data-testid^="conversation-turn-"]:not([data-testid="conversation-turn-error"]),[data-testid="conversation-turn"],section[data-turn],article[data-turn]';
  const METER="#chatgpt-usage-overlay";
  const METER_TOKEN='.cgum-tokens,.cgum-summary .cgum-mini[title^="This chat:"]';
  const METER_VALUE=METER_TOKEN+',.cgum-hit';
  const SIGNAL='[role="alert"],[role="alertdialog"],[data-sonner-toast],[data-testid="conversation-turn-error"],[data-testid="response-error"],button[data-testid="stop-button"],button[data-testid*="retry"],button[data-testid*="regenerate"],button[aria-label="Stop generating"],button[aria-label="Stop response"],button[aria-label="Retry"],button[aria-label="Regenerate"],button[aria-label="Regenerate response"],button[aria-label="Try again"],button[aria-label="Coba lagi"],button[aria-label="Buat ulang"],button[aria-label="Stop"]';
  const TEXT_SIGNAL=METER+","+SIGNAL;
  const STRUCTURE=1,METER_CHANGE=2,STATUS=4,UI=8,ALL=15,METER_VALUE_CHANGE=16;
  function mutationKind(records){
    let flags=0;
    for(const record of records){
      if(flags===(ALL|METER_VALUE_CHANGE))break;
      const target=record.target?.nodeType===1?record.target:record.target?.parentElement;
      if(!target?.closest)continue;
      // Ordinary streamed text needs just one combined signal lookup.
      if(record.type==="characterData"&&!target.closest(TEXT_SIGNAL))continue;
      if(target.closest(OWNED))continue;
      if(target.closest(METER)){
        // Removal invalidates the cache but does not establish a new chat value.
        const scalar=target.closest(METER_VALUE);
        const token=scalar?.matches(METER_TOKEN);
        if(record.type==="characterData"||record.type==="attributes"){
          if(scalar||record.attributeName==="title"&&target.matches(".cgum-mini")){
            flags|=METER_CHANGE;
            if(token&&(record.type==="characterData"||record.attributeName==="title"&&record.oldValue!==target.getAttribute("title")))flags|=METER_VALUE_CHANGE;
          }
        }else if(record.type==="childList"){
          if(scalar)flags|=METER_CHANGE;
          for(const node of record.addedNodes??[]){
            if(!(flags&METER_CHANGE)&&(scalar||node.nodeType===1&&(node.matches(METER_VALUE)||node.querySelector(METER_VALUE))))flags|=METER_CHANGE;
            if(!(flags&METER_VALUE_CHANGE)&&(token||node.nodeType===1&&(node.matches(METER_TOKEN)||node.querySelector(METER_TOKEN))))flags|=METER_VALUE_CHANGE;
            if((flags&(METER_CHANGE|METER_VALUE_CHANGE))===(METER_CHANGE|METER_VALUE_CHANGE))break;
          }
          if(!(flags&METER_CHANGE))for(const node of record.removedNodes??[]){
            if(node.nodeType===1&&(node.matches(METER_VALUE)||node.querySelector(METER_VALUE))){
              flags|=METER_CHANGE;break;
            }
          }
        }
        continue;
      }
      if(target.closest(SIGNAL)){flags|=STATUS;continue;}
      if(record.type==="characterData")continue;
      if(record.type==="attributes"){
        if(record.attributeName==="data-turn"||record.attributeName==="data-testid"&&(target.matches(TURN)||record.oldValue?.startsWith("conversation-turn")&&record.oldValue!=="conversation-turn-error"))flags|=STRUCTURE;
        else if(record.attributeName==="role"||record.attributeName==="data-sonner-toast"||
          record.attributeName==="data-testid"&&/^(?:conversation-turn-error|response-error)$/.test(record.oldValue??"")||
          record.attributeName==="aria-disabled"||record.attributeName==="inert")flags|=STATUS;
        else if(record.attributeName==="data-theme")flags|=UI;
        else if(target.matches("button")&&["data-testid","aria-label","disabled"].includes(record.attributeName))flags|=STATUS;
        continue;
      }
      const insideTurn=Boolean(target.closest(TURN));
      for(const nodes of [record.addedNodes,record.removedNodes]){
        for(const node of nodes??[]){
          if(node.nodeType!==1)continue;
          if(node.matches(OWNED)){if(nodes===record.removedNodes)flags|=UI;continue;}
          // A batch needs each dirty category only once. New meter-value
          // evidence is independent of invalidation by removal.
          if(!(flags&UI)&&!insideTurn&&nodes===record.removedNodes&&node.querySelector(OWNED))flags|=UI;
          if(!(flags&STRUCTURE)&&!insideTurn&&(node.matches(TURN)||node.querySelector(TURN)))flags|=STRUCTURE;
          if(!insideTurn&&(!(flags&METER_CHANGE)||nodes===record.addedNodes&&!(flags&METER_VALUE_CHANGE))){
            const meter=node.matches(METER)?node:node.querySelector(METER);
            if(meter){
              flags|=METER_CHANGE;
              if(nodes===record.addedNodes&&!(flags&METER_VALUE_CHANGE)&&meter.querySelector(METER_TOKEN))flags|=METER_VALUE_CHANGE;
            }
          }
          if(!(flags&STATUS)&&(node.matches(SIGNAL)||node.querySelector(SIGNAL)))flags|=STATUS;
          if(!(flags&UI)&&!insideTurn&&(node.matches('#prompt-textarea,form,[data-testid="composer-text-input"]')||node.querySelector('#prompt-textarea,form,[data-testid="composer-text-input"]')))flags|=UI;
        }
      }
    }
    return flags;
  }
  globalThis.__lpCompanionCore=Object.freeze({safeChatId,turns,turnMarker,mutationKind,STRUCTURE,METER_CHANGE,METER_VALUE_CHANGE,STATUS,UI,ALL});
})();
