// Synthetic source contract. Authored in remote source; never a Windows or live chat host test.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
const base=new URL("../apps/desktop/browser-extension/extension/",import.meta.url);
const read=async name=>readFile(new URL(name,base),"utf8");
const manifest=JSON.parse(await read("manifest.json"));
assert.equal(manifest.name,"LazyPrompting Extension");
assert.deepEqual(manifest.permissions,[]);
assert.deepEqual(manifest.host_permissions,["https://chatgpt.com/*"]);
assert.equal(manifest.content_scripts.length,1);
assert.deepEqual(manifest.content_scripts[0].js,
 ["companion/core.js","companion/history-visibility.js",
  "companion/limit-notice.js","companion/usage-meter-signal.js","companion/new-chat.js","companion/status-resolver.js","companion/toolbar.js"]);
assert.deepEqual(manifest.content_scripts[0].css,["companion/toolbar.css"]);
assert.equal(manifest.content_scripts[0].all_frames,false);
assert.ok(!manifest.background&&!manifest.action&&!manifest.externally_connectable);
const core=await read("companion/core.js");
const notice=await read("companion/limit-notice.js");
const history=await read("companion/history-visibility.js");
const usage=await read("companion/usage-meter-signal.js");
const rolloverSource=await read("companion/new-chat.js");
const statusSource=await read("companion/status-resolver.js");
const toolbar=await read("companion/toolbar.js");
const css=await read("companion/toolbar.css");
const sandbox={URL,CSS:{supports:(property,value)=>
 property==="content-visibility"&&value==="auto"}};
runInNewContext(core,sandbox,{timeout:1000});
runInNewContext(notice,sandbox,{timeout:1000});
runInNewContext(history,sandbox,{timeout:1000});
runInNewContext(usage,sandbox,{timeout:1000});
runInNewContext(rolloverSource,sandbox,{timeout:1000});
runInNewContext(statusSource,sandbox,{timeout:1000});
// One pure priority owner — conflicting states never stack status chips.
const P=sandbox.__lpCompanionStatusResolver;
assert.ok(Object.isFrozen(P));
const statusInput={tokens:3_850_000};
const picked=patch=>P.resolve({...statusInput,...patch});
assert.equal(picked({}).id,"near-limit");
assert.equal(picked({tokens:4_200_000}).id,"switch");
assert.equal(picked({tokens:null}).id,"none");
assert.equal(picked({meterLimit:true,responseError:true,notice:"USAGE_CAP_POSSIBLE",
 tokens:4_500_000}).id,"limit");
assert.equal(picked({responseError:true,notice:"CHAT_LENGTH_POSSIBLE",
 tokens:4_500_000}).id,"error");
