/* One Extension UI shared byte-for-byte by Helium and WebView2.
 * The existing original Usage Meter may supply a visible token estimate;
 * without it, Context is unknown. No transcript/endpoint interception. */
(() => {
  "use strict";
  if(globalThis.__lpCompanionActive)return;
  const C=globalThis.__lpCompanionCore;
  const H=globalThis.__lpHistoryVisibility;
  const U=globalThis.__lpCompanionUsageSignal;
  const L=globalThis.__lpCompanionLimit;
  const R=globalThis.__lpCompanionNewChat;
  const P=globalThis.__lpCompanionStatusResolver;
  if(!C||!H||!U||!L||!R||!P)return;
  globalThis.__lpCompanionActive=true;
  let current=null,bar=null,context=null,chats=null,status=null;
  let statusText=null,retryButton=null,lastRetryKey=null,newChatErrorFor=null;
  let scheduled=null,lastScan=0;
  let timerBox=null,timerText=null,timerIcon=null,timerTick=null,startedAt=null,elapsed=null,timerState="idle";
  let latest=null,count=null;
  let dirty=C.ALL,usage=null,pageStatus={};
  let reportedHint=null;
  globalThis.__lpCompanionCurrentHint=()=>current===chatId()?reportedHint:null;
  let cachedHref=null,cachedChat=null,meterPending=false;
  function chatId(){if(cachedHref!==location.href){cachedHref=location.href;cachedChat=C.safeChatId(cachedHref);}return cachedChat;}
  function el(tag,className,text){
    const item=document.createElement(tag);
    if(className)item.className=className;
    if(text!==undefined)item.textContent=text;
    return item;
  }
  function button(label,action,aria){
    const b=el("button","",label);
    b.type="button";
    if(aria)b.setAttribute("aria-label",aria);
    b.addEventListener("click",action);
    return b;
  }
  // Small brand mark from the repository-owned lazyprompting-icon.svg.
  // Inline SVG avoids an extra extension permission or icon asset loader.
  function appIcon(){
    const ns="http://www.w3.org/2000/svg";
    const icon=document.createElementNS(ns,"svg");
    icon.setAttribute("viewBox","235 290 785 680");
    icon.setAttribute("aria-hidden","true");
    icon.setAttribute("focusable","false");
    for(const [fill,data] of [
      ["#F4F7FF","M421 369 L421 812 L667 812 L610 940 L377 940 C302 940 255 891 255 817 L255 484 C255 455 270 435 291 421 L415 369 Q421 366 421 369 Z"],
      ["#27C5F4","M445 461 L497 353 Q520 309 570 309 H675 L598 462 H449 Q442 462 445 461 Z"],
      ["#078CFB","M621 462 L700 309 H823 C921 309 995 385 995 481 V634 C995 739 916 812 810 812 H440 L498 690 H789 C825 690 851 661 851 624 V522 C851 485 825 462 789 462 Z"]
    ]){
      const path=document.createElementNS(ns,"path");
      path.setAttribute("d",data);path.setAttribute("fill",fill);
      icon.append(path);
    }
    for(const d of ["M525 520 L604 577 L525 634","M642 630 H732"]){
      const path=document.createElementNS(ns,"path");
      path.setAttribute("d",d);path.setAttribute("fill","none");
      path.setAttribute("stroke","#fff");path.setAttribute("stroke-width","34");
      path.setAttribute("stroke-linecap","round");path.setAttribute("stroke-linejoin","round");
      icon.append(path);
    }
    const brand=el("span","lp-brand");
    brand.title="LazyPrompting";
    brand.setAttribute("aria-label","LazyPrompting");
    brand.append(icon);
    return brand;
  }
  // Familiar outline icons; no asset loader or dependency.
  function metricIcon(kind){
    const ns="http://www.w3.org/2000/svg";
    const svg=document.createElementNS(ns,"svg");
    svg.setAttribute("viewBox","0 0 24 24");
    svg.setAttribute("aria-hidden","true");
    svg.setAttribute("focusable","false");
    const path=document.createElementNS(ns,"path");
    path.setAttribute("d",{
      layers:"m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5",
      chat:"M20 15a3 3 0 0 1-3 3H9l-5 3V6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3ZM8 8h8M8 12h5",
      clock:"M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
      retry:"M20 10a8 8 0 1 0-2 8M20 4v6h-6"
    }[kind]);
    path.setAttribute("fill","none");path.setAttribute("stroke","currentColor");
    path.setAttribute("stroke-width","1.6");path.setAttribute("stroke-linecap","round");
    path.setAttribute("stroke-linejoin","round");
    svg.append(path);return svg;
  }
  function plusIcon(){
    const ns="http://www.w3.org/2000/svg";
    const svg=document.createElementNS(ns,"svg");
    svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
    const path=document.createElementNS(ns,"path");
    path.setAttribute("d","M12 5v14M5 12h14");
    path.setAttribute("fill","none");path.setAttribute("stroke","currentColor");
    path.setAttribute("stroke-width","2.2");path.setAttribute("stroke-linecap","round");
    svg.append(path);return svg;
  }
  async function newChat(event){
    // One explicit operator/approved-host pointer action. Synthetic page
    // script clicks cannot authorize navigation or native Work rollover.
    if(!event?.isTrusted||!current||
       C.safeChatId(location.href)!==current)return;
    const chatId=current;
    if(!await R.begin(chatId)){
      if(current===chatId){
        newChatErrorFor=chatId;
        refreshStatus();
      }
    }else newChatErrorFor=null;
  }
  function responseErrorPresent(notice){
    return L.observeLatestError(document,latest)||notice?.status==="RESPONSE_ERROR_POSSIBLE";
  }
  function currentRetryKey(){
    return current+"|"+(C.turnMarker(latest)??"latest");
  }
  function retryTarget(){
    if(!current||C.safeChatId(location.href)!==current)return null;
    const notice=L.observe(document);
    if(!latest||C.turns(document,1)[0]!==latest||!responseErrorPresent(notice)||
       ["USAGE_CAP_POSSIBLE","CHAT_LENGTH_POSSIBLE"].includes(notice?.status)||
       notice?.retryBlocked||U.observe(document)?.limit)return null;
    return L.retryControl(document,latest);
  }
  function claimRetry(control){
    const key=currentRetryKey();
    if(!control||lastRetryKey===key)return false;
    lastRetryKey=key;
    if(retryButton)retryButton.disabled=true;
    schedule();
    return true;
  }
  function retryGeneration(event){
    if(!event?.isTrusted)return;
    const control=retryTarget();
    if(!claimRetry(control))return;
    control.click();
  }
  function trackNativeRetry(event){
    if(!event?.isTrusted)return;
    const button=event.target?.closest?.('button');
    if(button&&latest?.contains(button)&&retryTarget()===button)claimRetry(button);
  }
  function cancelTimerTick(){
    if(timerTick!==null){clearTimeout(timerTick);timerTick=null;}
  }
  function updateTimerNumber(){
    const seconds=Math.floor((startedAt===null?elapsed:performance.now()-startedAt)/1000);
    const value=String(Math.floor(seconds/60)).padStart(2,"0")+":"+String(seconds%60).padStart(2,"0");
    if(timerText.firstChild.data!==value)timerText.firstChild.data=value;
  }
  function tickTimer(){
    timerTick=null;
    if(startedAt===null||document.hidden||!bar.isConnected)return;
    updateTimerNumber();
    timerTick=setTimeout(tickTimer,1000);
  }
  function paintTimer(){
    if(!timerBox||document.hidden||!bar.isConnected){cancelTimerTick();return;}
    timerBox.hidden=timerState!=="active";
    if(timerState!=="active"){cancelTimerTick();return;}
    if(timerBox.dataset.state!==timerState){
      timerBox.dataset.state=timerState;
      timerBox.title="Elapsed time since generation detected";
    }
    if(startedAt===null){cancelTimerTick();updateTimerNumber();}
    else if(timerTick===null){updateTimerNumber();timerTick=setTimeout(tickTimer,1000);}
  }
  function resetTimer(){
    cancelTimerTick();startedAt=null;elapsed=null;timerState="idle";
    if(timerBox)timerBox.hidden=true;
  }
  function observeTimer(generating,failed){
    if(generating&&startedAt===null){
      startedAt=performance.now();elapsed=null;timerState="active";paintTimer();
    }else if(!generating&&startedAt!==null){
      elapsed=performance.now()-startedAt;startedAt=null;timerState=failed?"error":"ended";paintTimer();
    }else if(!generating&&failed&&timerState==="ended"){
      timerState="error";paintTimer();
    }
  }
  function build(){
    bar=el("div","lp-companion");
    bar.id="lp-companion";
    bar.setAttribute("role","group");
    bar.setAttribute("aria-label","Extension context monitor");
    const strip=el("div","lp-strip");
    strip.setAttribute("role","group");
    strip.setAttribute("aria-label","LazyPrompting context monitoring");
    const contextMetric=el("span","lp-metric lp-context-metric");
    context=el("strong","lp-context","—");
    context.title="Automatic estimate unavailable. No private provider API is called.";
    contextMetric.append(metricIcon("layers"),el("span","lp-metric-label","Context"),context);
    const chatMetric=el("span","lp-metric lp-chat-metric");
    chats=el("strong","lp-chat-count","—");
    chats.title="Full chat message count cannot be confirmed.";
    chatMetric.append(metricIcon("chat"),el("span","lp-metric-label","Chat"),chats);
    status=el("span","lp-status","");
    status.hidden=true;status.setAttribute("role","group");
    statusText=el("span","lp-status-text","");
    statusText.setAttribute("role","status");
    retryButton=button("Retry",retryGeneration,"Retry failed response");
    retryButton.className="lp-retry";
    retryButton.prepend(metricIcon("retry"));
    retryButton.hidden=true;
    status.append(statusText,retryButton);
    const statusSpacer=el("span","lp-status-spacer");
    statusSpacer.setAttribute("aria-hidden","true");
    const newButton=button("",newChat,"New Chat");
    newButton.className="lp-new-chat";
    newButton.title="Open a new chat. Previous chat stays; use Work for reviewed rollover and cleanup.";
    newButton.append(plusIcon(),el("span","lp-new-chat-label","New Chat"));
    strip.append(appIcon(),el("span","lp-sep"),contextMetric,
      el("span","lp-sep"),chatMetric,statusSpacer,status,newButton);
    timerBox=el("span","lp-response-timer");timerBox.hidden=true;
    timerIcon=metricIcon("clock");timerIcon.setAttribute("class","lp-timer-icon");
    timerText=el("strong","lp-timer-value","00:00");
    timerBox.append(timerIcon,timerText);
    bar.append(strip,timerBox);
  }
  function chatCount(list){
    if(!list.length)return {label:"—",title:"No structural chat turns are currently loaded."};
    const index=n=>{const m=/^conversation-turn-(\d+)$/.exec(n.getAttribute?.("data-testid")??"");return m?Number(m[1]):null;};
    const first=index(list[0]);
    const complete=(first===0||first===1)&&list.every((n,i)=>index(n)===i+first);
    return complete?
      {label:"#"+list.length,title:list.length+" contiguous indexed messages loaded from the start of this chat."}:
      {label:"—",title:list.length+" messages currently loaded, but complete message count is not verified."};
  }
  function refreshStatus(flags=C.ALL){
    if(flags&C.METER_CHANGE){
      const sample=U.observe(document);
      // A limit hint can suppress Retry without unlocking a stale estimate.
      if(!meterPending||(flags&C.METER_VALUE_CHANGE)&&sample?.tokens!=null){
        usage=sample;meterPending=false;
      }else usage=sample?.limit===true?{tokens:null,limit:true}:null;
    }
    if(!bar?.isConnected)return;
    const tokens=usage?.tokens??null;
    if(!document.hidden&&(flags&(C.METER_CHANGE|C.STRUCTURE|C.UI))){
    const tokenText=U.format(tokens);
    if(context.textContent!==tokenText)context.textContent=tokenText;
    const contextTitle=tokens===null?
      "Automatic token estimate unavailable. No chat content is read.":
      "Approximate chat tokens from the separately installed Usage Meter, not the official model context limit.";
    if(context.title!==contextTitle)context.title=contextTitle;
    const countValue=count??chatCount([]);
    if(chats.textContent!==countValue.label)chats.textContent=countValue.label;
    if(chats.title!==countValue.title)chats.title=countValue.title;
    document.documentElement.classList.toggle("lp-companion-has-meter",tokens!==null);
    }
    if(flags&(C.STATUS|C.STRUCTURE)){
      const notice=L.observe(document);
      const responseError=responseErrorPresent(notice);
      const generating=L.isGenerating(document);
      observeTimer(generating,responseError);
      if(!responseError)lastRetryKey=null;
      pageStatus={notice:notice?.status??null,responseError,
        retryAvailable:responseError&&!notice?.retryBlocked&&!generating&&Boolean(L.retryControl(document,latest,generating))};
    }
    const chosen=P.resolve({
      ...pageStatus,meterLimit:usage?.limit===true,tokens,
      retryAvailable:pageStatus.retryAvailable===true&&lastRetryKey!==currentRetryKey(),
      newChatUnavailable:newChatErrorFor===current
    });
    // Stable, bounded UI-only enum for the owned WebView2 readback.
    // Never put chat text, a prompt, authorization, or a host grant here.
    if(bar.dataset.statusKind!==chosen.id)bar.dataset.statusKind=chosen.id;
    if(reportedHint!==chosen.id){
      reportedHint=chosen.id;
      globalThis.__lpCompanionReportHint?.(chosen.id);
    }
    const hidden=chosen.id==="none";
    if(status.hidden!==hidden)status.hidden=hidden;
    const displayLabel=chosen.id==="error"?"Response error":chosen.id==="possible-chat"?"Possible chat limit":chosen.id==="possible-usage"?"Possible usage limit":chosen.label;
    if(statusText.textContent!==displayLabel)statusText.textContent=displayLabel;
    if(status.dataset.level!==chosen.level)status.dataset.level=chosen.level;
    if(status.title!==chosen.title)status.title=chosen.title;
    const showRetry=chosen.retry===true;
    if(retryButton.hidden===showRetry)retryButton.hidden=!showRetry;
    if(retryButton.disabled===showRetry)retryButton.disabled=!showRetry;
    // High estimates are planning advisories, not confirmed chat limits.
    // A response error or generic usage cap does not prove conversation length.
    const metricLevel=Number.isSafeInteger(tokens)&&tokens>=3_600_000?"advisory":"normal";
    if(bar.dataset.metricLevel!==metricLevel)bar.dataset.metricLevel=metricLevel;
  }
  function sync(){
    scheduled=null;lastScan=Date.now();
    let flags=dirty;dirty=0;
    const chat=chatId();
    if(reconcileChat(chat)){syncHistory();flags=C.ALL;}
    if(!chat){document.documentElement.classList.remove("lp-companion-has-meter");bar.remove();return;}
    const wasConnected=bar.isConnected;
    if(!wasConnected||((flags&C.UI)&&!document.hidden)){
    const editor=document.querySelector('#prompt-textarea,[data-testid="composer-text-input"]');
    const anchor=editor?.closest("form")??editor?.parentElement;
    if(anchor?.parentNode&&bar.parentNode!==anchor.parentNode)anchor.before(bar);
    if(!bar.isConnected){refreshStatus(flags);return;}
    const root=document.documentElement;
    const dark=root.classList.contains("dark")||root.dataset.theme==="dark"||
      (!(root.classList.contains("light")||root.dataset.theme==="light")&&
      globalThis.matchMedia?.("(prefers-color-scheme: dark)")?.matches===true);
    bar.classList.toggle("lp-dark",dark);
    if(!wasConnected)flags|=C.ALL;
    }
    refreshStatus(flags);
    if(flags&(C.STATUS|C.STRUCTURE|C.UI))paintTimer();
  }
  function reconcileChat(chat){
    if(chat===current)return false;
    meterPending=current!==null||meterPending;
    H.reset(document);resetTimer();
    current=chat;latest=null;count=null;lastRetryKey=null;newChatErrorFor=null;
    // Queued meter evidence belongs to the old chat, not the new one.
    dirty=0;usage=null;pageStatus={};reportedHint=null;
    document.documentElement?.classList.remove("lp-companion-has-meter");
    if(bar){
      bar.dataset.statusKind="none";bar.dataset.metricLevel="normal";bar.remove();
      context.textContent="—";context.title="Automatic estimate unavailable. No private provider API is called.";
      chats.textContent="—";chats.title="Full chat message count cannot be confirmed.";
    }
    return true;
  }
  function syncHistory(){
    if(!current)return;
    const list=C.turns(document,Infinity);latest=list.at(-1)??null;count=chatCount(list);
    H.apply(document,{all:list});
  }
  function schedule(flags=C.STATUS){
    if(reconcileChat(chatId()))flags=C.ALL;
    dirty|=flags;
    if(flags&C.STRUCTURE){
      syncHistory();
      dirty|=C.STRUCTURE|C.STATUS;
    }
    if(!bar||scheduled!==null)return;
    scheduled=setTimeout(sync,Math.max(50,850-(Date.now()-lastScan)));
  }
  const observer=new MutationObserver(records=>{
    const chat=chatId();
    if(!chat&&!current)return;
    if(chat!==current){schedule(C.ALL);return;}
    H.releaseDetached();
    let change=C.mutationKind(records);
    if(latest&&!latest.isConnected){latest=null;count=null;change|=C.STRUCTURE|C.STATUS;}
    // A missing composer must not cause scans on unrelated mutations.
    if(bar&&!bar.isConnected){cancelTimerTick();if(change&(C.STRUCTURE|C.UI))change|=C.UI;}
    if(change)schedule(change);
  });
  observer.observe(document,{subtree:true,childList:true,characterData:true,attributes:true,attributeOldValue:true,attributeFilter:["title","data-testid","data-turn","role","data-sonner-toast","aria-label","disabled","aria-disabled","inert","data-theme"]});
  document.addEventListener("click",trackNativeRetry,true);
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden)cancelTimerTick();
    else schedule(C.STATUS|C.UI|C.METER_CHANGE);
  });
  globalThis.addEventListener("popstate",()=>schedule(C.ALL));
  globalThis.addEventListener("hashchange",()=>schedule(C.ALL));
  // No toolbar construction or layout read is required for the early pass.
  reconcileChat(chatId());syncHistory();
  function startToolbar(){build();schedule(C.ALL&~C.STRUCTURE);}
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",startToolbar,{once:true});
  else startToolbar();
})();
