/* Original LazyPrompting Companion utilities. Structural navigation only.
 * No ChatGPT API, fetch interception, response text, cookies, or credentials. */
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
      'main [data-testid^="conversation-turn-"]',
      'main [data-testid="conversation-turn"]',
      'main section[data-turn]',
      'main article[data-turn]'
    ]){
      const nodes=root.querySelectorAll(selector);
      if(nodes.length)return limit===Infinity?Array.from(nodes):Array.from(nodes).slice(-limit);
    }
    return [];
  };
  const turnMarker=(el)=>el?.getAttribute?.("data-testid")||
    el?.getAttribute?.("data-turn")||null;
  const OWNED="#lp-companion";
  const TURN='[data-testid^="conversation-turn-"],[data-testid="conversation-turn"],section[data-turn],article[data-turn]';
  const SIGNAL='#chatgpt-usage-overlay,[role="alert"],[role="alertdialog"],[data-sonner-toast],[data-testid="conversation-turn-error"],[data-testid="response-error"]';
  function mutationKind(records){
    let signal=false;
    for(const record of records){
      const target=record.target?.nodeType===1?record.target:record.target?.parentElement;
      if(!target?.closest||target.closest(OWNED))continue;
      if(target.closest(SIGNAL)){signal=true;continue;}
      if(record.type!=="childList"){
        if(record.type==="attributes"&&record.attributeName==="data-testid"&&target.matches(TURN))return "structure";
        if(record.type==="attributes"&&(record.attributeName==="data-theme"||target.matches("button")))signal=true;
        continue;
      }
      const nodes=[...record.addedNodes,...record.removedNodes].filter(n=>n.nodeType===1&&!n.matches(OWNED));
      if(!target.closest(TURN)&&nodes.some(n=>n.matches(TURN)||n.querySelector(TURN)))return "structure";
      if(nodes.some(n=>n.matches(SIGNAL)||n.querySelector(SIGNAL)))signal=true;
      if(!target.closest(TURN)&&nodes.length)signal=true;
    }
    return signal?"signal":null;
  }
  globalThis.__lpCompanionCore=Object.freeze({safeChatId,turns,turnMarker,mutationKind});
})();