assert.equal(picked({responseError:true,retryAvailable:true}).retry,true);
assert.equal(picked({responseError:true,retryAvailable:false}).retry,false);
assert.equal(picked({notice:"USAGE_CAP_POSSIBLE",tokens:4_500_000}).id,"possible-usage");
assert.equal(picked({notice:"CHAT_LENGTH_POSSIBLE"}).id,"possible-chat");
assert.equal(picked({newChatUnavailable:true}).id,"newchat-error");
for(const notice of ["USAGE_CAP_POSSIBLE","CHAT_LENGTH_POSSIBLE"]){
 const result=picked({responseError:true,retryAvailable:true,notice});
 assert.equal(result.id,"error");
 assert.equal(result.retry,false,"Limit notices must suppress Retry even when an error wins display priority");
}
assert.equal(P.resolve({}).id,"none");
assert.equal(P.resolve({...statusInput,responseError:true}).id,"error");
assert.equal(P.resolve(statusInput).id,"near-limit");
const LN=sandbox.__lpCompanionLimit;
assert.ok(Object.isFrozen(LN));
assert.equal(LN.classify("This conversation has reached its maximum length"),"CHAT_LENGTH_POSSIBLE");
assert.equal(LN.classify("You've reached the maximum length for this conversation"),"CHAT_LENGTH_POSSIBLE");
assert.equal(LN.classify("You've reached the GPT-6 thinking limit"),"USAGE_CAP_POSSIBLE");
assert.equal(LN.classify("You have reached your usage limit"),"USAGE_CAP_POSSIBLE");
assert.equal(LN.classify("A user described a usage limit in their essay"),null);
for(const message of [
 "There was an error generating a response",
 "Something went wrong",
 "A network error occurred",
 "Error in message stream",
 "Terjadi kesalahan saat membuat respons"
]) assert.equal(LN.classify(message),"RESPONSE_ERROR_POSSIBLE",message);
assert.equal(LN.classify("Our team is reviewing an error report"),null);
assert.equal(LN.observe({querySelectorAll:()=>[
 {textContent:"Something went wrong",closest:()=>null},
 {textContent:"This conversation has reached its maximum length",closest:()=>null}
]})?.status,"CHAT_LENGTH_POSSIBLE","A limit must not be masked by an earlier error alert");
// Native error only in latest mounted chat host turn; never replay an old error.
const errorMarker={disabled:false,getClientRects:()=>[{}]};
const lastErrored={querySelectorAll:q=>q.includes("response-error")?[errorMarker]:[]};
const lastNormal={querySelectorAll:()=>[]};
const errorRoot=latest=>({querySelectorAll:q=>q.startsWith('main [data-testid^=')?[latest]:[]});
assert.equal(LN.observeLatestError(errorRoot(lastErrored)),true);
assert.equal(LN.observeLatestError(errorRoot(lastNormal)),false);
// Unknown, ambiguous, or busy page must not expose a retry control.
const regenerate={disabled:false,getClientRects:()=>[{}],closest:()=>null};
const uniqueRetry={querySelectorAll:q=>q.includes('regenerate-button')?[regenerate]:[]};
const doubleRetry={querySelectorAll:q=>q.includes('regenerate-button')?[regenerate,regenerate]:[]};
const generating={querySelectorAll:q=>q.includes('stop-button')?[regenerate]:[]};
assert.equal(LN.retryControl(uniqueRetry,uniqueRetry),regenerate);
assert.equal(LN.retryControl(doubleRetry,doubleRetry),null);
assert.equal(LN.retryControl(generating,uniqueRetry),null);
for(const unavailable of [{...regenerate,checkVisibility:()=>false},
 {...regenerate,closest:s=>s.includes("aria-disabled")?{}:null},{...regenerate,disabled:true}]){
 const latest={querySelectorAll:q=>q.includes("regenerate-button")?[unavailable]:[regenerate]};
 assert.equal(LN.retryControl(uniqueRetry,latest,false),null,"no fallback around unavailable named controls");
}
const disabledStop={querySelectorAll:q=>q.includes("stop-button")?[{...regenerate,disabled:true}]:[]};
assert.equal(LN.isGenerating(disabledStop),true);
const hiddenAlert={textContent:"Something went wrong",closest:()=>null,checkVisibility:()=>false};
assert.equal(LN.observe({querySelectorAll:()=>[hiddenAlert]}),null);
const ignoredAlerts=Array.from({length:25},()=>({textContent:"Something went wrong",closest:()=>({})}));
const limitAlert={textContent:"This conversation has reached its maximum length",closest:()=>null};
assert.equal(LN.observe({querySelectorAll:()=>[...ignoredAlerts,limitAlert]}).status,"CHAT_LENGTH_POSSIBLE");
const unknownAlerts=Array.from({length:25},()=>({textContent:"Other notice",closest:()=>null}));
assert.equal(LN.observe({querySelectorAll:()=>[...unknownAlerts,limitAlert]}).retryBlocked,true);
assert.equal(LN.observe({querySelectorAll:q=>q.includes('role="alert"')?
 [{textContent:"Something went wrong",closest:()=>null}]:[]})?.status,
 "RESPONSE_ERROR_POSSIBLE");
assert.equal(LN.classify("X".repeat(361)),null);
assert.equal(LN.observe({querySelectorAll:()=>[{
 textContent:"This conversation has reached its maximum length",closest:()=>null
 }]})?.status,"CHAT_LENGTH_POSSIBLE");
assert.equal(LN.observe({querySelectorAll:()=>[{
 textContent:"This conversation has reached its maximum length",closest:()=>({})
 }]}),null);
const C=sandbox.__lpCompanionCore;
assert.ok(Object.isFrozen(C));
const chat="12345678-abcd-4def-9012-123456789abc";
assert.equal(C.safeChatId("https://chatgpt.com/c/"+chat),chat);
for(const bad of [
 "http://chatgpt.com/c/"+chat,"https://chatgpt.com.evil/c/"+chat,
 "https://chatgpt.com/","https://chatgpt.com/c/"+chat+"?temporary-chat=true",
 "https://chatgpt.com/c/"+chat+"?temporary_chat=false",
 "https://chatgpt.com/c/short","https://chatgpt.com/c/"+chat+"/extra"
])assert.equal(C.safeChatId(bad),null,bad);
const fakeTurn={getAttribute:k=>k==="data-testid"?"conversation-turn-99":null};
assert.equal(C.turnMarker(fakeTurn),"conversation-turn-99");
assert.equal(C.turnMarker(null),null);
const turnRoot={querySelectorAll:s=>s.includes("data-testid^=")?[fakeTurn]:[]};
assert.equal(C.turns(turnRoot).length,1);
assert.equal(C.turns({querySelectorAll:()=>[]}).length,0);
// Structural changes and meter changes are distinct; streaming text is ignored.
const target=(kind)=>({nodeType:1,closest:s=>kind==="turn"&&s.startsWith('[data-testid^="conversation-turn-"')?{}:kind.startsWith("meter")&&s.includes("usage-overlay")?{}:(kind==="meter"||kind==="meter-limit")&&s.includes(".cgum-tokens")?{matches:()=>kind==="meter"}:null,matches:()=>false});
const change=(kind)=>({type:"characterData",target:target(kind)});
assert.equal(C.mutationKind([change("turn")]),0);
assert.equal(C.mutationKind([change("meter")]),C.METER_CHANGE|C.METER_VALUE_CHANGE);
assert.equal(C.mutationKind([change("meter-chrome")]),0);
assert.equal(C.mutationKind([change("meter-limit")]),C.METER_CHANGE);
assert.equal(C.mutationKind([{type:"childList",target:target("meter"),addedNodes:[],removedNodes:[{nodeType:3}]}]),C.METER_CHANGE);
assert.equal(C.mutationKind([{type:"childList",target:target("meter"),addedNodes:[{nodeType:3}],removedNodes:[]}]),C.METER_CHANGE|C.METER_VALUE_CHANGE);
let lookups=0;
const plainText={nodeType:1,closest:()=>{lookups++;return null;}};
assert.equal(C.mutationKind([{type:"characterData",target:plainText}]),0);
assert.equal(lookups,1,"ordinary streamed text needs one ancestor lookup");
const attrTarget={nodeType:1,closest:()=>null,matches:()=>false};
for(const [attributeName,oldValue] of [["data-testid","response-error"],["data-testid","conversation-turn-error"],["aria-disabled","true"]])
 assert.equal(C.mutationKind([{type:"attributes",target:attrTarget,attributeName,oldValue}]),C.STATUS);
// Already detected categories do not need another subtree scan.
const childChange=(addedNodes=[],removedNodes=[])=>({type:"childList",target:attrTarget,addedNodes,removedNodes});
const categoryNode={nodeType:1,matches:()=>false,querySelector:selector=>
 selector.includes('conversation-turn-')||selector.includes('[role="alert"]')||
 selector.includes("#prompt-textarea")?{}:null};
const remainingQueries=[];
const quietNode={nodeType:1,matches:()=>false,querySelector:selector=>{
 remainingQueries.push(selector);return null;
}};
assert.equal(C.mutationKind([childChange([categoryNode]),childChange([quietNode])]),
 C.STRUCTURE|C.STATUS|C.UI);
assert.deepEqual(remainingQueries,["#chatgpt-usage-overlay"]);
let meterLookups=0;
const meter={querySelector:()=>({})};
const meterWrapper={nodeType:1,matches:()=>false,querySelector:selector=>{
 if(selector==="#chatgpt-usage-overlay"){meterLookups++;return meter;}
 return null;
}};
assert.equal(C.mutationKind([childChange([], [meterWrapper])]),C.METER_CHANGE);
meterLookups=0;
assert.equal(C.mutationKind([childChange([], [meterWrapper]),childChange([meterWrapper])]),
 C.METER_CHANGE|C.METER_VALUE_CHANGE);
assert.equal(meterLookups,2,"one meter subtree lookup per relevant node");
const V=sandbox.__lpHistoryVisibility;
// Strict fallback restores newly recent turns without a scroll deferral.
const makeTurn=()=>{const classes=new Set();return {classList:{contains:k=>classes.has(k),add:k=>classes.add(k),remove:k=>classes.delete(k)}};};
const seq=Array.from({length:8},makeTurn);
const doc={querySelectorAll:()=>seq.filter(n=>n.classList.contains(V.CLASS))};
assert.equal(V.apply(doc,{all:seq}).status,"ACTIVE");
assert.equal(seq[0].classList.contains(V.CLASS),true);
assert.equal(V.apply(doc,{all:[seq[2],seq[3],seq[0],seq[1],...seq.slice(4)]}).status,"ACTIVE");
assert.equal(seq[0].classList.contains(V.CLASS),false);
assert.equal(seq[1].classList.contains(V.CLASS),false);
V.reset(doc);
assert.ok(Object.isFrozen(V));
// Native sibling proof rejects order mismatches and extra turns.
const nativeScope={CSS:{supports:()=>true}};
runInNewContext(history,nativeScope);
const NV=nativeScope.__lpHistoryVisibility;
const owner=makeTurn();owner.isConnected=true;
const nativeTurns=Array.from({length:8},(_,i)=>({...makeTurn(),parentElement:owner,
 getAttribute:k=>k==="data-turn"?(i%2?"assistant":"user"):null}));
let siblings=nativeTurns;
owner.querySelectorAll=()=>siblings;
const nativeDoc={querySelectorAll:()=>nativeTurns.filter(n=>n.classList.contains(NV.CLASS))};
NV.apply(nativeDoc,{all:nativeTurns});
assert.equal(owner.classList.contains("lp-verified-history"),true);
assert.equal(nativeTurns.some(n=>n.classList.contains(NV.CLASS)),false);
siblings=[...nativeTurns].reverse();
NV.apply(nativeDoc,{all:nativeTurns});
assert.equal(owner.classList.contains("lp-verified-history"),false);
assert.equal(nativeTurns[0].classList.contains(NV.CLASS),true);
siblings=nativeTurns;
NV.apply(nativeDoc,{all:nativeTurns});
assert.equal(owner.classList.contains("lp-verified-history"),true);
assert.equal(nativeTurns.some(n=>n.classList.contains(NV.CLASS)),false);
siblings=[...nativeTurns,makeTurn()];
NV.apply(nativeDoc,{all:nativeTurns});
assert.equal(owner.classList.contains("lp-verified-history"),false);
NV.reset(nativeDoc);
const U=sandbox.__lpCompanionUsageSignal;
assert.ok(Object.isFrozen(U));
for(const [input,expected] of [
 ["This chat is about 1,511,340 tokens — estimate",1_511_340],
 ["~1.51M tokens",1_510_000],["35.7K",35_700],["This chat: ~4.44M tokens",4_440_000]
])assert.equal(U.parse(input),expected,input);
for(const input of ["",null,"~1000M","not a number","4M and more"])
 assert.equal(U.parse(input),null);
assert.equal(U.format(1_511_340),"~1.51M");
assert.equal(U.format(null),"—");
const tokenElement={
 getAttribute:name=>name==="title"?"This chat is about 1,511,340 tokens — estimate":null,
 querySelector:name=>name===".cgum-val"?{textContent:"~1.51M tokens"}:null
};
const meterOverlay={
 querySelector:name=>name===".cgum-tokens"?tokenElement:
  name===".cgum-hit"?{textContent:"Limit hit · GPT"}:null
};
const meterDocument={querySelector:name=>name==="#chatgpt-usage-overlay"?meterOverlay:null};
assert.equal(U.observe(meterDocument).tokens,1_511_340);
assert.equal(U.observe(meterDocument).limit,true);
assert.equal(U.observe({querySelector:()=>null}),null);
const invalidToken={getAttribute:()=>"loading",querySelector:()=>null};
const compactToken={getAttribute:()=>"This chat: ~1.51M tokens",querySelector:()=>null};
const fallbackMeter={querySelector:()=>({querySelector:s=>s===".cgum-tokens"?invalidToken:s.includes(".cgum-mini")?compactToken:s===".cgum-hit"?{textContent:"No limit hit"}:null})};
assert.equal(U.observe(fallbackMeter).tokens,1_510_000);
assert.equal(U.observe(fallbackMeter).limit,false);
assert.equal(U.observe({querySelector:()=>({querySelector:()=>null})}).tokens,null);
const R=sandbox.__lpCompanionNewChat;
assert.ok(Object.isFrozen(R));
assert.equal(typeof R.begin,"function");
assert.equal(R.resultFor(chat),null);
assert.equal(Object.hasOwn(R,"requestDelete"),false);
assert.equal(Object.hasOwn(R,"PENDING_KEY"),false);
const newChatNavigation=[];
sandbox.location={href:"https://chatgpt.com/c/"+chat,
 assign(url){newChatNavigation.push(url);this.href=url;}};
assert.equal(await R.begin("ffffffff-ffff-4fff-8fff-ffffffffffff"),false);
assert.equal(await R.begin(chat),true);
assert.deepEqual(newChatNavigation,["https://chatgpt.com/"]);
assert.equal(await R.begin(chat),false);
sandbox.location={href:"https://chatgpt.com/c/"+chat,
 assign(){throw Error("NAVIGATION_DENIED");}};
assert.equal(await R.begin(chat),false);
assert.equal(R.resultFor(chat),null);
assert.ok(rolloverSource.includes('globalThis.location.assign("https://chatgpt.com/")'));
assert.ok(rolloverSource.includes("starting=false"));
for(const forbidden of [
 "delete-conversation-confirm-button","delete-chat-menu-item",
 "requestDelete(","DELETE_ATTEMPTED","querySelector(",
 "MutationObserver","chrome.storage","sessionStorage","setInterval("
])assert.ok(!rolloverSource.includes(forbidden),"New Chat must not own "+forbidden);
assert.ok(css.includes(".lp-history-hidden{display:none!important}"));
assert.ok(!css.includes("content-visibility:auto"));
assert.ok(!toolbar.includes("chrome.storage"));
assert.ok(!toolbar.includes("scrollIntoView"));
assert.ok(!toolbar.includes("scrollTo("));
assert.ok(!toolbar.includes("scrollTop="));
assert.ok(history.includes("const KEEP=6"));
assert.equal(manifest.content_scripts[0].run_at,"document_start");
// Exercise the actual meter-update block, without a browser.
const meterUpdate=toolbar.slice(toolbar.indexOf("    if(flags&C.METER_CHANGE){"),toolbar.indexOf("    if(!bar?.isConnected)return;"));
const meterScope={C,flags:C.METER_CHANGE|C.METER_VALUE_CHANGE,meterPending:true,usage:null,U:{observe:()=>({tokens:null})},document:{}};
runInNewContext(meterUpdate,meterScope);
assert.equal(meterScope.meterPending,true);
assert.equal(meterScope.usage,null);
meterScope.flags=C.METER_CHANGE;
meterScope.U.observe=()=>({tokens:1000,limit:true});
runInNewContext(meterUpdate,meterScope);
assert.equal(meterScope.meterPending,true,"limit-only update cannot unlock a pending estimate");
assert.equal(meterScope.usage.tokens,null);
assert.equal(meterScope.usage.limit,true,"limit hints remain conservative while estimate is pending");
meterScope.flags|=C.METER_VALUE_CHANGE;
runInNewContext(meterUpdate,meterScope);
assert.equal(meterScope.meterPending,false);
assert.equal(meterScope.usage.tokens,1000);
assert.ok(toolbar.includes("if(flags&(C.STATUS|C.STRUCTURE))"));
assert.ok(toolbar.includes("cachedHref!==location.href"));
assert.ok(history.includes("function releaseDetached()"));
assert.ok(toolbar.includes("H.releaseDetached()"));
assert.ok(toolbar.includes('document.addEventListener("visibilitychange"'));
assert.ok(toolbar.includes("if(!document.hidden&&(flags&"));
assert.ok(toolbar.includes("bar.dataset.statusKind=chosen.id"));
assert.ok(toolbar.includes("observer.observe(document,"));
assert.ok(toolbar.includes("DOMContentLoaded"));
assert.ok(toolbar.includes("count=chatCount(list)"));
assert.ok(toolbar.includes("all:list"));
assert.ok(toolbar.includes("bar.dataset.statusKind=chosen.id"));
assert.ok(toolbar.includes("!event?.isTrusted"));
assert.ok(toolbar.includes("lastRetryKey===key"));
assert.ok(toolbar.includes("control.click()"));
{
  const retryHandlers=toolbar.slice(toolbar.indexOf('  function responseErrorPresent('),toolbar.indexOf('  function cancelTimerTick('));
  let nativeClicks=0;
  const native={click(){nativeClicks++;}};
  const latest={contains:button=>button===native};
  const state={latest,document:{},location:{href:'current'},current:'current',lastRetryKey:null,
    retryButton:{disabled:false},schedule(){},
    C:{turnMarker:()=> 'turn-1',safeChatId:value=>value,turns:()=>[latest]},
    L:{observe:()=>null,observeLatestError:()=>true,retryControl:()=>native},U:{observe:()=>null}};
  const {trackNativeRetry,retryGeneration}=runInNewContext(retryHandlers+'\n({trackNativeRetry,retryGeneration})',state);
  const trustedClick={isTrusted:true,target:{closest:()=>native}};
  trackNativeRetry({...trustedClick,isTrusted:false});
  assert.equal(state.lastRetryKey,null,'synthetic click must not claim the turn');
  trackNativeRetry({...trustedClick,target:{closest:()=>({})}});
  assert.equal(state.lastRetryKey,null,'unrelated native button must not claim the turn');
  trackNativeRetry(trustedClick);
  retryGeneration(trustedClick);
  assert.equal(nativeClicks,0,'Companion must not click Retry after the same native action');
  assert.equal(state.retryButton.disabled,true);
  state.lastRetryKey=null;
  retryGeneration(trustedClick);
  retryGeneration(trustedClick);
  assert.equal(nativeClicks,1,'Companion still submits one native retry for a fresh failure');
}
assert.equal(P.resolve({tokens:3_599_999}).id,"none");
assert.equal(P.resolve({tokens:3_600_000}).id,"near-limit");
assert.equal(P.resolve({tokens:3_999_999}).id,"near-limit");
assert.equal(P.resolve({tokens:4_000_000}).id,"switch");
for(const src of [core,history,notice,usage,rolloverSource,statusSource,toolbar])
 for(const forbidden of ["backend-api","document.cookie","window.fetch","XMLHttpRequest","setInterval(","chrome.storage"])
  assert.ok(!src.includes(forbidden),forbidden);
// Native WebView2 status observer must use the same latest-turn boundary.
const operatorStatusRust=await readFile(new URL("../apps/desktop/src-tauri/src/chat_operator_send.rs",import.meta.url),"utf8");
assert.ok(operatorStatusRust.includes('const selectors=['));
assert.ok(operatorStatusRust.includes('pub(crate) async fn operator_companion_status('));
// Keep the native toolbar identity check aligned with the actual Extension label.
const monitorLabel=toolbar.match(/bar\.setAttribute\("aria-label","([^"]+)"\)/)?.[1];
assert.ok(monitorLabel);
assert.ok(operatorStatusRust.includes("bar.getAttribute('aria-label')==='"+monitorLabel+"'"));
assert.ok(operatorStatusRust.includes('verify_operator_chat_target('));
assert.ok(operatorStatusRust.includes("bar?.dataset.statusKind??null"));
assert.ok(operatorStatusRust.includes('value["href"].as_str()? != expected_url'));
assert.ok(operatorStatusRust.includes('"nextPromptAllowed":false'));
assert.ok(!operatorStatusRust.includes("window.postMessage"));
assert.ok(operatorStatusRust.includes('latest=turns[turns.length-1]'));
assert.ok(operatorStatusRust.includes('const el=latest.querySelector(selector)'));
assert.ok(!operatorStatusRust.includes('error:visible([\'[data-testid="conversation-turn-error"]'));
// Work presentation combines native plugin and app-wide Codex summaries
// only through existing validated native invoke paths; no second scheduler.
const appWork=await readFile(new URL("../apps/desktop/src/App.svelte",import.meta.url),"utf8");
const workProjection=await readFile(new URL("../apps/desktop/src/app/browser-work-summary.mjs",import.meta.url),"utf8");
assert.ok(appWork.includes('void refreshChatPluginHold(id);'));
assert.ok(appWork.includes('void refreshNativeCodexGoals();'));
assert.ok(appWork.includes('const integratedWorkSignals=$derived(projectIntegratedWorkSignals({'));
assert.ok(appWork.includes('pluginStatus:pluginHoldDiagnostic[current.id]??null'));
assert.ok(appWork.includes('nativeCodexGoalReadStatus="AVAILABLE"'));
assert.ok(workProjection.includes('nextPromptAllowed:false'));
assert.ok(workProjection.includes('chatBound:false'));
assert.ok(!appWork.includes('window.postMessage("LP_WORK_GRANT"'));
const mainRust=await readFile(new URL("../apps/desktop/src-tauri/src/main.rs",import.meta.url),"utf8");
assert.ok(mainRust.includes("chat_operator_send::operator_companion_status"));
const workApp=await readFile(new URL("../apps/desktop/src/App.svelte",import.meta.url),"utf8");
assert.ok(workApp.includes('void refreshCompanionSignal(id);'));
assert.ok(workApp.includes('"operator_companion_status",{workspaceId:id}'));
assert.ok(workApp.includes('companionSignal:companionSignals[current.id]??"NOT_CHECKED"'));
assert.ok(workApp.includes('if(payload.tabId==="main"){'));
assert.ok(workApp.includes('companionEpoch[payload.workspaceId]=(companionEpoch[payload.workspaceId]??0)+1'));
assert.ok(workApp.includes('if(mountedSlots.includes(id)&&(companionEpoch[id]??0)===epoch)'));
const rust=await readFile(new URL("../apps/desktop/src-tauri/src/embedded_webview.rs",import.meta.url),"utf8");
for(const file of manifest.content_scripts[0].js.concat(manifest.content_scripts[0].css))
 assert.ok(rust.includes('extension/'+file+'").as_slice()'),"native byte pin for "+file);
const bundled=JSON.parse(await readFile(
 new URL("../apps/desktop/src-tauri/tauri.gateway.conf.json",import.meta.url),"utf8"));
for(const f of ["manifest.json",...manifest.content_scripts[0].js,...manifest.content_scripts[0].css])
 assert.equal(bundled.bundle.resources["../browser-extension/extension/"+f],
  "companion/"+f,"NSIS asset mismatch "+f);
assert.ok(rust.includes('directory.join("companion")'));
assert.ok(rust.includes('LAZY_OPERATOR_COMPOSER_ENABLE'));
const catalog=await readFile(new URL("../apps/desktop/src-tauri/src/mcp_capabilities.rs",import.meta.url),"utf8");
const pipe=await readFile(new URL("../apps/desktop/src-tauri/src/browser_mcp_pipe.rs",import.meta.url),"utf8");
assert.ok(catalog.includes('"workspace_chat.rollover_status"'));
assert.ok(pipe.includes('value["chatRolloverAction"]'));
assert.ok(pipe.includes("rollover_status_for_mcp"));
assert.ok(!pipe.includes("APPROVE_CHAT_ROLLOVER"));
console.log("Extension source-contract assertions passed (not Windows/WebView2 or live host QA)");

// Decorative CSS stays narrowly scoped; unknown site markup remains visible.
assert.ok(css.includes('main [data-testid="thread-disclaimer"]'));
assert.ok(css.includes('article[data-turn="assistant"] > div.relative.my-1.min-h-6 > span.text-token-text-secondary'));
assert.ok(css.includes(':has(button[data-testid="copy-turn-action-button"])'));
assert.ok(css.includes(':not([data-testid="copy-turn-action-button"])'));
assert.ok(css.includes(':not([data-testid="stop-button"])'));

assert.ok(css.includes("nth-last-child(n+7 of"));
assert.ok(!history.includes("getBoundingClientRect"));
assert.ok(!toolbar.includes("scrollend"));

assert.ok(toolbar.includes("performance.now()-startedAt"));
assert.ok(toolbar.includes("timerTick=setTimeout(tickTimer,1000)"));
assert.ok(toolbar.includes("if(document.hidden)cancelTimerTick()"));
assert.ok(toolbar.includes("observeTimer(generating,responseError)"));
assert.ok(css.includes(".lp-response-timer[hidden]"));

// Timer ticks only update the elapsed value; lifecycle refresh owns status.
const tickBody=toolbar.slice(toolbar.indexOf("function tickTimer()"),toolbar.indexOf("function paintTimer()"));
assert.ok(tickBody.includes("updateTimerNumber()"));
assert.ok(!/querySelector|refreshStatus|paintTimer\(/.test(tickBody));
assert.equal(LN.retryControl(uniqueRetry,uniqueRetry,true),null);
assert.equal(LN.retryControl(uniqueRetry,uniqueRetry,false),regenerate);

assert.ok(!toolbar.includes("structureDirty"));
assert.ok(!toolbar.includes("historyChat"));
assert.ok(toolbar.includes("function reconcileChat(chat)"));
const reconcileBody=toolbar.slice(toolbar.indexOf("function reconcileChat(chat)"),toolbar.indexOf("function syncHistory()"));
assert.ok(reconcileBody.includes('context.textContent="—"'));
assert.ok(reconcileBody.includes("dirty=0;usage=null;pageStatus={}"),"discard queued meter evidence on chat change");
assert.ok(reconcileBody.includes('chats.textContent="—"'));
assert.ok(toolbar.includes("function schedule(flags=C.STATUS)"));
assert.ok(toolbar.includes("if(flags&C.STRUCTURE)"));
assert.ok(!toolbar.includes("visualDirty"));
assert.ok(toolbar.includes("else schedule(C.STATUS|C.UI|C.METER_CHANGE)"));
assert.ok(toolbar.includes("lastRetryKey!==currentRetryKey()"));
assert.ok(history.includes("const NATIVE=Boolean("));

assert.equal(LN.retryControl(uniqueRetry,{querySelectorAll:()=>[]}),null);
assert.ok(toolbar.includes("meterPending"));
assert.ok(toolbar.includes("timerText.firstChild.data=value"));

// Locked toolbar source regression: timer only while generation is active;
// hidden timer never collapses the reserved grid column.
{
 const timerSource=toolbar.slice(toolbar.indexOf("  function cancelTimerTick()"),toolbar.indexOf("  function build()"));
 const value={firstChild:{data:"00:00"}};
 let ticks=0,clears=0,now=0;
 const state={timerTick:null,timerState:"idle",startedAt:null,elapsed:null,timerText:value,
  timerBox:{hidden:true,dataset:{}},bar:{isConnected:true},document:{hidden:false},
  performance:{now:()=>now},setTimeout:()=>++ticks,clearTimeout:()=>{clears++;}};
 const {observeTimer}=runInNewContext(timerSource+"\\n({observeTimer})".replace("\\n","\n"),state);
 observeTimer(true,false);assert.equal(state.timerBox.hidden,false);
 now=1250;observeTimer(false,false);assert.equal(state.timerBox.hidden,true);assert.equal(state.timerTick,null);
 observeTimer(true,false);assert.equal(state.timerBox.hidden,false);
 now=2000;observeTimer(false,true);assert.equal(state.timerBox.hidden,true);assert.equal(state.timerTick,null);
 assert.equal(ticks,2);assert.equal(clears,2);
 assert.ok(css.includes("grid-template-columns:minmax(0,1fr) 88px"));
 assert.ok(toolbar.includes('timerBox.hidden=timerState!=="active"'));
}
{
 const source=toolbar.slice(toolbar.indexOf("  function chatCount("),toolbar.indexOf("  function refreshStatus("));
 const count=runInNewContext(source+"\nchatCount",{});
 const node=i=>({getAttribute:()=> "conversation-turn-"+i});
 assert.equal(count([node(1),node(2)]).label,"#2");
 assert.equal(count([node(5),node(6)]).label,"—");
 assert.equal(count([node(1),node(3)]).label,"—");
}
