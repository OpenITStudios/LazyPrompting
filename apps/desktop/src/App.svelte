<script lang="ts">
 import {createWorkspaceState,applyWorkspaceAction} from "./app/workspace-controller.mjs";
 import {onMount,tick} from "svelte";
 import {invoke} from "@tauri-apps/api/core";
 import {listen} from "@tauri-apps/api/event";
 import {readWebviewStatus} from "./app/webview-status.mjs";
 import {requestLocalPreviewMount,requestLocalPreviewRelayout,requestLocalPreviewClose,hideAllEmbeddedViews} from "./app/embedded-view-bridge.mjs";
 import {createViewerQueue} from "./app/viewer-queue.mjs";
 import {projectBrowserWorkSummary,projectIntegratedWorkSignals} from "./app/browser-work-summary.mjs";
 import {parseReportedChatTokens} from "./app/chat-token-estimate.mjs";
 import {resolveBrowserAddress,shouldOpenSupportingTab} from "./app/browser-address.mjs";
 import {browserShortcut} from "./app/browser-shortcuts.mjs";
 import {appendSessionHistory,safeHistoryUrl} from "./app/browser-history.mjs";
 import {acceptBrowserLoad,clearBrowserTabState,retryableNavigation,retryMatchesActive,acceptBrowserNetwork} from "./app/browser-load-state.mjs";
 import {prepareOperatorContinuation} from "./app/operator-continuation.mjs";
 import {projectGoalLifecycle,acceptNativeCodexGoals} from "./app/goal-lifecycle.mjs";
 import {nextChatWatchDelay,selectChatWatch} from "./app/chat-status-watch.mjs";
 import {readPublicGitHubProgress,validPublicBinding,repositoryAlreadyAssigned} from "./app/public-github-progress.mjs";
 type Workspace={id:string;name:string};
 const workspaceStatus=(w:Workspace)=>mountedSlots.includes(w.id)?"Open":"Closed";
 type UIAction={type:string;workspaceId?:string;focus?:boolean};
 type ManualDraftReceipt={
  status:string;source:string;workspaceId:string;draftPrompt:string;
  sent:boolean;sessionVerified:boolean;resultVerified:boolean;nextPromptAllowed:boolean;
  draftFingerprint:string;previousFingerprint?:string;operatorReviewRequired:boolean;qa:string
 };
 let workspaceState=$state(createWorkspaceState());
 let connectionsOpen=$state(false);
 let heliumStatus=$state("Not checked");
 let heliumBusy=$state(false);
 let heliumBinding=$state<{workspaceId:string;label:string}|null>(null);
 type HeliumWorkspaceStatus={
  source:"NATIVE_HELIUM_METADATA_STATUS";workspaceId:string;linkStatus:string;
  bindingStatus:string;automationEnabled:false;nextPromptAllowed:false
 };
 async function heliumConnection(action:"status"|"end"|"connect"){
  if(!nativeDesktop||heliumBusy)return;
  heliumBusy=true;
  heliumBinding=null;
  const id=workspaceState.selectedId;
  heliumStatus=action==="status"?"Checking link":action==="connect"?"Requesting connection":"Requesting disconnect";
  try{
   if(action==="end"){
    await invoke("helium_pair_end");
    heliumStatus="Disconnect requested";
   }else{
    let value:unknown;
    if(action==="status"){
     const r=await invoke<HeliumWorkspaceStatus>("helium_pair_status",{workspaceId:id});
     if(r?.source!=="NATIVE_HELIUM_METADATA_STATUS"||r.workspaceId!==id||
        Object.keys(r).length!==6||r.automationEnabled!==false||r.nextPromptAllowed!==false||
        !["PAIRED_METADATA_ONLY","PAIRING_OR_CLOSING","DISCONNECTED","COMPANION_NO_RESPONSE"].includes(r.linkStatus)||
        !["BOUND_METADATA_ONLY","UNBOUND","STALE","LINK_UNAVAILABLE","UNAVAILABLE"].includes(r.bindingStatus)||
        (r.linkStatus!=="PAIRED_METADATA_ONLY"&&r.bindingStatus!=="LINK_UNAVAILABLE"))
      throw Error("INVALID_HELIUM_WORKSPACE_STATUS");
     value=r.linkStatus;
     if(workspaceState.selectedId===id)heliumBinding={workspaceId:id,
      label:r.bindingStatus==="BOUND_METADATA_ONLY"?"Bound (metadata only)":
       r.bindingStatus==="UNBOUND"?"Not bound":r.bindingStatus==="STALE"?"Lease no longer current":
       r.bindingStatus==="LINK_UNAVAILABLE"?"Link unavailable":"Status unavailable"};
    }else value=await invoke<unknown>("helium_connect");
    // Link status is app-wide, not workspace binding or execution readiness.
    // Only the explicit native disconnected receipt means disconnected.
    heliumStatus=value==="PAIRED_METADATA_ONLY"?"Connected (metadata only)":
     action==="connect"&&value==="BROWSER_ACTIVATION_REQUESTED"?"Helium activation requested":
     action==="connect"&&value==="WAITING_FOR_BROWSER_EVENT"?"Waiting for Helium":
     value==="COMPANION_NO_RESPONSE"?"Companion did not respond":
     value==="PAIRING_OR_CLOSING"?"Connecting or closing":
     value==="DISCONNECTED"?"Disconnected":"Status unavailable";
   }
  }catch(error){
   const reason=String(error);
   heliumStatus=reason.includes("HELIUM_INSTALL_")||reason.includes("HELIUM_TRUST_NOT_PROVISIONED")?
    "Companion installation configuration unavailable":"Unavailable. Check the Helium installation.";
  }finally{heliumBusy=false;}
 }
 type BrowserPanel="menu"|"activity"|"library"|"downloads"|"permissions";
 // One optional browser/AI surface per workspace, closed by default.
 let browserPanel=$state<Record<string,BrowserPanel|null>>({});
 // Codex/MCP is the primary control surface. Native browser chrome is
 // operator-only fallback and is not mounted until explicitly requested.
 let showBrowserControls=$state(false);
 let showDiagnostics=$state(false);
 type BrowserMemorySnapshot={
  source:"NATIVE_WEBVIEW2_PROFILE_MEMORY";scope:"NORMAL_SHARED_PROFILE";
  status:"COMPLETE"|"PARTIAL";processCount:number;measuredCount:number;
  unreadableCount:number;rendererProcesses:number;privateCommitMib:number|null;
  workingSetMib:number|null;rendererPrivateCommitMib:number|null;
  resultVerified:false
 };
 let browserMemory=$state<BrowserMemorySnapshot|null>(null);
 let browserMemoryBusy=$state(false);
 let browserMemoryNotice=$state("");
 let webviewCandidateObserved=$state(false);
 let nativeDesktop=$state(false);
 let embeddedErrors=$state<Record<string,string>>({});
 let bookmarkAvailable=$state<Record<string,boolean>>({});
 let bookmarkBusy=$state(false);
 type RolloverStatus={source:"NATIVE_OPERATOR_CHAT_ROLLOVER";workspaceId:string;
  state:"UNBOUND"|"ACTIVE"|"LONG_CHAT_ADVISORY"|"ROLLOVER_DUE"|"ESTIMATE_CAP_HOLD"|"FULL_CONFIRMED";
  estimatedTokens:number|null;estimateSource:"NONE"|"OPERATOR_REPORTED";
  chatTurnVerified:false;nextPromptAllowed:false;sendBlocked:boolean;
  rolloverPrepared:boolean;cleanupState:"NONE"|"PENDING_REVIEW"};
 type SavedRolloverStatus=Omit<RolloverStatus,"source">&{
  source:"NATIVE_BOOKMARK_OPERATOR_REPORT";chatIdentity:"SAVED_BOOKMARK_ONLY"|"UNBOUND";
  sourceVerified:false;resultVerified:false;qa:"NOT_EXECUTED"};
 let rolloverStatuses=$state<Record<string,RolloverStatus>>({});
 let rolloverBusy=$state<Record<string,boolean>>({});
 let rolloverRefreshQueued=$state<Record<string,boolean>>({});
 let rolloverNotices=$state<Record<string,string>>({});
 let tokenEstimateInputs=$state<Record<string,string>>({});
 let codexRecoveryRequests=$state<Record<string,string>>({});
 let cleanupReviewUrl=$state<Record<string,string>>({});
 let cleanupReviewTab=$state<Record<string,string>>({});
 let cleanupBusy=$state<Record<string,boolean>>({});
 let cleanupNotice=$state<Record<string,string>>({});
 let chatNotices=$state<Record<string,string>>({});
 let manualDrafts=$state<Record<string,string>>({});
 let nativeDraftFingerprints=$state<Record<string,string>>({});
 let manualDraftNotices=$state<Record<string,string>>({});
 let manualDraftArea=$state<HTMLTextAreaElement>();
 let operatorSending=$state<Record<string,boolean>>({});
 let continuationBusy=$state<Record<string,boolean>>({});
 let operatorReviewBusy=$state<Record<string,boolean>>({});
 let operatorReviewNotice=$state<Record<string,string>>({});
 // Read-only native outbox status, requested only on Activity open or
 // after a manual action; never poll an AI model or expose hashes.
 let operatorAttemptStatus=$state<Record<string,"NO_PENDING"|"REVIEW_REQUIRED"|"AMBIGUOUS_HOLD"|"UNKNOWN">>({});
 let operatorAttemptBusy=$state<Record<string,boolean>>({});
 let operatorLockBusy=$state<Record<string,boolean>>({});
 let operatorLockNotice=$state<Record<string,string>>({});
 // Native send hints only, never a trusted final-turn or GitHub receipt.
 let responseHints=$state<Record<string,"WAITING"|"GENERATING"|"POSSIBLY_COMPLETED"|"ERROR"|"UNKNOWN">>({});
 let checkingChatStatus=$state<Record<string,boolean>>({});
 // Native main window reads only the Companion's bounded UI status.
 // Neither a DOM hint nor this Work projection authorizes a prompt.
 type CompanionSignal="none"|"limit"|"error"|"possible-usage"|"possible-chat"|
   "newchat-error"|"switch"|"soon"|"cleanup-unknown"|"cleanup-retained";
 let companionSignals=$state<Record<string,CompanionSignal|"UNAVAILABLE">>({});
 let companionSignalBusy=$state<Record<string,boolean>>({});
 // Readback responses from a previous page/reload must not revive old UI hints.
 const companionEpoch:Record<string,number>={};
 // Monitor only chat interface generation controls while this desktop is open.
 // Never read response text or dispatch a follow-up from status hints.
 type ChatWatch={startedAt:number;dueAt:number;checks:number};
 let chatWatching=$state<Record<string,ChatWatch>>({});
 let chatWatchNotice=$state<Record<string,string>>({});
 // Assigned only by the mounted UI; no extra scheduler or worker.
 let scheduleChatWatch:(()=>void)|undefined;
 function startChatWatch(id:string){
  if(!nativeDesktop||!mountedSlots.includes(id)||chatWatching[id]||
     !["WAITING","GENERATING"].includes(responseHints[id]??""))return;
  const now=Date.now(),delay=nextChatWatchDelay(responseHints[id],0,0);
  if(delay===null)return;
  chatWatching[id]={startedAt:now,dueAt:now+delay,checks:0};
  chatWatchNotice[id]="Adaptive control-only monitoring; no model calls or answer text.";
  scheduleChatWatch?.();
 }
 function stopChatWatch(id:string){
  delete chatWatching[id];
  chatWatchNotice[id]="Monitoring stopped; chat delivery and completion are unverified.";
  scheduleChatWatch?.();
 }
 type NativeCodexTask={id:string;state:string;recordedCheck:string;
  recordedChecks:number;lastExitCode:number|null};
 type NativeCodexGoal={runId:string;mode:string;state:string;
  checkpointRevision:number;taskCount:number;tasks:NativeCodexTask[]};
 let nativeCodexGoals=$state<NativeCodexGoal[]>([]);
 let nativeCodexGoalTruncated=$state(false);
 let nativeCodexGoalBusy=$state(false);
 let nativeCodexGoalMessage=$state("Native Codex goal status not checked.");
 let nativeCodexGoalReadStatus=$state<"NOT_CHECKED"|"LOADING"|"AVAILABLE"|"UNAVAILABLE">("NOT_CHECKED");
 // Source-only check; scoped per workspace, no stored OAuth or binding code.
 let pluginPreflightBusy=$state<Record<string,boolean>>({});
 let pluginPreflightNotice=$state<Record<string,string>>({});
 let pluginPreflightRun=$state<Record<string,string>>({});
 // Read-only operator snapshot. A blank or missing outbox is never a
 // grant to retry. No polling, remote credentials or private hashes.
 type PluginHoldDiagnostic =
   "NO_PENDING"|"AWAITING_VERIFIED_BINDING"|"BIND_WINDOW_EXPIRED_HOLD"|
   "LEGACY_UNTIMED_HOLD"|"CLOCK_UNCERTAIN_HOLD"|
   "IDENTITY_LINKED_CHAT_UNVERIFIED"|"RECONCILE_REQUIRED";
 let pluginHoldBusy=$state<Record<string,boolean>>({});
 let pluginHoldMessage=$state<Record<string,string>>({});
 let pluginHoldDiagnostic=$state<Record<string,PluginHoldDiagnostic|"UNAVAILABLE">>({});
 type TabReceipt={workspaceId:string;activeTab:string;tabs:string[];source:string};
 let tabs=$state<Record<string,TabReceipt>>({});
 let tabBusy=$state<Record<string,boolean>>({});
 let tabWarnings=$state<Record<string,string>>({});
 type BrowserLoad={state:string;verified:boolean;source:string};
 let browserLoads=$state<Record<string,Record<string,BrowserLoad>>>({});
 type RetryTarget={workspaceId:string;tabId:string;url:string};
 let failedNavigation=$state<Record<string,RetryTarget>>({});
 let navigationBusy=$state<Record<string,boolean>>({});


 let tabSessionBusy=$state<Record<string,boolean>>({});
 let savedTabAvailability=$state<Record<string,boolean>>({});
 let browserBookmarks=$state<Record<string,string[]>>({});
 let bookmarkListBusy=$state<Record<string,boolean>>({});
 let libraryOpen=$state<Record<string,boolean>>({});
 let sessionHistory=$state<Record<string,string[]>>({});

 // Per-tab display preference, not a readback from WebView2.
 let tabZoom=$state<Record<string,number>>({});
 let zoomBusy=$state<Record<string,boolean>>({});
 let findOpen=$state<Record<string,boolean>>({});
 let findQuery=$state<Record<string,string>>({});
 let findTab=$state<Record<string,string>>({});
 let findBusy=$state<Record<string,boolean>>({});
 type DownloadSnapshot={workspaceId:string;armed:boolean;
  records:{workspaceId:string;status:string;fileName:string|null}[];
  source:string;nextPromptAllowed:boolean};
 let downloads=$state<Record<string,DownloadSnapshot>>({});
 let downloadBusy=$state<Record<string,boolean>>({});
 let downloadOpen=$state<Record<string,boolean>>({});
 let downloadMessage=$state<Record<string,string>>({});
 type PermissionSnapshot={workspaceId:string;policy:string;source:string;
  nextPromptAllowed:boolean;events:{permission:string;status:string}[]};
 let permissionSnapshots=$state<Record<string,PermissionSnapshot>>({});
 let permissionsBusy=$state<Record<string,boolean>>({});
 let permissionsOpen=$state<Record<string,boolean>>({});
 let permissionsNotice=$state<Record<string,string>>({});
 type ObservationStatus={workspaceId:string;armed:boolean;tabId:string;source:string;
  recipient:"desktop"|"mcp"|null;eligibleOrigin:string|null;
  pageFingerprint:string|null;
  readOnly:boolean;nextPromptAllowed:boolean};
 type ObservationResult={workspaceId:string;tabId:string;mode:string;content:string;
  source:string;status:string;items:number;truncated:boolean;readOnly:boolean;
  snapshotLocalRefs:boolean;displayIndexesOnly:boolean;
  nextPromptAllowed:boolean;resultVerified:boolean;
  untrustedPageContent:boolean;treeDepthLimit:number;outputBytes:number};
 let observationStatus=$state<Record<string,ObservationStatus>>({});
 let observationBusy=$state<Record<string,boolean>>({});
 let observationOpen=$state<Record<string,boolean>>({});
 let observationMode=$state<Record<string,string>>({});
 let observationRecipient=$state<Record<string,"desktop"|"mcp">>({});
 let observationText=$state<Record<string,string>>({});
 let observationNotice=$state<Record<string,string>>({});
 let findNotice=$state<Record<string,string>>({});
 let findInput=$state<HTMLInputElement>();



 let popupOffers=$state<Record<string,string>>({});

 // Ephemeral display-only GitHub progress, indexed by workspace.
 let githubRepos=$state<Record<string,string>>({});
 let githubBranches=$state<Record<string,string>>({});
 let githubBusy=$state<Record<string,boolean>>({});
 let githubBaselines=$state<Record<string,string>>({});
 let githubScopeKeys=$state<Record<string,string>>({});
 let githubResults=$state<Record<string,{status:string;headSha?:string;changed?:boolean;commits?:{sha:string;summary:string}[];reason?:string}>>({});


 let manualReplies=$state<Record<string,string>>({});
 let nextActions=$state<Record<string,string>>({});
 let continuationNotices=$state<Record<string,string>>({});
 let browserAddresses=$state<Record<string,string>>({});
 let navigationRevision=0;
 let viewerElement:HTMLDivElement | undefined;
 let addressInput=$state<HTMLInputElement>();
 let mountedSlots=$state<string[]>([]);
 let mounting=$state(false);
 let viewerQueue:ReturnType<typeof createViewerQueue> | undefined;
 let viewerObserver:ResizeObserver | undefined;
 let connectionButton:HTMLButtonElement | undefined;
 let connectionPanel=$state<HTMLDivElement>();
 const current=$derived(workspaceState.workspaces.find((w:Workspace)=>w.id===workspaceState.selectedId)??workspaceState.workspaces[0]);
 const goalLifecycle=$derived(projectGoalLifecycle({
  workspaceId:current.id,
  hasDraft:!!manualDrafts[current.id],
  chatHint:responseHints[current.id]??"UNKNOWN",
  savedChatUrl:bookmarkAvailable[current.id]===true,
  hasPublicSource:
   githubScopeKeys[current.id]===((githubRepos[current.id]??"").trim()+"@"+(githubBranches[current.id]??"").trim())&&
   ["SOURCE_OBSERVED","BASELINE_PINNED"].includes(githubResults[current.id]?.status??"")
 }));
 const workSummary=$derived(projectBrowserWorkSummary({
  hasDraft:!!manualDrafts[current.id],
  sendStatus:operatorAttemptStatus[current.id],
  pluginStatus:pluginHoldDiagnostic[current.id]??null,
  responseHint:responseHints[current.id],
  chatState:rolloverStatuses[current.id]?.state??null,
  cleanupState:rolloverStatuses[current.id]?.cleanupState??"NONE",
  rolloverPrepared:rolloverStatuses[current.id]?.rolloverPrepared===true,
  hasSavedChat:bookmarkAvailable[current.id]===true,
  oldChatReviewed:!!cleanupReviewUrl[current.id]
 }));
 const integratedWorkSignals=$derived(projectIntegratedWorkSignals({
  pluginStatus:pluginHoldDiagnostic[current.id]??"NOT_CHECKED",
  codexStatus:nativeCodexGoalReadStatus,
  codexRuns:nativeCodexGoals,
  codexTruncated:nativeCodexGoalTruncated,
  companionSignal:companionSignals[current.id]??"NOT_CHECKED"
 }));
 function toggleBrowserPanel(panel:BrowserPanel){
  const id=current.id;
  browserPanel[id]=browserPanel[id]===panel?null:panel;
  if(browserPanel[id]==="activity"){
   showDiagnostics=false;
   // Read the same native owners used by MCP and PromptOutbox.
   // One request per panel open; no new polling or autonomous action.
   void refreshOperatorAttemptStatus(id);
   void refreshRolloverStatus(id);
   void refreshChatPluginHold(id);
   void refreshNativeCodexGoals();
   void refreshCompanionSignal(id);
  }
  if(browserPanel[id]==="menu")void refreshSavedTabs(id);
  if(browserPanel[id]==="library"){
   libraryOpen[id]=true;void refreshBrowserBookmarks(id);
  }
  if(browserPanel[id]==="downloads"){
   downloadOpen[id]=true;void refreshDownloads(id);
  }
  if(browserPanel[id]==="permissions"){
   permissionsOpen[id]=true;void inspectSitePermissions(id);
  }
 }
 function toggleBrowserControls(){
  showBrowserControls=!showBrowserControls;
  if(!showBrowserControls && browserPanel[current.id]!=="activity")
   browserPanel[current.id]=null;
 }
 function focusBrowserAddress(){
  const id=current.id;
  if(!showBrowserControls){
   showBrowserControls=true;
   void tick().then(()=>{if(current.id===id){
    addressInput?.focus();addressInput?.select();
   }});
   return;
  }
  addressInput?.focus();addressInput?.select();
 }
 function toggleWorkDiagnostics(){
  showDiagnostics=!showDiagnostics;
  if(showDiagnostics&&nativeDesktop){
   void refreshNativeCodexGoals();
   if(browserPanel[current.id]==="activity"&&observationOpen[current.id]&&mountedSlots.includes(current.id))
    void refreshObservation(current.id);
  }
 }
 // One manual browser-profile measurement, never a model or polling cycle.
 async function inspectBrowserMemory(){
  if(!nativeDesktop||browserMemoryBusy||!showDiagnostics||
     browserPanel[current.id]!=="activity")return;
  browserMemoryBusy=true;
  browserMemoryNotice="";
  try{
   const value=await invoke<BrowserMemorySnapshot>("browser_memory_snapshot");
   const count=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=128;
   const mib=(n:number|null)=>n===null||(Number.isSafeInteger(n)&&n>=0);
   if(value?.source!=="NATIVE_WEBVIEW2_PROFILE_MEMORY"||
      value.scope!=="NORMAL_SHARED_PROFILE"||
      !["COMPLETE","PARTIAL"].includes(value.status)||
      !count(value.processCount)||value.processCount===0||
      !count(value.measuredCount)||!count(value.unreadableCount)||
      !count(value.rendererProcesses)||value.rendererProcesses>value.processCount||
      value.measuredCount+value.unreadableCount!==value.processCount||
      !mib(value.privateCommitMib)||!mib(value.workingSetMib)||
      !mib(value.rendererPrivateCommitMib)||value.resultVerified!==false||
      (value.status==="COMPLETE")!==(value.unreadableCount===0)||
      (value.status==="PARTIAL"&&
       (value.privateCommitMib!==null||value.workingSetMib!==null))||
      (value.status==="COMPLETE"&&
       (value.privateCommitMib===null||value.workingSetMib===null||
        value.rendererPrivateCommitMib===null)))
    throw Error("MEMORY_SNAPSHOT_INVALID");
   browserMemory=value;
  }catch{
   browserMemory=null;
   browserMemoryNotice="Memory snapshot unavailable. Open a workspace browser or check the native runtime.";
  }finally{browserMemoryBusy=false;}
 }
 function bounds(){if(!viewerElement)return null;const r=viewerElement.getBoundingClientRect();return {x:r.left+1,y:r.top+1,width:r.width-2,height:r.height-2};}
 async function showWorkspace(id:string){
  const b=bounds();if(!b)return false;
  const result=await requestLocalPreviewMount(invoke,id,b);
  const mounted=result.ok&&"mounted" in result&&result.mounted===true;
  if(mounted&&!mountedSlots.includes(id))mountedSlots=[...mountedSlots,id];
  if(mounted){
   // Refresh tab identity now; session inventory and AX status on demand.
   void refreshTabs(id);
   if(observationOpen[id])void refreshObservation(id);
   void refreshPendingOffer(id);
  }
  embeddedErrors[id]=mounted?"":!result.ok&&result.reason==="INVALID_BROWSER_ADDRESS"
   ?"Enter a valid HTTP or HTTPS address.":"Could not open the browser.";
  return mounted;
 }
 async function openLocalPreview(){
  if(mounting||!nativeDesktop||!viewerQueue)return;
  mounting=true;
  const id=workspaceState.selectedId;
  let shown=false;
  try {
   shown=await viewerQueue.schedule(id,true,JSON.stringify([bounds(),++navigationRevision]));
  } finally {mounting=false;}
  if(shown){
   await tick();
   if(current.id===id)addressInput?.focus();
  }
 }
 function openAddress(event:SubmitEvent){
  event.preventDefault();
  const address=resolveBrowserAddress(browserAddresses[current.id]??"");
  if(!address){embeddedErrors[current.id]="Enter a web address or search terms.";return;}
  if(shouldOpenSupportingTab(tabs[current.id]?.activeTab??"main",address)){
   openTab(address);
   return;
  }
  void browserAction("navigate",address);
 }
 async function closeLocalPreview(){
  if(mounting||!viewerQueue)return;
  const id=workspaceState.selectedId;
  mounting=true;
  mountedSlots=mountedSlots.filter(slot=>slot!==id);
  try {
   await viewerQueue.schedule(id,false);
   browserPanel[id]=null;
   showBrowserControls=false;
   delete responseHints[id];delete chatWatching[id];delete chatWatchNotice[id];
   delete operatorAttemptStatus[id];delete operatorReviewNotice[id];
   delete pluginHoldDiagnostic[id];delete pluginHoldMessage[id];
   companionEpoch[id]=(companionEpoch[id]??0)+1;
   delete companionSignals[id];
   delete rolloverStatuses[id];delete rolloverNotices[id];
   delete rolloverRefreshQueued[id];
   delete cleanupReviewUrl[id];delete cleanupReviewTab[id];delete cleanupNotice[id];
   scheduleChatWatch?.();
   delete tabs[id];delete browserLoads[id];delete failedNavigation[id];
   delete observationStatus[id];delete observationText[id];delete observationNotice[id];
   for(const key of Object.keys(tabZoom))if(key.startsWith(id+":"))delete tabZoom[key];
   delete popupOffers[id];
   delete findOpen[id];delete findQuery[id];delete findTab[id];delete findNotice[id];
   if(!await requestLocalPreviewClose(invoke,id)){
    mountedSlots=[...mountedSlots,id];
    embeddedErrors[id]="WebView2 preview could not be closed";
   }
  } finally {mounting=false;}
 }
 function acceptManualDraft(receipt:ManualDraftReceipt):boolean{
  if(!receipt||receipt.status!=="DRAFT_ONLY"||
   receipt.source!=="HOST_FORMATTED_UNVERIFIED_CLIENT_INPUT"||
   !/^workspace-(0[1-9]|10)$/.test(receipt.workspaceId??"")||
   typeof receipt.draftPrompt!=="string"||receipt.draftPrompt.length===0||
   new TextEncoder().encode(receipt.draftPrompt).length>12000||
   receipt.sent!==false||receipt.sessionVerified!==false||
   receipt.resultVerified!==false||receipt.nextPromptAllowed!==false||
   receipt.operatorReviewRequired!==true||receipt.qa!=="NOT_EXECUTED"||
   !/^[a-f0-9]{64}$/.test(receipt.draftFingerprint??"")||
   (receipt.previousFingerprint!==undefined &&
    !/^[a-f0-9]{64}$/.test(receipt.previousFingerprint)))return false;
  const id=receipt.workspaceId;
  // A Code Mode continuation may replace only the exact previous native
  // fingerprint. All unrelated incoming drafts remain blocked for review.
  if(manualDrafts[id]&&nativeDraftFingerprints[id]!==receipt.draftFingerprint&&
     receipt.previousFingerprint!==nativeDraftFingerprints[id]){
   manualDraftNotices[id]="Native draft changed. Inspect the pending draft before continuing.";
   return false;
  }
  const newDraft=nativeDraftFingerprints[id]!==receipt.draftFingerprint;
  if(nativeDraftFingerprints[id]&&newDraft){
   // Native continuation replaces old reply context, not just its draft.
   delete manualReplies[id];delete nextActions[id];
   responseHints[id]="UNKNOWN";
  }
  manualDrafts[id]=receipt.draftPrompt;
  nativeDraftFingerprints[id]=receipt.draftFingerprint;
  manualDraftNotices[id]="Native draft ready for review; chat delivery and QA are not verified.";
  // Reveal the existing human review surface only when the selected
  // workspace has a real draft. Do not create any new browser or effect.
  if(newDraft && workspaceState.selectedId===id && mountedSlots.includes(id)){
   browserPanel[id]="activity";
   showDiagnostics=false;
   void refreshOperatorAttemptStatus(id);
  }
  return true;
 }
 async function refreshPendingManualHandoff(id:string,report=false){
  if(!nativeDesktop||!/^workspace-(0[1-9]|10)$/.test(id))return;
  const observedFingerprint=nativeDraftFingerprints[id];
  try{
   const snapshot=await invoke<{workspaceId:string;source:string;draft:ManualDraftReceipt|null;
    durable:boolean;nextPromptAllowed:boolean}>("pending_manual_handoff",{workspaceId:id});
   if(snapshot?.workspaceId!==id||snapshot.source!=="NATIVE_PENDING_MANUAL_DRAFT"||
      snapshot.durable!==false||snapshot.nextPromptAllowed!==false||
      (snapshot.draft!==null&&(!snapshot.draft||snapshot.draft.workspaceId!==id)))
    throw Error("INVALID_NATIVE_DRAFT_SNAPSHOT");
   // A newer draft event or operator action must not be overwritten by
   // an older snapshot that finished later.
   if(nativeDraftFingerprints[id]!==observedFingerprint)return;
   if(snapshot.draft!==null){
    if(!acceptManualDraft(snapshot.draft))throw Error("NATIVE_DRAFT_REVIEW_REQUIRED");
   }else if(!continuationBusy[id]&&!operatorSending[id]){
    // Empty session memory does not prove a previous send did not occur.
    if(observedFingerprint){
     delete manualDrafts[id];delete nativeDraftFingerprints[id];
     delete manualReplies[id];delete nextActions[id];
     continuationNotices[id]="No native draft is pending. Review the original conversation before preparing another; delivery and QA are not verified.";
    }
    if(report)manualDraftNotices[id]="No native draft is pending. This is not chat delivery proof.";
   }
  }catch{
   if(report)manualDraftNotices[id]="Native draft status unavailable or changed. Inspect the original handoff before another action.";
  }
 }
 async function clearNativeManualHandoff(id:string,fingerprint:string){
  if(!nativeDesktop||!fingerprint)return false;
  try{
   const receipt=await invoke<{workspaceId:string;source:string;dismissed:boolean;
    nextPromptAllowed:boolean}>("dismiss_manual_handoff",{
     workspaceId:id,expectedFingerprint:fingerprint
   });
   if(receipt.workspaceId!==id||receipt.source!=="NATIVE_PENDING_MANUAL_DRAFT"||
      receipt.dismissed!==true||receipt.nextPromptAllowed!==false)return false;
   return true;
  }catch{return false;}
 }
 async function refreshNativeCodexGoals(){
  if(!nativeDesktop||nativeCodexGoalBusy)return;
  nativeCodexGoalBusy=true;
  nativeCodexGoalReadStatus="LOADING";
  try{
   const raw=await invoke<unknown>("list_goal_run_statuses");
   const projection=acceptNativeCodexGoals(raw);
   if(!projection)throw Error("INVALID_NATIVE_CODEX_GOAL_STATUS");
   nativeCodexGoals=projection.runs;
   nativeCodexGoalTruncated=projection.truncated;
   nativeCodexGoalReadStatus="AVAILABLE";
   nativeCodexGoalMessage=projection.runs.length
    ?"Native Codex V1 status only; no independent QA or chat result."
    :"No native Codex V1 goals are stored.";
  }catch{
   nativeCodexGoals=[];nativeCodexGoalTruncated=false;
   nativeCodexGoalReadStatus="UNAVAILABLE";
   nativeCodexGoalMessage="Native Codex goal status unavailable. No result was verified.";
  }finally{nativeCodexGoalBusy=false;}
 }
 const pluginHoldCopy:Record<PluginHoldDiagnostic,string>={
  NO_PENDING:"No plugin reservation recorded. Sending still requires approval.",
  AWAITING_VERIFIED_BINDING:"Binding is pending; chat identity is not verified.",
  BIND_WINDOW_EXPIRED_HOLD:"Binding code expired; workspace remains held for review.",
  LEGACY_UNTIMED_HOLD:"Legacy reservation without expiry; review required.",
  CLOCK_UNCERTAIN_HOLD:"Stored binding time or clock is inconsistent; review required.",
  IDENTITY_LINKED_CHAT_UNVERIFIED:"Identity linked, but hosting chat is unverified.",
  RECONCILE_REQUIRED:"Outcome uncertain; reconcile the original conversation. Do not resend.",
 };
 async function refreshChatPluginHold(workspaceId:string){
  if(!nativeDesktop||pluginHoldBusy[workspaceId])return;
  pluginHoldBusy[workspaceId]=true;
  try{
   const value=await invoke<{
    source:string;workspaceId:string;diagnostic:PluginHoldDiagnostic;
    hold:boolean;operatorReviewRequired:boolean;pluginAuthorized:boolean;
    chatSessionVerified:boolean;sent:boolean;deliveryVerified:boolean;
    resultVerified:boolean;safeToRetry:boolean;autoReleaseAllowed:boolean;
    nextPromptAllowed:boolean;qa:string;
   }>("chat_plugin_pending_status",{workspaceId});
   if(value?.source!=="NATIVE_CHAT_PLUGIN_PENDING_STATUS"||
      value.workspaceId!==workspaceId||
      !Object.hasOwn(pluginHoldCopy,value.diagnostic)||
      typeof value.hold!=="boolean"||
      value.operatorReviewRequired!==value.hold||
      value.pluginAuthorized!==false||value.chatSessionVerified!==false||
      value.sent!==false||value.deliveryVerified!==false||
      value.resultVerified!==false||value.safeToRetry!==false||
      value.autoReleaseAllowed!==false||value.nextPromptAllowed!==false||
      value.qa!=="NOT_VERIFIED"||
      (value.diagnostic==="NO_PENDING")===value.hold)
    throw Error("INVALID_PLUGIN_PENDING_STATUS");
   pluginHoldDiagnostic[workspaceId]=value.diagnostic;
   pluginHoldMessage[workspaceId]=pluginHoldCopy[value.diagnostic]+
    " Status is read-only; no release, retry, or chat message was requested.";
  }catch{
   pluginHoldDiagnostic[workspaceId]="UNAVAILABLE";
   pluginHoldMessage[workspaceId]=
    "Plugin hold status unavailable. Do not retry or clear unknown work.";
  }finally{pluginHoldBusy[workspaceId]=false;}
 }
 async function checkPluginGoalScope(runId:string){
  const workspaceId=current.id;
  if(!nativeDesktop||!mountedSlots.includes(workspaceId)||
     !bookmarkAvailable[workspaceId]||pluginPreflightBusy[workspaceId])return;
  pluginPreflightBusy[workspaceId]=true;
  delete pluginPreflightNotice[workspaceId];
  pluginPreflightRun[workspaceId]=runId;
  try{
   const result=await invoke<{
    source:string;status:string;workspaceId:string;runId:string;
    codexSourceReviewed:boolean;chatBookmarkMatched:boolean;
    oauthVerified:boolean;operatorChatApproved:boolean;
    chatSessionVerified:boolean;pluginAuthorized:boolean;
    sent:boolean;qa:string;nextPromptAllowed:boolean;
   }>("chat_plugin_scope_preflight",{workspaceId,runId});
   if(result.source!=="NATIVE_CHAT_PLUGIN_SOURCE_PREFLIGHT"||
      result.status!=="OAUTH_AND_OPERATOR_BINDING_REQUIRED"||
      result.workspaceId!==workspaceId||result.runId!==runId||
      result.codexSourceReviewed!==true||result.chatBookmarkMatched!==true||
      result.oauthVerified!==false||result.operatorChatApproved!==false||
      result.chatSessionVerified!==false||result.pluginAuthorized!==false||
      result.sent!==false||result.nextPromptAllowed!==false||
      result.qa!=="NOT_EXECUTED")throw Error("INVALID_PLUGIN_SCOPE_PREFLIGHT");
   pluginPreflightNotice[workspaceId]=
    "Native goal and saved chat URL matched at check time. OAuth identity and plugin-specific approval are still required; no message sent.";
  }catch{
   pluginPreflightNotice[workspaceId]=
    "Preflight blocked: native goal review, repository source or saved chat URL could not be verified. Nothing was sent.";
  }finally{pluginPreflightBusy[workspaceId]=false;}
 }
 async function copyManualDraft(){
  const id=current.id;
  const draft=manualDrafts[id];
  if(!draft)return;
  if(navigator.clipboard?.writeText){
   try{
    await navigator.clipboard.writeText(draft);
    manualDraftNotices[id]="Draft copied. Review and paste it manually; LazyPrompting has not sent it.";
    return;
   }catch{/* Some desktop contexts do not grant clipboard access. */}
  }
  if(current.id===id){manualDraftArea?.focus();manualDraftArea?.select();}
  manualDraftNotices[id]="Clipboard access unavailable. Select the text and press Ctrl+C to copy.";
 }
 async function inspectPublicGitHub(){
  const id=current.id;
  if(githubBusy[id])return;
  const repository=(githubRepos[id]??"").trim();
  const branch=(githubBranches[id]??"").trim();
  if(!validPublicBinding({workspaceId:id,repository,branch})){
   githubResults[id]={status:"BLOCKED",reason:"Enter a valid owner/repo and branch."};
   return;
  }
  // This UI represents one repository per workspace. Never silently bind
  // the same repository to two different workspaces.
  if(repositoryAlreadyAssigned({workspaceId:id,repository,
      assignments:Object.fromEntries(Object.entries(githubScopeKeys)
       .map(([slot,key])=>[slot,key.split("@")[0]]))})){
   githubResults[id]={status:"BLOCKED",reason:"Repository is already assigned to another workspace."};
   return;
  }
  const key=repository+"@"+branch;
  const baseline=githubScopeKeys[id]===key?githubBaselines[id]??null:null;
  githubBusy[id]=true;
  try {
   const result=await readPublicGitHubProgress({workspaceId:id,repository,branch,baseSha:baseline});
   // Discard stale requests after an edit or workspace rebind.
   if((githubRepos[id]??"").trim()!==repository||(githubBranches[id]??"").trim()!==branch)return;
   if(result.status==="BASELINE_PINNED"){
    githubBaselines[id]=result.baseSha;
    githubScopeKeys[id]=key;
   }else if(githubScopeKeys[id]!==key){
    delete githubBaselines[id];
    delete githubScopeKeys[id];
   }
   githubResults[id]={status:result.status,headSha:result.headSha,changed:result.changed,
    commits:result.commits,reason:result.reason};
  } catch {
   githubResults[id]={status:"UNKNOWN",reason:"Unable to read GitHub."};
  }finally{githubBusy[id]=false;}
 }
 function applyTabs(id:string,r:TabReceipt){
  if(r?.source!=="NATIVE_TAB_REGISTRY"||r.workspaceId!==id||
     !Array.isArray(r.tabs)||r.tabs.length>3||
     r.tabs.some(x=>!/^tab-0[1-3]$/.test(x))||
     new Set(r.tabs).size!==r.tabs.length||
     (r.activeTab!=="main"&&!r.tabs.includes(r.activeTab)))
   throw Error("INVALID_TAB_RECEIPT");
  tabs[id]=r;
 }
 async function refreshTabs(id:string){
  try{applyTabs(id,await invoke<TabReceipt>("browser_tabs_snapshot",{workspaceId:id}));}
  catch{tabWarnings[id]="Tab state unavailable.";}
 }
 async function tabAction(command:"open_support_tab"|"select_browser_tab"|"close_support_tab",tabId?:string,address?:string){
  const id=current.id,b=bounds();
  if(!nativeDesktop||!mountedSlots.includes(id)||tabBusy[id]||zoomBusy[id]||!b)return false;
  if(findBusy[id])return false;
  if(findOpen[id])await closeFind();
  tabBusy[id]=true;
  try{
   const args={workspaceId:id,bounds:b,...(tabId?{tabId}:{}),...(address?{address}:{})};
   applyTabs(id,await invoke<TabReceipt>(command,args));
   delete observationStatus[id];delete observationText[id];
   // Hidden panels hydrate when opened; tab actions already invalidate
   // the previous observation and native admission remains authoritative.
   if(observationOpen[id]&&browserPanel[id]==="activity"&&showDiagnostics)
    void refreshObservation(id);
   if(browserPanel[id]==="downloads")void refreshDownloads(id);
   // Native tab transitions also cancel any pending observation approval.
   // Any tab transition invalidates a previously offered manual retry.
   delete failedNavigation[id];
   if(command==="close_support_tab"&&tabId){
    if(cleanupReviewTab[id]===tabId)delete cleanupReviewTab[id];
    delete tabZoom[zoomKey(id,tabId)];
    browserLoads=clearBrowserTabState(browserLoads,id,tabId);
   }
   if(command==="open_support_tab"){
    delete tabZoom[zoomKey(id,tabs[id]?.activeTab??"main")];
    browserLoads=clearBrowserTabState(browserLoads,id,tabs[id]?.activeTab??"main");
   }
   if(address)browserAddresses[id]=address;
   else {
    // Switching a tab does not fire a page-load event.
    try {
     const result=await invoke<{workspaceId:string;url:string}>(
      "browser_active_action",{workspaceId:id,action:"location"});
     if(result.workspaceId===id&&typeof result.url==="string")
      browserAddresses[id]=result.url;
    }catch{/* Unknown address must not be invented. */}
   }
   if(command==="open_support_tab"&&address===popupOffers[id]){
    delete popupOffers[id];
   }
   if(command==="open_support_tab")void refreshPendingOffer(id);
   tabWarnings[id]="";
   return true;
  }catch{tabWarnings[id]="Tab operation unavailable.";return false;}
  finally{tabBusy[id]=false;}
 }
 async function refreshPendingOffer(id:string){
  if(!nativeDesktop||!/^workspace-(0[1-9]|10)$/.test(id))return;
  try{
   const r=await invoke<{workspaceId:string;source:string;operatorRequired:boolean;
    nextPromptAllowed:boolean;offer:null|{url:string;reason:string}}>(
    "browser_pending_tab_offer",{workspaceId:id});
   if(r?.workspaceId!==id||r.source!=="NATIVE_TAB_OFFER_REGISTRY"||
      r.operatorRequired!==true||r.nextPromptAllowed!==false||
      (r.offer!==null&&(typeof r.offer!=="object"||
       !["MCP_OPEN","WEBVIEW_POPUP"].includes(r.offer.reason)||
       typeof r.offer.url!=="string"||
       resolveBrowserAddress(r.offer.url)!==r.offer.url)))
     throw Error("INVALID_TAB_OFFER_SNAPSHOT");
   if(r.offer)popupOffers[id]=r.offer.url;
   else delete popupOffers[id];
  }catch{tabWarnings[id]="Unable to read the current native tab offer.";}
 }
 async function dismissPendingOffer(){
  const id=current.id,expectedUrl=popupOffers[id];
  if(!nativeDesktop||!expectedUrl)return;
  try{
   await invoke("dismiss_browser_tab_offer",{workspaceId:id,expectedUrl});
   await refreshPendingOffer(id);
  }catch{
   await refreshPendingOffer(id);
   tabWarnings[id]="Tab offer changed or could not be dismissed.";
  }
 }
 function openTab(address="https://www.bing.com/"){
  const safe=resolveBrowserAddress(address);
  if(!safe){tabWarnings[current.id]="Invalid tab URL.";return;}
  void tabAction("open_support_tab",undefined,safe);
 }
 async function refreshSavedTabs(id:string){
  if(!nativeDesktop)return;
  try{
   const r=await invoke<{workspaceId:string;status:string;source:string;urls:string[]}>(
    "read_saved_browser_tabs",{workspaceId:id});
   if(r.workspaceId!==id||r.source!=="LOCAL_SUPPORT_URL_SNAPSHOT_ONLY"||
      !["AVAILABLE","NOT_FOUND"].includes(r.status)||!Array.isArray(r.urls)||
      r.urls.length>3)throw Error("INVALID_SAVED_TAB_SNAPSHOT");
   savedTabAvailability[id]=r.status==="AVAILABLE";
  }catch{savedTabAvailability[id]=false;}
 }
 async function saveTabs(){
  const id=current.id;
  if(!nativeDesktop||!mountedSlots.includes(id)||tabBusy[id]||tabSessionBusy[id])return;
  tabSessionBusy[id]=true;
  tabBusy[id]=true;
  try{
   const r=await invoke<{workspaceId:string;status:string;source:string}>(
    "save_browser_tabs",{workspaceId:id});
   if(r.workspaceId!==id||r.status!=="SAVED"||
      r.source!=="LOCAL_SUPPORT_URL_SNAPSHOT_ONLY")throw Error("INVALID_SAVE_RECEIPT");
   savedTabAvailability[id]=true;
   tabWarnings[id]="URLs saved. Review paths for sensitive details; main chat tab was not copied.";
  }catch{tabWarnings[id]="Save failed. Use HTTPS supporting pages without query or fragment.";}
  finally{tabSessionBusy[id]=false;tabBusy[id]=false;}
 }
 async function restoreTabs(){
  const id=current.id,b=bounds();
  if(!nativeDesktop||!mountedSlots.includes(id)||!b||tabBusy[id]||tabSessionBusy[id])return;
  tabSessionBusy[id]=true;
  tabBusy[id]=true;
  try{
   const r=await invoke<{workspaceId:string;status:string;source:string;urls:string[];
    chatVerified:boolean;nextPromptAllowed:boolean}>(
    "read_saved_browser_tabs",{workspaceId:id});
   if(r.workspaceId!==id||r.source!=="LOCAL_SUPPORT_URL_SNAPSHOT_ONLY"||
      r.status!=="AVAILABLE"||!Array.isArray(r.urls)||!r.urls.length||r.urls.length>3||
      r.chatVerified!==false||r.nextPromptAllowed!==false)
    throw Error("INVALID_RESTORATION_SCOPE");
   const before=await invoke<TabReceipt>("browser_tabs_snapshot",{workspaceId:id});
   applyTabs(id,before);
   if(before.tabs.length){tabWarnings[id]="Close current supporting tabs first.";return;}
   for(const url of r.urls){
    if(typeof url!=="string"||resolveBrowserAddress(url)!==url)
     throw Error("INVALID_RESTORATION_URL");
    applyTabs(id,await invoke<TabReceipt>("open_support_tab",
      {workspaceId:id,address:url,bounds:b}));
   }
   tabWarnings[id]="Saved tabs reopened; login and page content not verified.";
  }catch{tabWarnings[id]="Restore incomplete or unavailable. Review tabs; no automatic retry.";}
  finally{tabSessionBusy[id]=false;tabBusy[id]=false;}
 }
 const zoomKey=(workspace:string,tabId:string)=>workspace+":"+tabId;
 const zoomLevels=[75,100,125,150];
 function zoomNow(){
  const id=current.id,tabId=tabs[id]?.activeTab??"main";
  return tabZoom[zoomKey(id,tabId)]??100;
 }
 async function setBrowserZoom(level:number){
  const id=current.id,tabId=tabs[id]?.activeTab??"main";
  if(!nativeDesktop||!mountedSlots.includes(id)||tabBusy[id]||zoomBusy[id]||
     !zoomLevels.includes(level))return;
  zoomBusy[id]=true;
  try{
   const r=await invoke<{workspaceId:string;tabId:string;level:number;
    status:string;source:string;nextPromptAllowed:boolean}>(
    "browser_active_zoom",{workspaceId:id,level});
   if(r.workspaceId!==id||r.tabId!==tabId||r.level!==level||
      r.status!=="ZOOM_REQUESTED"||r.source!=="NATIVE_WEBVIEW"||
      r.nextPromptAllowed!==false)throw Error("INVALID_ZOOM_RECEIPT");
   tabZoom[zoomKey(id,tabId)]=level;
   tabWarnings[id]="Zoom requested. Actual page rendering is not verified.";
  }catch{tabWarnings[id]="Could not change browser zoom.";}
  finally{zoomBusy[id]=false;}
 }
 function stepBrowserZoom(direction:-1|1){
  const now=zoomNow();
  const next=zoomLevels.indexOf(now)+direction;
  if(next>=0&&next<zoomLevels.length)void setBrowserZoom(zoomLevels[next]);
 }
 function acceptBookmarks(id:string,r:{workspaceId:string;urls:string[];source:string;
    nextPromptAllowed:boolean;chatVerified:boolean}){
  if(r?.workspaceId!==id||r.source!=="NATIVE_LOCAL_SUPPORT_BOOKMARKS"||
     r.nextPromptAllowed!==false||r.chatVerified!==false||
     !Array.isArray(r.urls)||r.urls.length>20||new Set(r.urls).size!==r.urls.length||
     r.urls.some(url=>safeHistoryUrl(url)!==url))throw Error("INVALID_BOOKMARK_LIST");
  browserBookmarks[id]=r.urls;
 }
 async function refreshBrowserBookmarks(id:string){
  if(!nativeDesktop||bookmarkListBusy[id])return;
  bookmarkListBusy[id]=true;
  try{
   const r=await invoke<{workspaceId:string;urls:string[];source:string;
    nextPromptAllowed:boolean;chatVerified:boolean}>("list_browser_bookmarks",{workspaceId:id});
   acceptBookmarks(id,r);
  }catch{tabWarnings[id]="Could not read supporting-page bookmarks.";}
  finally{bookmarkListBusy[id]=false;}
 }
 async function addCurrentBookmark(){
  const id=current.id;
  if(!nativeDesktop||!mountedSlots.includes(id)||tabBusy[id]||
     bookmarkListBusy[id]||tabs[id]?.activeTab==="main")return;
  bookmarkListBusy[id]=true;
  try{
   const r=await invoke<{workspaceId:string;urls:string[];source:string;
    nextPromptAllowed:boolean;chatVerified:boolean}>("add_browser_bookmark",{workspaceId:id});
   acceptBookmarks(id,r);
   tabWarnings[id]="Supporting-page bookmark saved. Review URL paths for sensitive information.";
  }catch{tabWarnings[id]="Cannot bookmark this page. Use a supporting HTTPS tab without query or fragment.";}
  finally{bookmarkListBusy[id]=false;}
 }
 async function deleteBookmark(url:string){
  const id=current.id;
  if(!nativeDesktop||bookmarkListBusy[id]||!browserBookmarks[id]?.includes(url))return;
  bookmarkListBusy[id]=true;
  try{
   const r=await invoke<{workspaceId:string;urls:string[];source:string;
    nextPromptAllowed:boolean;chatVerified:boolean}>(
     "remove_browser_bookmark",{workspaceId:id,url});
   acceptBookmarks(id,r);
  }catch{tabWarnings[id]="Could not remove bookmark.";}
  finally{bookmarkListBusy[id]=false;}
 }
 function openLibraryUrl(url:string){
  if(safeHistoryUrl(url)!==url)return;
  if((tabs[current.id]?.activeTab??"main")==="main")openTab(url);
  else void browserAction("navigate",url);
 }
 function showFind(){
  const id=current.id;
  if(!nativeDesktop||!mountedSlots.includes(id))return;
  findOpen[id]=true;
  findTab[id]=tabs[id]?.activeTab??"main";
  findNotice[id]="Enter a term to request native WebView2 search.";
  void tick().then(()=>findInput?.focus());
 }
 async function requestFind(action:"start"|"next"|"previous"|"stop"){
  const id=current.id;
  if(!nativeDesktop||!mountedSlots.includes(id)||findBusy[id]||tabBusy[id])return;
  if(findTab[id]!== (tabs[id]?.activeTab??"main")){
   findNotice[id]="Search belongs to another tab. Reopen Find.";return;
  }
  const query=action==="start"?findQuery[id]?.trim():undefined;
  if(action==="start"&&(!query||query.length>128||
    [...query].some(c=>c.charCodeAt(0)<32))){
   findNotice[id]="Enter a search term of 1–128 characters.";return;
  }
  findBusy[id]=true;
  try{
   const result=await invoke<{workspaceId:string;status:string;source:string;
     nextPromptAllowed:boolean;resultVerified:boolean}>(
     "browser_find",{workspaceId:id,action,...(query?{query}:{})});
   if(result.workspaceId!==id||result.status!=="FIND_REQUESTED"||
      result.source!=="NATIVE_WEBVIEW_FIND"||
      result.nextPromptAllowed!==false||result.resultVerified!==false)
    throw Error("INVALID_NATIVE_FIND_RECEIPT");
   findNotice[id]=action==="stop"?"Find stopped (requested).":
     "Native Find requested; match count is not verified.";
  }catch{findNotice[id]="Native Find unavailable or request rejected.";}
  finally{findBusy[id]=false;}
 }
 async function closeFind(){
  const id=current.id;
  if(findOpen[id]&&findTab[id]===(tabs[id]?.activeTab??"main"))
   await requestFind("stop");
  findOpen[id]=false;
  delete findQuery[id];
  delete findTab[id];
 }
 function applyDownloadSnapshot(id:string,r:DownloadSnapshot){
  if(r?.workspaceId!==id||r.source!=="NATIVE_ONE_SHOT_DOWNLOAD_GATE"||
     typeof r.armed!=="boolean"||r.nextPromptAllowed!==false||
     !Array.isArray(r.records)||r.records.length>20||
     r.records.some(x=>x.workspaceId!==id||
       !["REQUESTED","BLOCKED","FINISHED_UNVERIFIED","FAILED"].includes(x.status)||
       (x.fileName!==null&&
         (typeof x.fileName!=="string"||
          !/^download-[a-f0-9]{32}\.bin$/.test(x.fileName)))))
   throw Error("INVALID_DOWNLOAD_SNAPSHOT");
  downloads[id]=r;
 }
 async function refreshDownloads(id:string){
  if(!nativeDesktop||downloadBusy[id])return;
  downloadBusy[id]=true;
  try{
   const r=await invoke<DownloadSnapshot>("browser_download_status",{workspaceId:id});
   applyDownloadSnapshot(id,r);
   downloadMessage[id]="Native download observations only; no file safety verification.";
  }catch{downloadMessage[id]="Download status unavailable.";}
  finally{downloadBusy[id]=false;}
 }
 async function downloadPermission(action:"arm_browser_download"|"cancel_browser_download_arm"){
  const id=current.id;
  if(!nativeDesktop||downloadBusy[id]||!mountedSlots.includes(id))return;
  if(action==="arm_browser_download" &&
    (!tabs[id]||tabs[id].activeTab==="main"))return;
  downloadBusy[id]=true;
  try{
   const r=await invoke<DownloadSnapshot>(action,{workspaceId:id});
   applyDownloadSnapshot(id,r);
   downloadMessage[id]=r.armed
     ?"One same-origin HTTPS download armed for this supporting tab. Cross-site download URLs are blocked."
     :"Pending download approval cancelled.";
  }catch{
   downloadMessage[id]="Request rejected. Select an HTTPS supporting tab or cancel another approval.";
  }finally{downloadBusy[id]=false;}
 }
 async function inspectSitePermissions(id:string){
  if(!nativeDesktop||permissionsBusy[id])return;
  permissionsBusy[id]=true;
  try{
   const r=await invoke<PermissionSnapshot>("browser_site_permission_status",{workspaceId:id});
   if(r?.workspaceId!==id||r.policy!=="DENY_NEW_REQUESTS"||
      r.source!=="NATIVE_WEBVIEW_PERMISSION_POLICY"||
      r.nextPromptAllowed!==false||!Array.isArray(r.events)||r.events.length>20||
      r.events.some(x=>x.status!=="DENIED"||
       !["Microphone","Camera","Geolocation","Notifications",
        "ClipboardRead","DisplayCapture","Midi","Sensors","LocalFonts",
        "WindowManagement","PointerLock","AutomaticDownloads",
        "FileSystemAccess","Autoplay","MediaKeySystemAccess","Other"]
        .includes(x.permission)))throw Error("INVALID_PERMISSION_SNAPSHOT");
   permissionSnapshots[id]=r;
   permissionsNotice[id]="New permission requests are denied. Saved browser-site decisions are not inspected.";
  }catch{
   permissionsNotice[id]="Native site-permission status unavailable.";
  }finally{permissionsBusy[id]=false;}
 }
 function toggleObservation(){
  const id=current.id;
  observationOpen[id]=!observationOpen[id];
  // Eligibility is read-only; opening a panel never captures page content.
  if(observationOpen[id])void refreshObservation(id);
 }
 function acceptObservationStatus(id:string,r:ObservationStatus){
  if(r?.workspaceId!==id||r.source!=="NATIVE_BROWSER_OBSERVATION"||
    typeof r.armed!=="boolean"||r.readOnly!==true||r.nextPromptAllowed!==false||
    typeof r.tabId!=="string"||!(/^(tab-0[1-3])?$/.test(r.tabId))||
    !(r.recipient===null||r.recipient==="desktop"||r.recipient==="mcp")||
    !(r.eligibleOrigin===null||
      (typeof r.eligibleOrigin==="string"&&r.eligibleOrigin.startsWith("https://")&&
       r.eligibleOrigin.length<256))||
    !(r.pageFingerprint===null||
      (typeof r.pageFingerprint==="string"&&/^[a-f0-9]{64}$/.test(r.pageFingerprint)))||
    (r.eligibleOrigin===null)!==(r.pageFingerprint===null)||
    (r.armed?(r.recipient===null||!r.tabId):(r.recipient!==null||!!r.tabId)))
   throw Error("INVALID_OBSERVATION_STATUS");
  observationStatus[id]=r;
 }
 async function refreshObservation(id:string){
  if(!nativeDesktop||observationBusy[id])return;
  observationBusy[id]=true;
  try{
   acceptObservationStatus(id,
    await invoke<ObservationStatus>("browser_observation_status",{workspaceId:id}));
  }catch{observationNotice[id]="Observation status unavailable.";}
  finally{observationBusy[id]=false;}
 }
 async function allowObservation(){
  const id=current.id;
  const expectedOrigin=observationStatus[id]?.eligibleOrigin;
  const expectedFingerprint=observationStatus[id]?.pageFingerprint;
  const recipient=observationRecipient[id]??"desktop";
  if(!nativeDesktop||!mountedSlots.includes(id)||observationBusy[id]||tabBusy[id]||
     !tabs[id]||tabs[id].activeTab==="main"||
     !expectedOrigin||!expectedFingerprint)return;
  observationBusy[id]=true;
  try{
   const result=await invoke<ObservationStatus>("browser_observation_arm",{
    workspaceId:id,recipient,expectedOrigin,expectedFingerprint});
   acceptObservationStatus(id,result);
   if(!result.armed||result.recipient!==recipient||
     result.eligibleOrigin!==expectedOrigin||
     result.pageFingerprint!==expectedFingerprint)
    throw Error("INVALID_OBSERVATION_GRANT");
   delete observationText[id];
   observationNotice[id]=recipient==="desktop"
    ?"One snapshot approved for the desktop only, expiring in 60 seconds."
    :"One snapshot approved for the authenticated workspace MCP/CLI owner only, expiring in 60 seconds.";
  }catch{
   delete observationStatus[id];
   observationNotice[id]="Approval rejected or page changed. Review the site and refresh eligibility.";
  }finally{
   observationBusy[id]=false;
   if(!observationStatus[id]?.armed)void refreshObservation(id);
  }
 }
 async function readObservation(){
  const id=current.id,tabId=tabs[id]?.activeTab??"main";
  if(!nativeDesktop||!mountedSlots.includes(id)||observationBusy[id]||
     tabId==="main"||!observationStatus[id]?.armed||
     observationStatus[id].recipient!=="desktop")return;
  observationBusy[id]=true;
  try{
   const r=await invoke<ObservationResult>("browser_observe",{
    workspaceId:id,mode:observationMode[id]??"compact"});
   if(r?.workspaceId!==id||r.tabId!==tabId||
      !["compact","delta"].includes(r.mode)||r.source!=="NATIVE_WEBVIEW2_AX_CDP"||
      r.status!=="OBSERVED_UNVERIFIED_PAGE_CONTENT"||
      r.readOnly!==true||r.nextPromptAllowed!==false||r.resultVerified!==false||
      r.snapshotLocalRefs!==false||r.displayIndexesOnly!==true||
      r.untrustedPageContent!==true||
      r.treeDepthLimit!==12||typeof r.content!=="string"||r.content.length>4096||
      !Number.isInteger(r.outputBytes)||r.outputBytes<0||r.outputBytes>4096||
      !Number.isInteger(r.items)||r.items<0||r.items>36||typeof r.truncated!=="boolean")
     throw Error("INVALID_OBSERVATION_RESULT");
   observationText[id]=r.content||"(no relevant accessible controls observed)";
   observationNotice[id]=r.truncated
     ?"Snapshot capped at 4096 bytes. Display indices are not actions."
     :"Untrusted page labels only. Numbered lines are display indices, not click targets.";
  }catch{
   delete observationText[id];
   observationNotice[id]="Read failed or tab/approval changed. Grant was not reused.";
  }finally{
   observationBusy[id]=false;void refreshObservation(id);
  }
 }
 async function cancelObservation(){
  const id=current.id;
  if(!nativeDesktop||observationBusy[id])return;
  observationBusy[id]=true;
  try{
   acceptObservationStatus(id,
    await invoke<ObservationStatus>("browser_observation_cancel",{workspaceId:id}));
   observationNotice[id]="Pending grant cancelled.";
  }catch{observationNotice[id]="Unable to cancel observation grant.";}
  finally{delete observationText[id];observationBusy[id]=false;}
 }
 async function refreshCompanionSignal(id:string=current.id){
  if(!nativeDesktop||!mountedSlots.includes(id)||companionSignalBusy[id])return;
  const epoch=companionEpoch[id]??0;
  companionSignalBusy[id]=true;
  try{
   const receipt=await invoke<{
    source:string;workspaceId:string;state:string;signal:CompanionSignal|null;
    retryAvailable:boolean;deliveryVerified:boolean;resultVerified:boolean;
    nextPromptAllowed:boolean
   }>("operator_companion_status",{workspaceId:id});
   const allowed=new Set(["none","limit","error","possible-usage","possible-chat",
    "newchat-error","switch","soon","cleanup-unknown","cleanup-retained"]);
   if(receipt?.source!=="UNVERIFIED_NATIVE_COMPANION_UI"||
      receipt.workspaceId!==id||
      !["OBSERVED","UNAVAILABLE"].includes(receipt.state)||
      typeof receipt.retryAvailable!=="boolean"||
      receipt.deliveryVerified!==false||receipt.resultVerified!==false||
      receipt.nextPromptAllowed!==false||
      (receipt.state==="OBSERVED"&&!allowed.has(receipt.signal??""))||
      (receipt.state==="UNAVAILABLE"&&receipt.signal!==null)||
      (receipt.retryAvailable&&(receipt.state!=="OBSERVED"||receipt.signal!=="error")))
    throw Error("COMPANION_UI_STATUS_INVALID");
   if(mountedSlots.includes(id)&&(companionEpoch[id]??0)===epoch)
    companionSignals[id]=receipt.state==="OBSERVED"?
      (receipt.signal as CompanionSignal):"UNAVAILABLE";
  }catch{
   if(mountedSlots.includes(id)&&(companionEpoch[id]??0)===epoch)
    companionSignals[id]="UNAVAILABLE";
  }finally{companionSignalBusy[id]=false;}
 }
 async function inspectChatStatus(id:string=current.id){
  if(!nativeDesktop||checkingChatStatus[id]||operatorSending[id]||!mountedSlots.includes(id))return;
  const epoch=companionEpoch[id]??0;
  const watch=chatWatching[id];
  const isCurrent=()=>mountedSlots.includes(id)&&
   (companionEpoch[id]??0)===epoch&&chatWatching[id]===watch&&!operatorSending[id];
  checkingChatStatus[id]=true;
  try {
   const receipt=await invoke<{workspaceId:string;state:string;source:string;
    deliveryVerified:boolean;resultVerified:boolean;nextPromptAllowed:boolean}>(
    "operator_chat_status",{workspaceId:id});
   if(receipt.workspaceId!==id||receipt.source!=="UNVERIFIED_NATIVE_WEBVIEW_UI"||
      receipt.deliveryVerified!==false||receipt.resultVerified!==false||
      receipt.nextPromptAllowed!==false||
      !["WAITING","GENERATING","POSSIBLY_COMPLETED","ERROR","UNKNOWN"].includes(receipt.state))
    throw Error("INVALID_CHAT_STATUS_RECEIPT");
   // Close/reopen, main navigation or a stopped/restarted watch invalidates
   // the old asynchronous read. Never apply it to the new watch.
   if(!isCurrent())return;
   responseHints[id]=receipt.state as "WAITING"|"GENERATING"|"POSSIBLY_COMPLETED"|"ERROR"|"UNKNOWN";
   if(watch){
    if(!["WAITING","GENERATING"].includes(receipt.state)){
     delete chatWatching[id];
     chatWatchNotice[id]=receipt.state==="POSSIBLY_COMPLETED"
      ?"The chat may have finished generating. Review the visible reply and paste it to prepare the next reviewed draft. No automatic response was sent."
      :receipt.state==="ERROR"
      ?"The chat interface reported an error. Inspect the conversation; no automatic retry."
      :"Chat status is uncertain. Inspect the conversation; no automatic retry.";
    }else{
     const now=Date.now();
     const delay=nextChatWatchDelay(receipt.state,watch.checks+1,now-watch.startedAt);
     if(delay===null){
      delete chatWatching[id];
      responseHints[id]="UNKNOWN";
      chatWatchNotice[id]="Monitoring time limit reached. Review the original chat before another action.";
     }else{
      chatWatching[id]={startedAt:watch.startedAt,dueAt:now+delay,checks:watch.checks+1};
     }
    }
   }
  } catch {
   if(!isCurrent())return;
   responseHints[id]="UNKNOWN";
   if(watch){
    delete chatWatching[id];
    chatWatchNotice[id]="Status unavailable; inspect the original chat before another action.";
   }
  }
  finally {checkingChatStatus[id]=false;scheduleChatWatch?.();}
 }
 async function sendReviewedDraftOnce(){
  const id=current.id;
  const draft=manualDrafts[id];
  if(!nativeDesktop||mounting||operatorSending[id]||continuationBusy[id]||chatWatching[id]||!mountedSlots.includes(id)||!draft)return;
  if(rolloverStatuses[id]?.sendBlocked===true){
   manualDraftNotices[id]="This chat is confirmed full, reached the reported 4M guard, or is prepared for rollover. Review New Chat recovery.";
   return;
  }
  operatorSending[id]=true;
  try {
   const receipt=await invoke<{status:string;workspaceId:string;sent:boolean}>("operator_send_once",{workspaceId:id,text:draft});
   if(receipt.workspaceId!==id||receipt.status!=="UI_ACTION_REQUESTED"||receipt.sent!==false)
    throw Error("INVALID_OPERATOR_SEND_RECEIPT");
   responseHints[id]="WAITING";
   operatorAttemptStatus[id]="REVIEW_REQUIRED";
   startChatWatch(id);
   manualDraftNotices[id]="Send action requested once; watching generation hints. Confirm the message appeared in the chat service. Delivery is not verified.";
  } catch(error) {
   responseHints[id]="UNKNOWN";
   operatorAttemptStatus[id]="UNKNOWN";
   delete chatWatching[id];
   const reason=String(error);
   if(reason.includes("OPERATOR_CHAT_FULL_CONFIRMED")||
      reason.includes("OPERATOR_CHAT_ESTIMATE_CAP_HOLD"))void refreshRolloverStatus(id);
    manualDraftNotices[id]=reason.includes("OPERATOR_CHAT_FULL_CONFIRMED")
    ?"Native blocked sending to the confirmed-full chat; inspect any pending outbox attempt before recovery."
    :reason.includes("OPERATOR_CHAT_ESTIMATE_CAP_HOLD")
    ?"Native blocked sending at the operator-reported 4M planning threshold. Prepare New Chat; this is not an official chat service limit."
    :reason.includes("OUTBOX_LOCK_BUSY")
    ?"The local outbox is busy or held. Check interrupted-state recovery before another attempt; nothing was resent."
    :reason.includes("OPERATOR_PROMPT_ALREADY_ATTEMPTED")
    ?"This exact prompt already has a durable send-attempt record. Inspect the original conversation; do not retry."
    :reason.includes("WORKSPACE_PROMPT_PENDING")||reason.includes("WORKSPACE_BROWSER_ACTION_PENDING")
    ?"Another workspace action is pending. Review that action before trying another prompt."
    :reason.includes("OPERATOR_SAVE_CHAT_BOOKMARK_FIRST")
     ?"Save the exact existing conversation link in this workspace before sending."
     :reason.includes("OPERATOR_EXISTING_CHAT_REQUIRED")
     ?"Open an ordinary, existing conversation and save its link before sending."
     :reason.includes("OPERATOR_CHAT_BOOKMARK_MISMATCH")
     ?"A different conversation is shown. Inspect the intended chat and saved link before another attempt."
     :"Send was rejected or its outcome is unknown. Inspect the actual conversation before another action.";
  } finally {
   operatorSending[id]=false;
   if(browserPanel[id]==="activity")void refreshOperatorAttemptStatus(id);
   scheduleChatWatch?.();
  }
 }
 async function refreshOperatorAttemptStatus(id:string=current.id){
  if(!nativeDesktop||operatorAttemptBusy[id])return;
  operatorAttemptBusy[id]=true;
  try{
   const receipt=await invoke<{workspaceId:string;source:string;
    status:string;reviewRequired:boolean;deliveryVerified:boolean;
    resultVerified:boolean;nextPromptAllowed:boolean}>(
    "operator_chat_attempt_status",{workspaceId:id});
   if(receipt.workspaceId!==id||
      receipt.source!=="NATIVE_OPERATOR_OUTBOX_STATUS"||
      !["NO_PENDING","REVIEW_REQUIRED","AMBIGUOUS_HOLD"].includes(receipt.status)||
      receipt.reviewRequired!==(receipt.status==="REVIEW_REQUIRED")||
      receipt.deliveryVerified!==false||receipt.resultVerified!==false||
      receipt.nextPromptAllowed!==false)
    throw Error("OPERATOR_ATTEMPT_STATUS_INVALID");
   operatorAttemptStatus[id]=receipt.status as
    "NO_PENDING"|"REVIEW_REQUIRED"|"AMBIGUOUS_HOLD";
  }catch{
   operatorAttemptStatus[id]="UNKNOWN";
  }finally{operatorAttemptBusy[id]=false;}
 }
 async function prepareNextDraft(){
  const id=current.id,expected=nativeDraftFingerprints[id];
  if(continuationBusy[id]||operatorSending[id])return;
  if(!nativeDesktop||!expected){
   continuationNotices[id]="A current native draft is required. Review the handoff before continuing.";
   return;
  }
  const preview=prepareOperatorContinuation({workspaceId:id,priorDraft:manualDrafts[id],
   reply:manualReplies[id],nextAction:nextActions[id]});
  if(!preview.ready){
   continuationNotices[id]="Paste a valid reply from this workspace before continuing.";
   return;
  }
  continuationBusy[id]=true;
  try{
   // Native inbox atomically replaces one Code Mode-originated draft.
   // No independent UI-only continuation or dismiss/recreate gap exists.
   const receipt=await invoke<ManualDraftReceipt>("advance_manual_handoff",{
    workspaceId:id,expectedFingerprint:expected,reply:manualReplies[id],
    nextStep:nextActions[id]?.trim()||null
   });
   if(receipt.previousFingerprint!==expected||!acceptManualDraft(receipt))
    throw Error("MANUAL_CONTINUATION_RECONCILE_REQUIRED");
   continuationNotices[id]=preview.excerpted
    ?"Continuation draft ready. Some content was shortened; review the original conversation."
    :"Continuation draft ready for manual review. chat delivery and QA are not verified.";
   responseHints[id]="UNKNOWN";
   delete manualReplies[id];delete nextActions[id];
  }catch{
   // A failed native request can have applied its effect. Re-read once,
   // never resend automatically or discard the pasted operator reply.
   void refreshPendingManualHandoff(id);
   continuationNotices[id]="Outcome unknown. Inspect the native draft and original chat before another action.";
  }finally{
   continuationBusy[id]=false;
   if(browserPanel[id]==="activity")void refreshOperatorAttemptStatus(id);
  }
 }
 // Explicit operator recovery when a durable Send once attempt survived
 // a crash but the session-memory draft did not. The native host requires
 // the exact bookmarked chat and OS confirmation; no chat text is read.
 async function confirmHeldOperatorReview(){
  const id=current.id;
  if(!nativeDesktop||operatorReviewBusy[id]||operatorSending[id]||
     continuationBusy[id]||!bookmarkAvailable[id]||!mountedSlots.includes(id))return;
  operatorReviewBusy[id]=true;
  try{
   const receipt=await invoke<{workspaceId:string;status:string;
    deliveryVerified:boolean;resultVerified:boolean;nextPromptAllowed:boolean}>(
    "confirm_operator_chat_review",{workspaceId:id});
   if(receipt.workspaceId!==id||receipt.deliveryVerified!==false||
      receipt.resultVerified!==false||receipt.nextPromptAllowed!==false||
      !["REVIEWED_UNVERIFIED","NO_PENDING_OPERATOR_CHAT_ATTEMPT"].includes(receipt.status))
    throw Error("OPERATOR_REVIEW_INVALID_RECEIPT");
   operatorReviewNotice[id]=receipt.status==="REVIEWED_UNVERIFIED"
    ?"You marked this chat attempt reviewed. chat delivery, reply and QA remain unverified."
    :"No pending attempt was found. The chat reply remains unverified.";
   operatorAttemptStatus[id]="NO_PENDING";
  }catch{
   operatorReviewNotice[id]="Review could not be confirmed. The previous send may remain held; inspect the original chat and do not retry the prompt.";
  }finally{operatorReviewBusy[id]=false;}
 }
 // An interrupted lock is never silently deleted. Native Windows
 // ownership and operator approval are required for manual recovery.
 async function recoverInterruptedOutbox(){
  const id=current.id;
  if(!nativeDesktop||operatorLockBusy[id])return;
  operatorLockBusy[id]=true;
  try{
   const receipt=await invoke<{workspaceId:string;status:string;
    resultVerified:boolean;nextPromptAllowed:boolean}>(
     "recover_interrupted_operator_outbox",{workspaceId:id});
   if(receipt.workspaceId!==id||receipt.resultVerified!==false||
      receipt.nextPromptAllowed!==false||
      !["NO_LOCK","LOCK_RECOVERED"].includes(receipt.status))
    throw Error("OUTBOX_LOCK_RECOVERY_UNVERIFIED");
   operatorLockNotice[id]=receipt.status==="LOCK_RECOVERED"
    ?"An interrupted lock was recovered. Pending prompt holds remain unchanged; inspect them before another action."
    :"No interrupted outbox lock was found. Pending prompts remain subject to normal review.";
  }catch{
   operatorLockNotice[id]="No safe lock recovery was confirmed. An active, old-format or ambiguous lock must remain held.";
  }finally{
   operatorLockBusy[id]=false;
   if(browserPanel[id]==="activity"||!mountedSlots.includes(id))void refreshOperatorAttemptStatus(id);
  }
 }
 async function dismissManualDraft(){
  const id=current.id,fingerprint=nativeDraftFingerprints[id];
  if(continuationBusy[id]||operatorSending[id]||!fingerprint)return;
  continuationBusy[id]=true;
  try{
   if(!await clearNativeManualHandoff(id,fingerprint)){
    manualDraftNotices[id]="Draft dismissal not confirmed. Refresh the native inbox before another action.";
    return;
   }
   // Do not clear a newer draft that arrived while dismissing this one.
   if(nativeDraftFingerprints[id]!==fingerprint)return;
   delete nativeDraftFingerprints[id];delete manualDrafts[id];
   delete manualDraftNotices[id];
   delete manualReplies[id];delete nextActions[id];
   continuationNotices[id]="Draft closed by operator; chat result and QA not certified.";
  }finally{continuationBusy[id]=false;}
 }
 function checkRolloverFields(r:RolloverStatus|SavedRolloverStatus,id:string):boolean{
  return r?.workspaceId===id&&
   ["UNBOUND","ACTIVE","LONG_CHAT_ADVISORY","ROLLOVER_DUE","ESTIMATE_CAP_HOLD","FULL_CONFIRMED"].includes(r.state)&&
   (r.estimatedTokens===null||(Number.isSafeInteger(r.estimatedTokens)&&
    r.estimatedTokens>0&&r.estimatedTokens<=100000000))&&
   r.estimateSource===(r.estimatedTokens===null?"NONE":"OPERATOR_REPORTED")&&
   r.chatTurnVerified===false&&r.nextPromptAllowed===false&&
   typeof r.rolloverPrepared==="boolean"&&
   ["NONE","PENDING_REVIEW"].includes(r.cleanupState);
 }
 function checkRollover(r:RolloverStatus,id:string):boolean{
  return checkRolloverFields(r,id)&&r.source==="NATIVE_OPERATOR_CHAT_ROLLOVER"&&
   r.sendBlocked===(r.state==="FULL_CONFIRMED"||r.state==="ESTIMATE_CAP_HOLD"||r.rolloverPrepared);
 }
 async function refreshSavedRolloverStatus(id:string){
  if(!nativeDesktop||mountedSlots.includes(id)||rolloverBusy[id]||bookmarkBusy)return;
  rolloverBusy[id]=true;
  rolloverNotices[id]="Checking saved bookmark...";
  try{
   const r=await invoke<SavedRolloverStatus>("chat_rollover_status",{workspaceId:id,savedOnly:true});
   if(!checkRolloverFields(r,id)||r.source!=="NATIVE_BOOKMARK_OPERATOR_REPORT"||
      Object.keys(r).length!==14||
      r.chatIdentity!==(r.state==="UNBOUND"?"UNBOUND":"SAVED_BOOKMARK_ONLY")||
      r.sendBlocked!==true||r.sourceVerified!==false||r.resultVerified!==false||
      r.qa!=="NOT_EXECUTED"||
      (r.state==="UNBOUND"&&(r.estimatedTokens!==null||r.rolloverPrepared||r.cleanupState!=="NONE")))
    throw Error("INVALID_SAVED_ROLLOVER_STATUS");
   if(mountedSlots.includes(id))return;
   // Display only: never put a saved-only receipt in the live-view cache.
   rolloverNotices[id]="Saved bookmark only: "+r.state+
    (r.estimatedTokens===null?"":" · reported tokens: "+r.estimatedTokens.toLocaleString("en-US"))+
    (r.rolloverPrepared?" · rollover prepared":"")+
    (r.cleanupState==="PENDING_REVIEW"?" · previous chat review pending":"")+
    ". Session and delivery not verified; no permission to send.";
  }catch{
   if(!mountedSlots.includes(id))
    rolloverNotices[id]="Saved bookmark status unavailable. Keep the existing recovery holds.";
  }finally{
   rolloverBusy[id]=false;
   if(rolloverRefreshQueued[id]){
    delete rolloverRefreshQueued[id];
    if(mountedSlots.includes(id))void refreshRolloverStatus(id);
   }
  }
 }
 async function refreshRolloverStatus(id:string){
  if(!nativeDesktop||!mountedSlots.includes(id))return;
  if(rolloverBusy[id]){rolloverRefreshQueued[id]=true;return;}
  rolloverBusy[id]=true;
  try{
   const r=await invoke<RolloverStatus>("chat_rollover_status",{workspaceId:id});
   if(!checkRollover(r,id))throw Error("INVALID_ROLLOVER_STATUS");
   if(!mountedSlots.includes(id))return;
   const prior=rolloverStatuses[id];
   rolloverStatuses[id]=r;
   if(r.cleanupState!=="PENDING_REVIEW")delete cleanupReviewUrl[id];
   if(r.estimatedTokens!==null)tokenEstimateInputs[id]=String(r.estimatedTokens);
   else delete tokenEstimateInputs[id];
   if(prior?.state==="FULL_CONFIRMED"&&r.state==="ACTIVE"){
    delete codexRecoveryRequests[id];
    rolloverNotices[id]="New chat link bound locally. Review the Codex bootstrap and reconcile any pending send before continuing.";
   }
  }catch{
   if(mountedSlots.includes(id)){
    delete rolloverStatuses[id];
    rolloverNotices[id]="Conversation status unavailable. Inspect the bound chat before sending.";
   }
  }finally{
   rolloverBusy[id]=false;
   if(rolloverRefreshQueued[id]){
    delete rolloverRefreshQueued[id];
    if(mountedSlots.includes(id))void refreshRolloverStatus(id);
   }
  }
 }
 async function updateChatRollover(action:
  "RECORD_ESTIMATE"|"CONFIRM_FULL"|"PREPARE_ROLLOVER"|"CANCEL_ROLLOVER"):Promise<boolean>{
  const id=current.id;
  if(!nativeDesktop||rolloverBusy[id]||operatorSending[id]||mounting||
     !mountedSlots.includes(id)||!bookmarkAvailable[id])return false;
  let estimatedTokens:number|null=null;
  if(action==="RECORD_ESTIMATE"){
   estimatedTokens=parseReportedChatTokens(tokenEstimateInputs[id]??"");
   if(estimatedTokens===null){
    rolloverNotices[id]="Enter a token count such as 4,441,883 or Chat ~4.44M (max 100M). Source is operator-reported.";
    return false;
   }
  }
  rolloverBusy[id]=true;
  try{
   const r=await invoke<RolloverStatus>("update_chat_rollover",{
    workspaceId:id,action,estimatedTokens
   });
   if(!checkRollover(r,id)||
      (action==="CONFIRM_FULL"&&(r.state!=="FULL_CONFIRMED"||!r.rolloverPrepared))||
      (action==="PREPARE_ROLLOVER"&&!r.rolloverPrepared)||
      (action==="CANCEL_ROLLOVER"&&r.rolloverPrepared))
    throw Error("ROLLOVER_UPDATE_NOT_CONFIRMED");
   rolloverStatuses[id]=r;
   rolloverNotices[id]=action==="CONFIRM_FULL"
    ?"Chat marked full; new-chat preparation is active and native Send once is blocked."
    :action==="PREPARE_ROLLOVER"
    ?"New Chat prepared. Native Send once is held on Chat A. Finish Codex recovery, then save Chat B."
    :action==="CANCEL_ROLLOVER"
    ?"New Chat preparation cancelled. This does not undo a confirmed-full chat."
    :r.state==="ESTIMATE_CAP_HOLD"
    ?"Reported estimate reached 4M. Native Send once is blocked and New Chat preparation is active; no official chat service limit was measured."
    :r.state==="ROLLOVER_DUE"
    ?"Reported estimate reached 3.6M. Prepare New Chat and reconcile the GitHub checkpoint before the 4M planning stop."
    :r.state==="LONG_CHAT_ADVISORY"
    ?"Reported estimate reached 3.2M. Review the checkpoint; plan rollover before 4M."
    :"Token estimate saved locally; official chat service limits remain unknown.";
   return true;
  }catch{
   rolloverNotices[id]="Update not confirmed. Refresh the chat status before further action.";
   return false;
  }finally{rolloverBusy[id]=false;}
 }
 async function copyCodexRecoveryRequest(){
  const id=current.id;
  // One explicit operator action: prepare the saved Chat A and generate
  // the Codex bootstrap request. A failed native preparation does not
  // create a seemingly ready recovery prompt.
  if(!nativeDesktop||!bookmarkAvailable[id]||
     rolloverStatuses[id]?.cleanupState==="PENDING_REVIEW")return;
  if(!rolloverStatuses[id]?.rolloverPrepared){
   if(!await updateChatRollover("PREPARE_ROLLOVER"))return;
  }
  const repo=(githubRepos[id]??"").trim(),
   branch=(githubBranches[id]??"").trim();
  const scoped=validPublicBinding({workspaceId:id,repository:repo,branch});
  const source=scoped?
   "Repository: https://github.com/"+repo+"\nBranch: "+branch:
   "Repository/branch: recover from the approved goal or request missing scope.";
  const request=[
   "Prepare ONE new ordinary chat resume bootstrap for workspace "+id+".",
   "The previous conversation is being deliberately rolled over (it may be long or full). Do not send new prompts to that old chat.",
   source,
   "Recover the existing native-approved goal where available; do not invent goal, approval, source or QA.",
   "Read repository rules, the active canonical project status, verify current HEAD and reconcile unresolved work against decisions.",
   "Return a copyable first chat prompt with goal, exact source references, accepted constraints and one unfinished step.",
   "If important context is missing, report a HOLD. Do not perform implementation, send prompts or alter permissions in this preparation."
  ].join("\n");
  codexRecoveryRequests[id]=request;
  try{
   if(!navigator.clipboard?.writeText)throw Error("NO_CLIPBOARD");
   await navigator.clipboard.writeText(request);
   rolloverNotices[id]="Recovery request copied. Review it in Codex, open a new persistent chat, then save that new chat link.";
  }catch{
   rolloverNotices[id]="Copy the recovery request displayed below and submit it to Codex for review.";
  }
 }
 async function reviewPreviousChatCleanup(){
  const id=current.id;
  if(!nativeDesktop||cleanupBusy[id]||operatorSending[id]||mounting||
     !mountedSlots.includes(id)||rolloverStatuses[id]?.cleanupState!=="PENDING_REVIEW")return;
  cleanupBusy[id]=true;delete cleanupReviewUrl[id];delete cleanupReviewTab[id];
  try{
   // Host verifies exact old/new bookmark, canonical outbox and native OS
   // confirmation. This is NOT a remote delete request.
   const r=await invoke<{source:string;workspaceId:string;status:string;
    previousChatUrl?:string;serverDeletionVerified:boolean;nextPromptAllowed:boolean}>(
    "review_previous_chat_cleanup",{workspaceId:id});
   if(r?.source!=="NATIVE_OPERATOR_CLEANUP"||r.workspaceId!==id||
      r.serverDeletionVerified!==false||r.nextPromptAllowed!==false||
      !["CANCELLED","REVIEWED_FOR_MANUAL_DELETE"].includes(r.status))
     throw Error("INVALID_CLEANUP_REVIEW_RECEIPT");
   if(r.status==="CANCELLED"){
    cleanupNotice[id]="Review cancelled. The old chat remains unchanged.";
    return;
   }
   const old=r.previousChatUrl;
   if(!/^https:\/\/chatgpt\.com\/c\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(old??""))
     throw Error("INVALID_OLD_CHAT_URL");
   cleanupReviewUrl[id]=old!;
   // Never change the protected main Chat B. The existing tab controller
   // owns the native open/receipt and reports failure to this workflow.
   if(workspaceState.selectedId!==id){
    cleanupNotice[id]="Old chat was reviewed. Select this workspace again to open it; Chat B is unchanged.";
    return;
   }
   const opened=await tabAction("open_support_tab",undefined,old);
   if(opened&&tabs[id]?.activeTab&&tabs[id].activeTab!=="main"){
    cleanupReviewTab[id]=tabs[id].activeTab;
    cleanupNotice[id]="Old chat review tab opened. Delete only Chat A in the chat service, then report the result here.";
   }else{
    cleanupNotice[id]="Review approved, but opening Chat A failed. Copy its exact link below and open it manually; no chat was deleted.";
   }
  }catch{
   delete cleanupReviewUrl[id];
   cleanupNotice[id]="Cleanup held: verify Chat B and the GitHub checkpoint, then reconcile any pending work. Nothing was deleted.";
  }finally{cleanupBusy[id]=false;}
 }
 async function copyReviewedOldChatUrl(){
  const id=current.id,old=cleanupReviewUrl[id];
  if(!old)return;
  try{
   if(!navigator.clipboard?.writeText)throw Error("CLIPBOARD_UNAVAILABLE");
   await navigator.clipboard.writeText(old);
   cleanupNotice[id]="Exact old-chat link copied. Review the destination before choosing Delete in the chat service.";
  }catch{cleanupNotice[id]="Copy the old-chat URL shown below manually.";}
 }
 async function settlePreviousChatCleanup(action:"REPORTED_DELETED"|"KEEP"){
  const id=current.id,previous=cleanupReviewUrl[id]??"";
  if(!nativeDesktop||cleanupBusy[id]||operatorSending[id]||
     (action==="REPORTED_DELETED"&&!previous)||
     rolloverStatuses[id]?.cleanupState!=="PENDING_REVIEW")return;
  cleanupBusy[id]=true;
  try{
   const r=await invoke<{source:string;workspaceId:string;status:string;
    serverDeletionVerified:boolean;nextPromptAllowed:boolean}>(
     "settle_previous_chat_cleanup",{workspaceId:id,previousChatUrl:previous,action});
   if(r?.source!=="NATIVE_OPERATOR_CLEANUP"||r.workspaceId!==id||
      r.serverDeletionVerified!==false||r.nextPromptAllowed!==false||
      !["CANCELLED","OPERATOR_REPORTED_DELETED","OPERATOR_KEPT_CHAT"].includes(r.status))
     throw Error("INVALID_CLEANUP_SETTLE_RECEIPT");
   if(r.status==="CANCELLED"){
    cleanupNotice[id]="Confirmation cancelled; previous chat remains queued for cleanup.";
    return;
   }
   delete cleanupReviewUrl[id];
   delete cleanupNotice[id];
   chatNotices[id]=r.status==="OPERATOR_REPORTED_DELETED"
    ?"Old-chat deletion was reported by the operator. Local reminder cleared; server deletion remains unverified."
    :"Previous chat retained; local cleanup reminder dismissed.";
   const reviewTab=cleanupReviewTab[id];
   delete cleanupReviewTab[id];
   // Never close an unrelated supporting tab after a slot has been
   // reused or navigated to another site. The tab registry checks the
   // active view and the native location must still be Chat A (or its
   // Chat home redirect following manual deletion).
   if(r.status==="OPERATOR_REPORTED_DELETED"&&reviewTab&&
      workspaceState.selectedId===id&&tabs[id]?.activeTab===reviewTab&&
      tabs[id]?.tabs.includes(reviewTab)){
    let safeToClose=false;
    try{
     const loc=await invoke<{source:string;workspaceId:string;tabId:string;url:string}>(
      "browser_active_action",{workspaceId:id,action:"location"});
     safeToClose=loc.source==="NATIVE_TAB_REGISTRY"&&loc.workspaceId===id&&
       loc.tabId===reviewTab&&
       (loc.url===previous||loc.url==="https://chatgpt.com/");
    }catch{/* No identity proof; do not close. */}
    if(safeToClose){
     const closed=await tabAction("close_support_tab",reviewTab);
     if(!closed)cleanupNotice[id]="Close the old local review tab manually; native close was not confirmed.";
    }else cleanupNotice[id]="Local review tab changed or is unavailable. Leave it open; close it manually if needed.";
   }
   void refreshRolloverStatus(id);
  }catch{
   cleanupNotice[id]="Cleanup outcome unknown or held. Inspect the original chat service history; do not repeat any deletion automatically.";
  }finally{cleanupBusy[id]=false;}
 }
 async function refreshBookmark(id:string){
  if(!nativeDesktop)return;
  try{
   const x=await invoke<{workspaceId:string;available:boolean}>("chat_bookmark_status",{workspaceId:id});
   if(x?.workspaceId===id){
    bookmarkAvailable[id]=x.available===true;
    if(x.available)void refreshRolloverStatus(id);
    else delete rolloverStatuses[id];
   }
  }catch{bookmarkAvailable[id]=false;delete rolloverStatuses[id];}
 }
 async function saveChatBookmark(){
  if(!nativeDesktop||bookmarkBusy||mounting)return;
  bookmarkBusy=true;const id=current.id;
  try{
   await invoke("save_chat_bookmark",{workspaceId:id});
   await refreshBookmark(id);
   embeddedErrors[id]="";
   chatNotices[id]="Chat link saved on this PC. Account and session are not verified.";
    void refreshRolloverStatus(id);
    void refreshOperatorAttemptStatus(id);
  }catch(error){
   chatNotices[id]="";
   const reason=String(error);
   embeddedErrors[id]=reason.includes("BOOKMARK_PREVIOUS_CLEANUP_PENDING")
    ?"Previous cleanup is pending. Review or keep it before changing the bookmark again."
    :reason.includes("BOOKMARK_ROLLOVER_NOT_PREPARED")
    ?"Switch not prepared. Return to saved Chat A, choose Prepare New Chat in Work, then save Chat B."
    :reason.includes("CHAT_CLEANUP_MANUAL_DRAFT_PENDING")
    ?"An unsent native draft remains. Review or dismiss that draft before binding a different chat."
    :reason.includes("CHAT_CLEANUP_DRAFT_STATUS_BUSY")
    ?"Native draft review is busy. Wait for that review to finish before switching chats."
    :reason.includes("CHAT_CLEANUP_OUTBOX_PENDING")
    ?"Unresolved workspace effects block changing chats. Reconcile the outbox first."
    :reason.includes("BOOKMARK_PAGE_CHANGED")
    ?"The chat page changed during binding. Return to the intended chat and save its link again."
    :"Open an ordinary conversation before saving its link.";
  }finally{bookmarkBusy=false;}
 }
 async function registerInitialChatBookmark(event:SubmitEvent){
  event.preventDefault();
  const form=event.currentTarget;
  if(!(form instanceof HTMLFormElement)||!nativeDesktop||bookmarkBusy||mounting||
     mountedSlots.includes(current.id)||bookmarkAvailable[current.id])return;
  const id=current.id;
  const url=new FormData(form).get("operatorUrl");
  if(typeof url!=="string"||!url||url.length>256)return;
  bookmarkBusy=true;
  chatNotices[id]="";
  try{
   const receipt=await invoke<{status:string;workspaceId:string;source:string;
    sessionVerified:boolean;nextPromptAllowed:boolean}>("save_chat_bookmark",{workspaceId:id,operatorUrl:url});
   if(receipt?.workspaceId!==id||receipt.source!=="OPERATOR_REPORTED_URL_ONLY"||
      receipt.sessionVerified!==false||receipt.nextPromptAllowed!==false||
      !["BOOKMARK_SAVED","BOOKMARK_ALREADY_SAVED","DECLINED"].includes(receipt.status))
    throw Error("INVALID_BOOKMARK_RECEIPT");
   if(receipt.status==="DECLINED"){chatNotices[id]="Bookmark not saved.";return;}
   form.reset();
   await refreshBookmark(id);
   embeddedErrors[id]="";
   chatNotices[id]="Local link saved. Open the same conversation in Helium; session is not verified.";
  }catch(error){
   const reason=String(error);
   chatNotices[id]=reason.includes("BOOKMARK_OPERATOR_INITIAL_ONLY")||reason.includes("BOOKMARK_ALREADY_BOUND")
    ?"An existing bookmark conflicts. Keep the saved link and review recovery before changing it."
    :reason.includes("HELIUM_")||reason.includes("CHAT_CLEANUP_")
    ?"Recovery checks are not clear. Review the existing workspace status."
    :"Could not confirm the bookmark. Refresh its status before retrying.";
   await refreshBookmark(id);
  }finally{bookmarkBusy=false;}
 }
 async function reopenChatBookmark(){
  if(!nativeDesktop||bookmarkBusy||mounting)return;
  bookmarkBusy=true;const id=current.id,savedOnly=!mountedSlots.includes(id);
  chatNotices[id]="";
  try{
   const receipt=await invoke<{status:string;workspaceId:string;source?:string;
    chatUrl?:string;sessionVerified:boolean;nextPromptAllowed?:boolean}>("restore_chat_bookmark",{workspaceId:id,savedOnly});
   if(receipt?.workspaceId!==id||receipt.sessionVerified!==false)
    throw Error("INVALID_RESTORE_RECEIPT");
   if(savedOnly){
    const url=receipt.chatUrl;
    if(receipt.status!=="SAVED_LINK_ONLY"||receipt.source!=="LOCAL_URL_BOOKMARK_ONLY"||
       receipt.nextPromptAllowed!==false||typeof url!=="string"||
       url.length!==58||!/^https:\/\/chatgpt\.com\/c\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(url))
     throw Error("INVALID_SAVED_LINK_RECEIPT");
    // A late result must never copy a different selected workspace's link.
    if(workspaceState.selectedId!==id||mountedSlots.includes(id))return;
    embeddedErrors[id]="";
    try{
     if(!navigator.clipboard?.writeText)throw Error("CLIPBOARD_UNAVAILABLE");
     await navigator.clipboard.writeText(url);
     chatNotices[id]="Saved link copied. Open the original conversation in Helium. No session verified; existing holds remain.";
    }catch{
     if(workspaceState.selectedId===id&&!mountedSlots.includes(id))
      chatNotices[id]="Copy this saved link manually into Helium: "+url+" — no session verified; existing holds remain.";
    }
    return;
   }
   if(!["ALREADY_DISPLAYED","NAVIGATION_REQUESTED"].includes(receipt.status))
    throw Error("INVALID_RESTORE_RECEIPT");
   embeddedErrors[id]="";
   chatNotices[id]=receipt.status==="ALREADY_DISPLAYED"
    ?"Saved conversation address is displayed; chat session not verified."
    :"Opening the saved address. Confirm the chat/account in the chat service.";
  }catch{
   if(savedOnly){
    chatNotices[id]="Saved link unavailable. Review the original conversation and refresh bookmark status.";
    await refreshBookmark(id);
   }else{
    chatNotices[id]="";
    embeddedErrors[id]="Cannot reopen here: close the active page or open Chat home first.";
   }
  }finally{bookmarkBusy=false;}
 }
 async function forgetChatBookmark(){
  if(!nativeDesktop||bookmarkBusy||mounting)return;
  bookmarkBusy=true;const id=current.id;
  try{
   await invoke("forget_chat_bookmark",{workspaceId:id});
   bookmarkAvailable[id]=false;
   embeddedErrors[id]="";
   chatNotices[id]="Local bookmark forgotten. conversation remains in your account.";
    delete rolloverStatuses[id];delete rolloverNotices[id];
  }catch(error){
   const reason=String(error);
   chatNotices[id]="";
   embeddedErrors[id]=reason.includes("BOOKMARK_ROLLOVER_HISTORY_PROTECTED")||
    reason.includes("BOOKMARK_PREVIOUS_CLEANUP_PENDING")||reason.includes("BOOKMARK_GOAL_PROTECTED")
    ?"Bookmark protected. Keep the link and use the existing rollover or goal recovery."
    :reason.includes("CHAT_CLEANUP_")
    ?"Recovery is not clear. Review pending work before forgetting the link."
    :"Bookmark removal not confirmed. Refresh its status before retrying.";
   await refreshBookmark(id);
  }finally{bookmarkBusy=false;}
 }
 function act(action:UIAction){
  const previous=workspaceState.selectedId;
  const result=applyWorkspaceAction(workspaceState,{
   ...action,expectedRevision:workspaceState.revision});
  if(result.status!=="APPLIED")return;
  workspaceState=result.state;
  if(action.type==="SELECT"){
   heliumBinding=null;
   browserPanel[workspaceState.selectedId]=manualDrafts[workspaceState.selectedId]?"activity":null;
   showBrowserControls=false;
   showDiagnostics=false;
   if(browserPanel[workspaceState.selectedId]==="activity")
    void refreshOperatorAttemptStatus(workspaceState.selectedId);
   void refreshBookmark(workspaceState.selectedId);
    void refreshRolloverStatus(workspaceState.selectedId);
   void refreshPendingManualHandoff(workspaceState.selectedId);
   void refreshPendingOffer(workspaceState.selectedId);
   delete observationText[previous];
   void viewerQueue?.schedule(workspaceState.selectedId,
    mountedSlots.includes(workspaceState.selectedId),JSON.stringify(bounds()));
  }
 }
 onMount(()=>{
 let active=true;
 let stopAddressListener:(()=>void)|undefined;
 let stopOpenedListener:(()=>void)|undefined;
 let stopManualDraftListener:(()=>void)|undefined;
 let stopPopupListener:(()=>void)|undefined;
 let stopFindErrorListener:(()=>void)|undefined;
 let stopLoadListener:(()=>void)|undefined;
 let stopNetworkListener:(()=>void)|undefined;
 nativeDesktop="__TAURI_INTERNALS__" in window;
 if(nativeDesktop){
  // Hydrate only the selected workspace at startup; others load on demand.
  const selected=workspaceState.selectedId;
  void refreshBookmark(selected);
  void refreshPendingOffer(selected);
  void refreshPendingManualHandoff(selected);
  void listen<{workspaceId:string;tabId:string;state:string}>("browser-network-state",({payload})=>{
   if(active)browserLoads=acceptBrowserNetwork(browserLoads,payload,tabs[payload.workspaceId]?.tabs??[]);
  }).then(stop=>{if(active)stopNetworkListener=stop;else stop();}).catch(()=>{});
  void listen<{workspaceId:string;tabId:string;state:string}>("browser-load-state",({payload})=>{
   if(!active)return;
   browserLoads=acceptBrowserLoad(browserLoads,payload,tabs[payload.workspaceId]?.tabs??[]);
   if(payload.state==="LOADING"&&/^workspace-(0[1-9]|10)$/.test(payload.workspaceId??"")){
    if(payload.tabId==="main"){
     companionEpoch[payload.workspaceId]=(companionEpoch[payload.workspaceId]??0)+1;
     delete companionSignals[payload.workspaceId];
    }
    // Native Started invalidates the document epoch even on same-URL reload.
    delete observationText[payload.workspaceId];
    delete observationStatus[payload.workspaceId];
    if(observationOpen[payload.workspaceId])
     observationNotice[payload.workspaceId]="Page changed. Refresh eligibility before approving another snapshot.";
   }
   if(payload.state==="LOAD_FINISHED_UNVERIFIED"&&
      /^workspace-(0[1-9]|10)$/.test(payload.workspaceId??"")&&
      workspaceState.selectedId===payload.workspaceId&&browserPanel[payload.workspaceId]==="activity"&&showDiagnostics&&
      observationOpen[payload.workspaceId]&&mountedSlots.includes(payload.workspaceId)&&
      (tabs[payload.workspaceId]?.activeTab??"main")===payload.tabId)
    void refreshObservation(payload.workspaceId);
  }).then(stop=>{if(active)stopLoadListener=stop;else stop();}).catch(()=>{});
  void listen<{workspaceId:string;url:string;tabId?:string}>("browser-address",({payload})=>{
   if(!active)return;
   if((tabs[payload.workspaceId]?.activeTab??"main")===(payload.tabId??"main"))
    browserAddresses[payload.workspaceId]=payload.url==="about:blank"?"":payload.url;
   if(typeof payload.workspaceId==="string")
    sessionHistory[payload.workspaceId]=appendSessionHistory(
     sessionHistory[payload.workspaceId]??[],payload.workspaceId,payload.tabId??"main",payload.url);
  }).then(stop=>{if(active)stopAddressListener=stop;else stop();}).catch(()=>{});
  void listen<{workspaceId:string}>("browser-opened",({payload})=>{
   if(!active||!/^workspace-(0[1-9]|10)$/.test(payload?.workspaceId??""))return;
   const id=payload.workspaceId;
   if(!mountedSlots.includes(id)){
    mountedSlots=[...mountedSlots,id];
    if(workspaceState.selectedId===id)void viewerQueue?.schedule(id,true,JSON.stringify(bounds()));
   }
   void refreshPendingOffer(id);
  }).then(stop=>{if(active)stopOpenedListener=stop;else stop();}).catch(()=>{});
  void listen<{workspaceId:string}>("browser-new-tab-request",({payload})=>{
   if(active&&/^workspace-(0[1-9]|10)$/.test(payload?.workspaceId??""))
    void refreshPendingOffer(payload.workspaceId);
  }).then(stop=>{if(active)stopPopupListener=stop;else stop();}).catch(()=>{});
  void listen<{workspaceId:string;tabId:string;reason:string}>("browser-find-error",({payload})=>{
   if(active&&/^workspace-(0[1-9]|10)$/.test(payload?.workspaceId??"")&&
      payload.tabId===findTab[payload.workspaceId]&&findOpen[payload.workspaceId])
    findNotice[payload.workspaceId]="Find unsupported by the current WebView2 runtime.";
  }).then(stop=>{if(active)stopFindErrorListener=stop;else stop();}).catch(()=>{});
  void listen<ManualDraftReceipt>("workspace-chat-draft",({payload})=>{
   if(active)acceptManualDraft(payload);
  }).then(stop=>{if(active)stopManualDraftListener=stop;else stop();}).catch(()=>{});
 }
 // At most one native control-only read at a time. No timer while idle.
 // Pause on invisible desktop; resume only when the user sees the app.
 let chatWatchTimer:number|null=null;
 let chatWatchDueAt:number|null=null;
 let chatWatchInFlight=false;
 let lastChatWatchPollAt:number|null=null;
 function refreshChatWatchTimer(){
  const now=Date.now();
  const plan=active&&nativeDesktop&&!document.hidden&&!chatWatchInFlight
   ?selectChatWatch({watches:chatWatching,mounted:mountedSlots,
    checking:checkingChatStatus,sending:operatorSending,
    nowMs:now,lastPolledAtMs:lastChatWatchPollAt}):null;
  const dueAt=plan?now+plan.delayMs:null;
  if(chatWatchTimer!==null){
   // The callback selects again; the same deadline needs no replacement,
   // even when another workspace becomes the earliest candidate.
   if(dueAt!==null&&(dueAt===chatWatchDueAt||
      (plan?.delayMs===0&&chatWatchDueAt!==null&&chatWatchDueAt<=now)))return;
   window.clearTimeout(chatWatchTimer);chatWatchTimer=null;chatWatchDueAt=null;
  }
  if(!plan)return;
  chatWatchDueAt=dueAt;
  chatWatchTimer=window.setTimeout(()=>{
   chatWatchTimer=null;chatWatchDueAt=null;
   if(!active||document.hidden)return;
   const next=selectChatWatch({watches:chatWatching,mounted:mountedSlots,
    checking:checkingChatStatus,sending:operatorSending,
    nowMs:Date.now(),lastPolledAtMs:lastChatWatchPollAt});
   if(!next)return;
   if(next.delayMs>0){refreshChatWatchTimer();return;}
   if(next.expired){
    delete chatWatching[next.workspaceId];
    responseHints[next.workspaceId]="UNKNOWN";
    chatWatchNotice[next.workspaceId]="Monitoring time limit reached. Review the chat before the next action.";
    refreshChatWatchTimer();
    return;
   }
   chatWatchInFlight=true;
   void inspectChatStatus(next.workspaceId).finally(()=>{
    chatWatchInFlight=false;
    lastChatWatchPollAt=Date.now();
    refreshChatWatchTimer();
   });
  },Math.max(1,plan.delayMs));
 }
 scheduleChatWatch=refreshChatWatchTimer;
 // Debounce ResizeObserver into one animation frame, reading latest bounds.
 let viewerResizeFrame:number|null=null;
 function queueViewerResize(){
  if(viewerResizeFrame!==null||!active||!nativeDesktop||document.hidden||
     !mountedSlots.includes(workspaceState.selectedId))return;
  viewerResizeFrame=window.requestAnimationFrame(()=>{
   viewerResizeFrame=null;
   if(!active||!nativeDesktop||document.hidden)return;
   const id=workspaceState.selectedId;
   if(!mountedSlots.includes(id))return;
   const b=bounds();
   if(b)void viewerQueue?.schedule(id,true,JSON.stringify(b));
  });
 }
 const resumeChatWatch=()=>{
  refreshChatWatchTimer();
  if(!document.hidden)queueViewerResize();
 };
 document.addEventListener("visibilitychange",resumeChatWatch);
 viewerQueue=createViewerQueue({
  hide:(nextWorkspace?:string)=>hideAllEmbeddedViews(invoke,nextWorkspace),
  // Rust mount_embedded_view already hides nonselected main/support views.
  showIncludesHide:true,
  show:async (id:string)=>showWorkspace(id),
  resize:async (id:string)=>{
   const b=bounds();
   return b!==null&&await requestLocalPreviewRelayout(invoke,id,b);
  }
 });
 void readWebviewStatus(invoke).then(status=>{if(active)webviewCandidateObserved=status.observed;});
 if(viewerElement&&typeof ResizeObserver!=="undefined"){
   viewerObserver=new ResizeObserver(queueViewerResize);
   viewerObserver.observe(viewerElement);
 }
 return ()=>{active=false;scheduleChatWatch=undefined;
  if(chatWatchTimer!==null)window.clearTimeout(chatWatchTimer);
  if(viewerResizeFrame!==null)window.cancelAnimationFrame(viewerResizeFrame);
  document.removeEventListener("visibilitychange",resumeChatWatch);stopAddressListener?.();stopOpenedListener?.();stopManualDraftListener?.();stopPopupListener?.();stopFindErrorListener?.();stopLoadListener?.();stopNetworkListener?.();viewerObserver?.disconnect();void viewerQueue?.close();};
});
 async function browserAction(action:"back"|"forward"|"reload"|"navigate",address?:string){
  const workspaceId=current.id,tabId=tabs[workspaceId]?.activeTab??"main";
  if(!nativeDesktop||!mountedSlots.includes(workspaceId)||navigationBusy[workspaceId])return;
  navigationBusy[workspaceId]=true;
  delete failedNavigation[workspaceId];
  try {
   // A successful command only means the native request was accepted.
   await invoke("browser_active_action",{workspaceId,action,address});
   embeddedErrors[workspaceId]="";
  } catch {
   if((tabs[workspaceId]?.activeTab??"main")!==tabId)return;
   const candidate=retryableNavigation({workspaceId,tabId,action,url:address});
   if(candidate)failedNavigation[workspaceId]=candidate;
   embeddedErrors[workspaceId]=candidate
    ?"Native navigation request failed. Verify the address, then retry manually."
    :"Navigation request failed or was blocked. Check the page before another action.";
  } finally {navigationBusy[workspaceId]=false;}
 }
 function retryFailedNavigation(){
  const workspaceId=current.id,tabId=tabs[workspaceId]?.activeTab??"main";
  const failure=failedNavigation[workspaceId];
  if(navigationBusy[workspaceId]||!retryMatchesActive(failure,{
    workspaceId,tabId,address:browserAddresses[workspaceId]}))return;
  void browserAction("navigate",failure.url);
 }
 function closeConnections(){connectionsOpen=false;connectionButton?.focus();}
 function toggleConnections(){if(connectionsOpen){closeConnections();return;}connectionsOpen=true;void heliumConnection("status");}
 function onDocumentPointer(event:PointerEvent){if(connectionsOpen && !connectionButton?.contains(event.target as Node) && !connectionPanel?.contains(event.target as Node)){connectionsOpen=false;}}
 function onDocumentKey(event:KeyboardEvent){
  if(connectionsOpen && event.key==="Escape"){event.preventDefault();closeConnections();return;}
  if(event.key==="Escape"&&browserPanel[current.id]){
   event.preventDefault();browserPanel[current.id]=null;return;
  }
  if(!nativeDesktop||!mountedSlots.includes(current.id)||event.defaultPrevented)return;
  const el=event.target as HTMLElement|null;
  const editable=!!el&&(el.isContentEditable||["INPUT","TEXTAREA","SELECT"].includes(el.tagName));
  const id=current.id;
  const action=browserShortcut({key:event.key,ctrlKey:event.ctrlKey,metaKey:event.metaKey,
   altKey:event.altKey,shiftKey:event.shiftKey,editable:editable&&!["l","f"].includes(event.key.toLowerCase()),
   activeTab:tabs[id]?.activeTab??"main",tabs:tabs[id]?.tabs??[]});
  if(!action)return;
  // Escape from an address field only for explicit Ctrl+L; ordinary typing
  // and edit commands remain owned by the focused control.
  if(editable&&!["ADDRESS","FIND"].includes(action.type))return;
  event.preventDefault();
  switch(action.type){
   case "ADDRESS":focusBrowserAddress();break;
   case "FIND":showFind();break;
   case "NEW_TAB":openTab();break;
   case "CLOSE_TAB":void tabAction("close_support_tab",action.tabId);break;
   case "SELECT_TAB":void tabAction("select_browser_tab",action.tabId);break;
   case "MAIN_TAB":void tabAction("select_browser_tab","main");break;
   case "RELOAD":void browserAction("reload");break;
   case "BACK":void browserAction("back");break;
   case "FORWARD":void browserAction("forward");break;
  }
 }
</script>
<svelte:head><title>LazyPrompting · Workspaces</title><meta name="description" content="LazyPrompting desktop workspace shell"/></svelte:head>
<svelte:document onpointerdown={onDocumentPointer} onkeydown={onDocumentKey}/>
<div class="lp-app" data-testid="app-root" data-webview-candidate-observed={webviewCandidateObserved}>
 <header class="lp-topbar">
  <div class="lp-brand"><img class="lp-mark" src="/lazyprompting-icon.svg" alt="" aria-hidden="true"/><strong>LazyPrompting</strong></div>
  <div class="lp-connection-anchor">
   <button bind:this={connectionButton} type="button" class="lp-connection-trigger" data-testid="connection-status-header" aria-expanded={connectionsOpen} aria-haspopup="dialog" aria-controls="lp-connection-panel" onclick={toggleConnections}>
    <span>Connections</span><span class="lp-header-status-group"><span class="lp-header-status-dot" aria-hidden="true"></span><span class="lp-header-status-label">{nativeDesktop?"Desktop shell":"Preview"}</span></span><svg class:rotated={connectionsOpen} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
   </button>
   {#if connectionsOpen}
    <div bind:this={connectionPanel} id="lp-connection-panel" class="lp-dialog" role="dialog" aria-modal="false" aria-labelledby="lp-connections-title">
     <div class="lp-dialog-heading"><div class="lp-dialog-title"><h2 id="lp-connections-title">Connections</h2></div><button class="lp-icon-button" type="button" aria-label="Close connections" onclick={closeConnections}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div>
     <div class="lp-connection-list">
      {#each [{name:"MCP client",status:nativeDesktop?"Not checked":"Unavailable",icon:"nodes"},{name:"Legacy embedded view",status:mountedSlots.includes(current.id)?"Open":nativeDesktop?"Closed":"Unavailable",icon:"globe"}] as item}
       <div class="lp-connection-row">
        <span class="lp-connection-identity"><span class="lp-connection-icon">
         {#if item.icon==="terminal"}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M12 15h5"/></svg>
         {:else if item.icon==="nodes"}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><rect x="9" y="15" width="6" height="6" rx="1"/><path d="M6 9v3h6v3M18 9v3h-6"/></svg>
         {:else}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/></svg>{/if}
        </span><span>{item.name}</span></span>
        <span class:unavailable={item.status==="Unavailable"||item.status==="Not checked"||item.status==="Closed"} class="lp-connection-state"><span class="lp-state-dot" aria-hidden="true"></span>{item.status}</span>
       </div>
      {/each}
     </div>
     <div class="lp-connection-list" aria-label="Helium metadata connection">
      <p role="status">Helium link — {heliumStatus} (last request)</p>
      <button type="button" class="lp-focus-button" disabled={!nativeDesktop||heliumBusy} onclick={()=>heliumConnection("connect")}>Connect</button>
      <button type="button" class="lp-focus-button" disabled={!nativeDesktop||heliumBusy} onclick={()=>heliumConnection("status")}>Refresh</button>
      <button type="button" class="lp-focus-button" disabled={!nativeDesktop||heliumBusy} onclick={()=>heliumConnection("end")}>Disconnect</button>
      <p>{current.name} — {bookmarkAvailable[current.id]===true?"Local bookmark saved":"Bookmark not confirmed"}. A bookmark is not a live session.</p>
      <p role="status">Local binding — {heliumBinding?.workspaceId===current.id?heliumBinding.label:"Not checked"} (last refresh)</p>
      <p>Local metadata only; no MCP ownership or provider session proof. Execution binding and automated prompting remain unavailable.</p>
     </div>
    </div>
   {/if}
  </div>
 </header>
 <main class:focused={workspaceState.focus} class="lp-shell">
  {#if !workspaceState.focus}
   <aside class="lp-sidebar" aria-label="Workspaces">
    <div class="lp-sidebar-heading"><h1>Workspaces</h1><span>{workspaceState.workspaces.length}</span></div>
    <nav class="lp-workspace-list" aria-label="Select workspace">
     {#each workspaceState.workspaces as w (w.id)}
      <button type="button" data-testid={"workspace-"+w.id} class="lp-workspace" class:selected={workspaceState.selectedId===w.id} aria-pressed={workspaceState.selectedId===w.id} title={`${w.name} — legacy embedded view: ${workspaceStatus(w)}`} aria-description="Legacy embedded view status only, not Helium" aria-label={`${w.name}, ${workspaceStatus(w)}`} onclick={()=>act({type:"SELECT",workspaceId:w.id})}>
       <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/></svg><span class="lp-workspace-detail"><span class="lp-workspace-name">{w.name}</span>{#if workspaceStatus(w)==="Open"}<span class="lp-workspace-status" data-status="open"><span class="lp-workspace-status-dot" aria-hidden="true"></span>Legacy open</span>{/if}</span>
      </button>
     {/each}
    </nav>
   </aside>
  {/if}
  <section class="lp-main-panel" aria-label="Selected workspace">
   <div class="lp-panel-header">
    <h2 title={current.name}>{current.name}</h2>
    <div class="lp-operator-actions">
     {#if mountedSlots.includes(current.id)}
      <button type="button" class="lp-focus-button"
       data-testid="operator-work-toggle"
       aria-expanded={browserPanel[current.id]==="activity"}
       aria-controls="lp-browser-tool-panel"
       onclick={()=>toggleBrowserPanel("activity")}>
       {manualDrafts[current.id]||
        ["REVIEW_REQUIRED","AMBIGUOUS_HOLD"].includes(operatorAttemptStatus[current.id]??"")
         ?"Review work":"Work"}
      </button>
      <button type="button" class="lp-focus-button"
       data-testid="operator-browser-tools-toggle"
       aria-expanded={showBrowserControls}
       onclick={toggleBrowserControls}>
       {showBrowserControls?"Hide controls":"Browser controls"}
      </button>
     {/if}
     <button type="button" class="lp-focus-button" data-testid="focus-toggle"
      aria-pressed={workspaceState.focus}
      onclick={()=>act({type:"FOCUS",focus:!workspaceState.focus})}>
      {workspaceState.focus?"Show workspaces":"Focus"}
     </button>
    </div>
   </div>
   {#if !mountedSlots.includes(current.id)}
     <details class="lp-workspace-recovery" aria-label="Native recovery without workspace WebView">
      <summary>Recovery tools</summary>
      <p>Inspect local drafts and recovery holds without opening or sending a message.</p>
      <button type="button" class="lp-focus-button"
       disabled={!nativeDesktop||continuationBusy[current.id]||operatorSending[current.id]}
       onclick={()=>refreshPendingManualHandoff(current.id,true)}>Refresh native draft</button>
      {#if manualDrafts[current.id]}
       <p>Review this local draft. Copy and paste manually in the intended conversation. No delivery is verified.</p>
       <textarea bind:this={manualDraftArea} aria-label="Review native draft without opening browser"
        readonly value={manualDrafts[current.id]} rows="3"></textarea>
       <button type="button" class="lp-focus-button" onclick={copyManualDraft}>Copy draft</button>
       <button type="button" class="lp-focus-button"
        disabled={!nativeDesktop||continuationBusy[current.id]||operatorSending[current.id]}
        onclick={dismissManualDraft}>Close draft</button>
      {/if}
      {#if manualDraftNotices[current.id]}<p role="status">{manualDraftNotices[current.id]}</p>{/if}
      {#if continuationNotices[current.id]}<p role="status">{continuationNotices[current.id]}</p>{/if}
      <p>Local send attempt: {operatorAttemptStatus[current.id]??"Not checked"} (not chat delivery proof).</p>
      <button type="button" class="lp-focus-button" disabled={!nativeDesktop||!!operatorAttemptBusy[current.id]}
       onclick={()=>refreshOperatorAttemptStatus(current.id)}>Refresh send status</button>
      {#if operatorAttemptStatus[current.id]==="REVIEW_REQUIRED"||operatorAttemptStatus[current.id]==="AMBIGUOUS_HOLD"||operatorAttemptStatus[current.id]==="UNKNOWN"}
       <p role="status">Inspect the original conversation and existing recovery holds. Do not retry an uncertain send.</p>
      {/if}
      <button type="button" class="lp-focus-button" disabled={!nativeDesktop||!!operatorLockBusy[current.id]}
       onclick={recoverInterruptedOutbox}>Recover interrupted outbox lock</button>
      {#if operatorLockNotice[current.id]}<p role="status">{operatorLockNotice[current.id]}</p>{/if}
      <button type="button" class="lp-focus-button" disabled={!nativeDesktop||bookmarkBusy||!!rolloverBusy[current.id]}
       onclick={()=>refreshSavedRolloverStatus(current.id)}>Check saved rollover status</button>
      {#if rolloverNotices[current.id]}<p role="status">{rolloverNotices[current.id]}</p>{/if}
      {#if !bookmarkAvailable[current.id]}
       {#key current.id}
        <form aria-label="Register existing chat link" autocomplete="off" onsubmit={registerInitialChatBookmark}>
         <p>Paste an existing ordinary conversation URL for this workspace. This saves a local bookmark only.</p>
         <input type="url" name="operatorUrl" aria-label="Existing conversation URL" placeholder="https://chatgpt.com/c/…" maxlength="256" required disabled={!nativeDesktop||bookmarkBusy||mounting}/>
         <button type="submit" class="lp-focus-button" disabled={!nativeDesktop||bookmarkBusy||mounting}>Save chat link</button>
        </form>
       {/key}
      {/if}
      {#if chatNotices[current.id]}<p role="status">{chatNotices[current.id]}</p>{/if}
      <button type="button" class="lp-focus-button"
       disabled={!nativeDesktop||!!pluginHoldBusy[current.id]}
       onclick={()=>refreshChatPluginHold(current.id)}>Check plugin hold</button>
      {#if pluginHoldMessage[current.id]}<p role="status">{pluginHoldMessage[current.id]}</p>{/if}
     </details>
    {/if}
   <div class="lp-viewer" role="region" aria-label="Workspace browser">
    {#if mountedSlots.includes(current.id)&&showBrowserControls}
     <div class="lp-browser-tabs" aria-label="Browser tabs">
      <button type="button" class:active={(tabs[current.id]?.activeTab??"main")==="main"}
       disabled={tabBusy[current.id]} onclick={()=>tabAction("select_browser_tab","main")}><span aria-hidden="true">▣</span> Chat · Main</button>
      {#each tabs[current.id]?.tabs??[] as tabId (tabId)}
       <div class="lp-browser-tab-item">
        <button type="button" class:active={tabs[current.id]?.activeTab===tabId}
         disabled={tabBusy[current.id]} onclick={()=>tabAction("select_browser_tab",tabId)} title={tabId}>{"Tab "+tabId.slice(-1)}</button>
        <button type="button" aria-label={"Close "+tabId} disabled={tabBusy[current.id]}
         onclick={()=>tabAction("close_support_tab",tabId)}>×</button>
       </div>
      {/each}
      <button type="button" aria-label="New browser tab"
       disabled={tabBusy[current.id]||(tabs[current.id]?.tabs?.length??0)>=3}
       onclick={()=>openTab()}>+</button>
     </div>
     {#if popupOffers[current.id]}
      <div class="lp-browser-tab-offer">
       <span>Page requested new tab: {popupOffers[current.id]}</span>
       <button type="button" class="lp-focus-button" onclick={()=>openTab(popupOffers[current.id])}>Open in tab</button>
       <button type="button" class="lp-focus-button" onclick={dismissPendingOffer}>Dismiss</button>
      </div>
     {/if}
     {#if tabWarnings[current.id]}<p role="status" class="lp-browser-error">{tabWarnings[current.id]}</p>{/if}
    {/if}
    {#if mountedSlots.includes(current.id)&&showBrowserControls}
     <div class="lp-browser-toolbar" aria-label="Browser navigation">
      <button type="button" class="lp-browser-chrome-button" aria-label="Go back" title="Back" onclick={()=>browserAction("back")}>←</button>
      <button type="button" class="lp-browser-chrome-button" aria-label="Go forward" title="Forward" onclick={()=>browserAction("forward")}>→</button>
      <button type="button" class="lp-browser-chrome-button" aria-label="Reload page" title="Reload" onclick={()=>browserAction("reload")}>↻</button>
      <button type="button" class="lp-browser-chrome-button lp-browser-home" aria-label="Return to main chat tab" title="Chat home" disabled={(tabs[current.id]?.activeTab??"main")==="main"||tabBusy[current.id]} onclick={()=>tabAction("select_browser_tab","main")}>⌂</button>
      <form class="lp-browser-address lp-browser-omnibox" onsubmit={openAddress}>
       <input aria-label="Search or enter a web address" placeholder="Search or enter an address" bind:this={addressInput} bind:value={browserAddresses[current.id]} maxlength="2048" disabled={mounting}/>
       <button class="lp-browser-chrome-button" type="submit" aria-label="Go to address" title="Go" disabled={mounting||!browserAddresses[current.id]?.trim()}>↵</button>
      </form>
      <button type="button" class="lp-browser-chrome-button lp-browser-star" aria-label={(tabs[current.id]?.activeTab??"main")==="main"?"Save chat link":"Bookmark this page"} title={(tabs[current.id]?.activeTab??"main")==="main"?"Save chat link":"Bookmark this page"} disabled={bookmarkBusy||bookmarkListBusy[current.id]||mounting} onclick={()=>{if((tabs[current.id]?.activeTab??"main")==="main")void saveChatBookmark();else void addCurrentBookmark();}}>☆</button>
      <button type="button" class="lp-browser-chrome-button lp-browser-more" aria-label="Browser menu" aria-expanded={browserPanel[current.id]==="menu"} aria-controls="lp-browser-tool-panel" title="Browser menu" onclick={()=>toggleBrowserPanel("menu")}>⋮</button>
     </div>
    {/if}
    {#if mountedSlots.includes(current.id)&&findOpen[current.id]}
     <form class="lp-browser-find" aria-label="Find in current browser tab" onsubmit={(event)=>{event.preventDefault();void requestFind("start");}}>
      <input bind:this={findInput} aria-label="Find text in page"
       placeholder="Find text on this page" maxlength="128" bind:value={findQuery[current.id]} />
      <button type="submit" class="lp-focus-button" disabled={findBusy[current.id]||!findQuery[current.id]?.trim()}>Find</button>
      <button type="button" class="lp-focus-button" disabled={findBusy[current.id]} onclick={()=>requestFind("previous")}>Previous</button>
      <button type="button" class="lp-focus-button" disabled={findBusy[current.id]} onclick={()=>requestFind("next")}>Next</button>
      <button type="button" class="lp-focus-button" onclick={closeFind}>Close</button>
      {#if findNotice[current.id]}<span role="status">{findNotice[current.id]}</span>{/if}
     </form>
    {/if}
    {#if browserLoads[current.id]?.[tabs[current.id]?.activeTab??"main"] &&
     ["LOADING","BLOCKED_BY_POLICY","NAVIGATION_FAILED_UNCLASSIFIED"].includes(
      browserLoads[current.id][tabs[current.id]?.activeTab??"main"].state)}
     <div class="lp-browser-load-indicator" role="status" aria-live="polite">
      <span>{browserLoads[current.id][tabs[current.id]?.activeTab??"main"].state==="LOADING"
       ?"Loading page…":browserLoads[current.id][tabs[current.id]?.activeTab??"main"].state==="BLOCKED_BY_POLICY"
       ?"Navigation blocked by browser policy.":browserLoads[current.id][tabs[current.id]?.activeTab??"main"].state==="NAVIGATION_FAILED_UNCLASSIFIED"
       ?"WebView2 reports navigation did not complete; it may have been cancelled, blocked, or failed.":
       browserLoads[current.id][tabs[current.id]?.activeTab??"main"].state==="NAVIGATION_COMPLETED_UNVERIFIED"
       ?"Navigation completed; HTTP response and page content are unverified.":
       browserLoads[current.id][tabs[current.id]?.activeTab??"main"].state==="NAVIGATION_STATUS_UNKNOWN"
       ?"Navigation completion status is unavailable.":
       "Page load event finished; website availability is unverified."}</span>
      {#if browserLoads[current.id][tabs[current.id]?.activeTab??"main"].state==="BLOCKED_BY_POLICY"}
       <button type="button" class="lp-focus-button" onclick={focusBrowserAddress}>Edit address</button>
      {/if}
     </div>
    {/if}
    {#if embeddedErrors[current.id]}
     <div class="lp-browser-error" role="status">
      <span>{embeddedErrors[current.id]}</span>
      {#if retryMatchesActive(failedNavigation[current.id],{
       workspaceId:current.id,tabId:tabs[current.id]?.activeTab??"main",
       address:browserAddresses[current.id]})}
       <button type="button" class="lp-focus-button" disabled={navigationBusy[current.id]}
        onclick={retryFailedNavigation}>Retry navigation</button>
      {/if}
     </div>
    {/if}
    <div class={browserPanel[current.id]?"lp-browser-content has-panel":"lp-browser-content"}>
    <div class="lp-browser-page" bind:this={viewerElement}>
     {#if !mountedSlots.includes(current.id)}
      <div class="lp-empty">
       <button type="button" class="lp-focus-button" disabled={!nativeDesktop||mounting||bookmarkBusy} onclick={()=>openLocalPreview()}>Open Chat</button>
       {#if bookmarkAvailable[current.id]}
        <button type="button" class="lp-focus-button" disabled={!nativeDesktop||mounting||bookmarkBusy} onclick={reopenChatBookmark}>Copy saved link for Helium</button>
       {/if}
       {#if chatNotices[current.id]}<p class="lp-chat-notice" role="status">{chatNotices[current.id]}</p>{/if}
      </div>
     {/if}
    </div>
     {#if mountedSlots.includes(current.id)&&browserPanel[current.id]}
      <aside id="lp-browser-tool-panel" class="lp-browser-tool-panel" aria-label="Browser tools">
       <div class="lp-browser-tool-panel-header">
        <strong>{browserPanel[current.id]==="activity"?"Work":browserPanel[current.id]==="menu"?"Browser menu":browserPanel[current.id]==="library"?"Bookmarks & history":browserPanel[current.id]==="downloads"?"Downloads":"Site permissions"}</strong>
        <button type="button" class="lp-browser-chrome-button" aria-label="Close browser panel" title="Close" onclick={()=>browserPanel[current.id]=null}>×</button>
       </div>
       <div class="lp-browser-tool-panel-scroll">
       {#if browserPanel[current.id]==="menu"}
        <nav class="lp-browser-menu-items" aria-label="Browser options">
         <div class="lp-browser-menu-group"><span class="lp-browser-menu-label">Browsing</span>
          <button type="button" onclick={()=>{browserPanel[current.id]=null;showFind();}}>Find in page <span>Ctrl+F</span></button>
          <button type="button" onclick={()=>toggleBrowserPanel("library")}>Bookmarks &amp; history</button>
          <button type="button" onclick={()=>toggleBrowserPanel("downloads")}>Downloads</button>
          <button type="button" onclick={()=>toggleBrowserPanel("permissions")}>Site permissions</button>
         </div>
         <div class="lp-browser-menu-group"><span class="lp-browser-menu-label">Page zoom</span>
          <div class="lp-browser-zoom" aria-label="Browser page zoom">
           <button type="button" aria-label="Zoom out" disabled={zoomBusy[current.id]||zoomNow()<=75} onclick={()=>stepBrowserZoom(-1)}>−</button>
           <span>{zoomNow()}%</span>
           <button type="button" aria-label="Zoom in" disabled={zoomBusy[current.id]||zoomNow()>=150} onclick={()=>stepBrowserZoom(1)}>+</button>
           <button type="button" aria-label="Reset zoom" disabled={zoomBusy[current.id]||zoomNow()===100} onclick={()=>setBrowserZoom(100)}>Reset</button>
          </div>
         </div>
         <div class="lp-browser-menu-group"><span class="lp-browser-menu-label">Supporting tabs</span>
          <button type="button" disabled={tabSessionBusy[current.id]||tabBusy[current.id]} onclick={saveTabs}>Save tab session</button>
          <button type="button" disabled={tabSessionBusy[current.id]||tabBusy[current.id]||!savedTabAvailability[current.id]||(tabs[current.id]?.tabs.length??0)>0} onclick={restoreTabs}>Restore saved tabs</button>
          <button type="button" class="lp-browser-menu-close" disabled={mounting} onclick={closeLocalPreview}>Close workspace browser</button>
         </div>
        </nav>
       {:else if browserPanel[current.id]==="activity"}
        <div class="lp-work-summary" data-kind={workSummary.kind} role="status">
          <span class="lp-work-summary-step">Conversation · {workSummary.step}</span>
          <strong>{workSummary.title}</strong>
          <p>{workSummary.detail}</p>
          {#if integratedWorkSignals.visible}
           <p class="lp-work-summary-sources" role="note">
            {integratedWorkSignals.label}
           </p>
          {/if}
         </div>
        <div class="lp-browser-activity-section">
        <section class="lp-chat-rollover" aria-label="Conversation continuity">
         <strong>Conversation controls</strong>
         <p>Native bookmark, token estimate and New Chat handoff. The chat service does not expose a verified remaining-thread capacity here.</p>
         {#if rolloverStatuses[current.id]?.estimatedTokens}
          <span>Reported ~{rolloverStatuses[current.id]?.estimatedTokens?.toLocaleString("en-US")} tokens · 4M planning stop (not an official chat service limit)</span>
         {/if}
         {#if bookmarkAvailable[current.id]&&rolloverStatuses[current.id]?.state!=="UNBOUND"}
          <div class="lp-chat-rollover-actions">
           <label for="lp-chat-token-estimate">Reported chat tokens (manual/external estimate)</label>
           <input id="lp-chat-token-estimate" type="text"
            maxlength="160" placeholder="4,441,883 or Chat ~4.44M"
            bind:value={tokenEstimateInputs[current.id]}/>
           <button class="lp-focus-button" type="button"
            disabled={!!rolloverBusy[current.id]||!!operatorSending[current.id]}
            onclick={()=>updateChatRollover("RECORD_ESTIMATE")}>Save estimate</button>
           <button class="lp-focus-button" type="button"
            disabled={!!rolloverBusy[current.id]||!!operatorSending[current.id]||
             rolloverStatuses[current.id]?.state==="FULL_CONFIRMED"}
            onclick={()=>updateChatRollover("CONFIRM_FULL")}>Mark chat full</button>
          </div>
          <div class="lp-chat-rollover-actions">
           {#if rolloverStatuses[current.id]?.rolloverPrepared}
            <span>New Chat prepared — native Send once is held on Chat A.</span>
            {#if rolloverStatuses[current.id]?.state!=="FULL_CONFIRMED"}
             <button class="lp-focus-button" type="button"
              disabled={!!rolloverBusy[current.id]||!!operatorSending[current.id]}
              onclick={()=>updateChatRollover("CANCEL_ROLLOVER")}>Cancel preparation</button>
            {/if}
           {/if}
          </div>
          <p>Operator-reported estimate: 3.2M checkpoint advisory · 3.6M prepare New Chat · 4M native Send once hold. A 4M report prepares rollover but never switches/deletes chats. To correct a false estimate, save a lower value then cancel preparation. These are planning thresholds, not official model limits. Mark Full only after an actual full-chat warning.</p>
          <button class="lp-focus-button" type="button"
           disabled={!!rolloverBusy[current.id]||!!operatorSending[current.id]||
            rolloverStatuses[current.id]?.cleanupState==="PENDING_REVIEW"}
           onclick={copyCodexRecoveryRequest}>{rolloverStatuses[current.id]?.rolloverPrepared
            ?"Copy Codex recovery request"
            :"Prepare New Chat + copy Codex request"}</button>
          {#if codexRecoveryRequests[current.id]}
           <textarea aria-label="Codex recovery request" readonly rows="4"
            value={codexRecoveryRequests[current.id]}></textarea>
          {/if}
         {/if}
         {#if rolloverNotices[current.id]}<p role="status">{rolloverNotices[current.id]}</p>{/if}
         {#if rolloverStatuses[current.id]?.cleanupState==="PENDING_REVIEW"}
          <section class="lp-chat-cleanup" aria-label="Previous chat cleanup">
           <strong>Previous Chat Cleanup</strong>
           <p>Chat B is bookmarked. First review the GitHub checkpoint, decisions and pending work. Deletion of old Chat A is manual in the chat service.</p>
           <button class="lp-focus-button" type="button"
            disabled={!nativeDesktop||!!cleanupBusy[current.id]||
              !!operatorSending[current.id]||!!operatorAttemptBusy[current.id]||
              operatorAttemptStatus[current.id]!=="NO_PENDING"||
              !!chatWatching[current.id]||!!manualDrafts[current.id]}
            onclick={reviewPreviousChatCleanup}>Review and open old chat</button>
           <button class="lp-focus-button" type="button"
            disabled={!!cleanupBusy[current.id]||!!operatorSending[current.id]}
            onclick={()=>settlePreviousChatCleanup("KEEP")}>Keep previous chat</button>
           {#if cleanupReviewUrl[current.id]}
            <p>Old chat: <code>{cleanupReviewUrl[current.id]}</code></p>
            <button class="lp-focus-button" type="button"
              onclick={copyReviewedOldChatUrl}>Copy old chat link</button>
            <p>In the chat service, open the old chat's menu (•••), choose Delete, then confirm. Chat B stays in the protected main tab.</p>
            <div class="lp-chat-rollover-actions">
             <button class="lp-focus-button" type="button"
              disabled={!!cleanupBusy[current.id]}
              onclick={()=>settlePreviousChatCleanup("REPORTED_DELETED")}>I deleted old chat</button>
            </div>
           {/if}
           {#if cleanupNotice[current.id]}<p role="status">{cleanupNotice[current.id]}</p>{/if}
          </section>
         {/if}
        </section>
       {#if chatNotices[current.id]}<p class="lp-chat-notice" role="status">{chatNotices[current.id]}</p>{/if}
       {#if !manualDrafts[current.id] && continuationNotices[current.id]}
        <p class="lp-chat-notice" role="status">{continuationNotices[current.id]}</p>
       {/if}
       {#if manualDrafts[current.id]}
        <section class="lp-manual-handoff" aria-label="Manual chat handoff">
         <div class="lp-manual-handoff-header">
          <strong>Manual chat handoff</strong>
          <div class="lp-manual-handoff-actions">
           <button class="lp-focus-button" type="button" disabled={!nativeDesktop||mounting||operatorSending[current.id]||continuationBusy[current.id]||!mountedSlots.includes(current.id)||!bookmarkAvailable[current.id]||rolloverStatuses[current.id]?.sendBlocked===true} onclick={sendReviewedDraftOnce}>Send once</button>
           <button class="lp-focus-button" type="button" onclick={copyManualDraft}>Copy draft</button>
           <button class="lp-focus-button" type="button" disabled={continuationBusy[current.id]||operatorSending[current.id]} onclick={dismissManualDraft}>Close draft</button>
          </div>
         </div>
         <p>Unverified MCP client content. Review its scope before sending once or copying. Save the exact existing conversation link first; sending is bound to that link. Login, delivery and results are not verified.</p>
         <textarea bind:this={manualDraftArea} aria-label="Review and copy chat service handoff draft" readonly value={manualDrafts[current.id]} rows="3"></textarea>
         {#if manualDraftNotices[current.id]}<p role="status">{manualDraftNotices[current.id]}</p>{/if}
         <div class="lp-operator-response" aria-label="Manual response continuation">
          <label for="lp-operator-reply">Chat reply (pasted by operator)</label>
          <textarea id="lp-operator-reply" bind:value={manualReplies[current.id]} maxlength="16000" rows="3" placeholder="Paste reply. Codex review holds above 3,000 UTF-8 bytes; manual review remains available."></textarea>
          <label for="lp-operator-next">Follow-up instruction (review required; optional)</label>
          <input id="lp-operator-next" bind:value={nextActions[current.id]} maxlength="800" placeholder="Paste a reviewed Codex suggestion, or leave blank for clarification." />
          <button type="button" class="lp-focus-button" disabled={operatorSending[current.id]||continuationBusy[current.id]||!nativeDraftFingerprints[current.id]} onclick={prepareNextDraft}>Prepare next draft</button>
          {#if continuationNotices[current.id]}<p role="status">{continuationNotices[current.id]}</p>{/if}
         </div>
        </section>
       {/if}
        </div>
        {#if mountedSlots.includes(current.id) &&
          ["REVIEW_REQUIRED","AMBIGUOUS_HOLD","UNKNOWN"].includes(operatorAttemptStatus[current.id]??"")}
         <section class="lp-work-attention" aria-label="Pending chat send review" role="status">
          {#if operatorAttemptStatus[current.id]==="REVIEW_REQUIRED"}
           <p>Review the original conversation before continuing. Sending is not verified.</p>
           <button type="button" class="lp-focus-button"
            disabled={!nativeDesktop||!bookmarkAvailable[current.id]||
             !!operatorReviewBusy[current.id]||!!operatorSending[current.id]||
             !!continuationBusy[current.id]}
            onclick={confirmHeldOperatorReview}>I reviewed this chat</button>
          {:else}
           <p>Send outcome is uncertain. Do not retry; inspect recovery details.</p>
          {/if}
         </section>
        {/if}
        {#if operatorReviewNotice[current.id]}
         <p role="status" class="lp-work-inline-notice">{operatorReviewNotice[current.id]}</p>
        {/if}
        <button type="button" class="lp-work-diagnostics-toggle" data-testid="work-diagnostics-toggle"
         aria-expanded={showDiagnostics} aria-controls="lp-work-diagnostics"
         onclick={toggleWorkDiagnostics}>{showDiagnostics?"Hide diagnostics":"Diagnostics and testing"}</button>
        {#if showDiagnostics}
         <div id="lp-work-diagnostics" class="lp-work-diagnostics">
         <section class="lp-browser-activity-section" aria-label="Browser RAM inspection">
          <div class="lp-browser-download-tools">
           <strong>Browser RAM</strong>
           <button type="button" class="lp-focus-button"
            disabled={!nativeDesktop||browserMemoryBusy}
            onclick={inspectBrowserMemory}>Measure once</button>
          </div>
          <p class="lp-browser-tool-description">Normal shared WebView2 profile only. Excludes Tauri, Node and Crashpad; no background monitoring.</p>
          {#if browserMemory}
           <p role="status">{browserMemory.status==="COMPLETE"
             ? "Private commit: "+browserMemory.privateCommitMib+" MiB · Working set: "+browserMemory.workingSetMib+" MiB"
             : "Partial snapshot — full-profile memory cannot be reported"}</p>
           <p>{browserMemory.measuredCount}/{browserMemory.processCount} processes measured
            · {browserMemory.rendererProcesses} renderer processes
            {#if browserMemory.rendererPrivateCommitMib!==null}
             · Renderer private commit: {browserMemory.rendererPrivateCommitMib} MiB
            {/if}
           </p>
          {/if}
          {#if browserMemoryNotice}<p role="status">{browserMemoryNotice}</p>{/if}
         </section>
         <div class="lp-browser-activity-section">
        {#if mountedSlots.includes(current.id)}
         <div class="lp-workspace-evidence" aria-label="Workspace progress evidence">
         <span>Chat response: {responseHints[current.id]??"UNKNOWN"} (UI only)</span>
         <button type="button" class="lp-focus-button" disabled={checkingChatStatus[current.id]} onclick={()=>inspectChatStatus(current.id)}>Check status</button>
          <span>Send attempt: {operatorAttemptStatus[current.id]==="REVIEW_REQUIRED"
            ?"Review required":operatorAttemptStatus[current.id]==="NO_PENDING"
            ?"No pending attempt":operatorAttemptStatus[current.id]==="AMBIGUOUS_HOLD"
            ?"Recovery required":operatorAttemptStatus[current.id]==="UNKNOWN"
            ?"Status unavailable":"Not checked"} (local record, not chat delivery proof)</span>
          <button type="button" class="lp-focus-button"
            disabled={!!operatorAttemptBusy[current.id]}
            onclick={()=>refreshOperatorAttemptStatus(current.id)}>Refresh send status</button>
          {#if operatorAttemptStatus[current.id]==="AMBIGUOUS_HOLD"}
           <span role="status">Multiple unresolved attempts were detected. Do not retry or clear them automatically.</span>
          {:else if operatorAttemptStatus[current.id]==="UNKNOWN"}
           <span role="status">Send status unavailable. Inspect recovery before another prompt.</span>
          {/if}
          {#if operatorReviewNotice[current.id]}<span role="status">{operatorReviewNotice[current.id]}</span>{/if}
          <details class="lp-browser-detail"><summary>Interrupted state recovery</summary>
           <p>Requires native confirmation and proof the previous lock owner exited. Does not send a prompt or release its pending review.</p>
           <button type="button" class="lp-focus-button"
             disabled={!nativeDesktop||!!operatorLockBusy[current.id]}
             onclick={recoverInterruptedOutbox}>Recover interrupted outbox lock</button>
           {#if operatorLockNotice[current.id]}<span role="status">{operatorLockNotice[current.id]}</span>{/if}
           <button type="button" class="lp-focus-button"
             disabled={!nativeDesktop||!!pluginHoldBusy[current.id]}
             onclick={()=>refreshChatPluginHold(current.id)}>Check plugin hold</button>
           {#if pluginHoldMessage[current.id]}
            <span role="status">{pluginHoldMessage[current.id]}</span>
           {/if}
          </details>
         {#if chatWatching[current.id]}
          <button type="button" class="lp-focus-button"
            onclick={()=>stopChatWatch(current.id)}>Stop monitoring</button>
         {:else if ["WAITING","GENERATING"].includes(responseHints[current.id]??"")}
          <button type="button" class="lp-focus-button"
            onclick={()=>startChatWatch(current.id)}>Monitor status</button>
         {/if}
         {#if chatWatchNotice[current.id]}
          <span role="status">{chatWatchNotice[current.id]}</span>
         {/if}
         <span>GitHub progress: {(githubScopeKeys[current.id]===((githubRepos[current.id]??"").trim()+"@"+(githubBranches[current.id]??"").trim()) ? githubResults[current.id]?.status??"NOT_CHECKED" : "NOT_CHECKED")} (read-only, unverified for completion)</span>
        </div>
       {/if}
       <section class="lp-workspace-evidence" aria-label="Goal lifecycle display-only status">
        <strong>Goal lifecycle: {goalLifecycle.stage}</strong>
        <span>{goalLifecycle.nextAction}</span>
        <span>Goal approval: {goalLifecycle.goalApproval}; Chat identity: {goalLifecycle.chatIdentity};
         Source: {goalLifecycle.sourceEvidence}; QA: {goalLifecycle.qa}.</span>
        <span>Display only: no goal approval, verified chat result or next prompt authorization.</span>
       </section>
        </div>
        <details class="lp-browser-detail"><summary>conversation link</summary>
      {#if mountedSlots.includes(current.id)}
       <div class="lp-chat-bookmark-actions" aria-label="Chat bookmarks">
        <button class="lp-focus-button" type="button" disabled={bookmarkBusy||mounting} onclick={saveChatBookmark}>Save chat link</button>
        {#if bookmarkAvailable[current.id]}
         <button class="lp-focus-button" type="button" disabled={bookmarkBusy||mounting} onclick={reopenChatBookmark}>Reopen saved</button>
         <button class="lp-focus-button" type="button" disabled={bookmarkBusy||mounting} onclick={forgetChatBookmark}>Forget link</button>
        {/if}
       </div>
      {/if}
        </details>
        <details class="lp-browser-detail"><summary>Goal and GitHub details</summary>
      <section class="lp-workspace-evidence" aria-label="Native Codex V1 goal status">
       <div class="lp-browser-download-tools">
        <strong>Native Codex V1 goals</strong>
        <button type="button" class="lp-focus-button" disabled={nativeCodexGoalBusy||!nativeDesktop}
         onclick={refreshNativeCodexGoals}>Refresh goal status</button>
       </div>
       <span>Runs are app-wide, not linked to this conversation. Task results and recorded local checks are not independent QA or final acceptance.</span>
       {#each nativeCodexGoals as run (run.runId)}
        <p><code>{run.runId}</code> · {run.mode} · {run.state}
         · checkpoint {run.checkpointRevision} · {run.tasks.length}/{run.taskCount} task records</p>
        {#if run.mode==="READ_ONLY" && run.state==="REVIEW_COMPLETE"}
         <button type="button" class="lp-focus-button"
          disabled={!nativeDesktop||!mountedSlots.includes(current.id)||
            !bookmarkAvailable[current.id]||!!pluginPreflightBusy[current.id]}
          onclick={()=>checkPluginGoalScope(run.runId)}>Check chat plugin scope</button>
        {/if}
        {#each run.tasks as task (task.id)}
         <p>{task.id}: {task.state} · local check: {task.recordedCheck}
          {#if task.lastExitCode!==null} · last exit code: {task.lastExitCode}{/if}
         </p>
        {/each}
       {/each}
       {#if nativeCodexGoalTruncated}
        <span>Showing the 10 most recently registered Codex V1 runs.</span>
       {/if}
       <span role="status">{nativeCodexGoalMessage}</span>
       {#if pluginPreflightNotice[current.id]}
        <span role="status">Run {pluginPreflightRun[current.id]}:
         {pluginPreflightNotice[current.id]}</span>
       {/if}
       <span>Plugin scope check is read-only. It cannot link OAuth, issue a binding code or send a chat message.</span>
      </section>
      <section class="lp-public-github" aria-label="Public GitHub repository progress">
       <strong>Public GitHub progress</strong>
       <div class="lp-public-github-fields">
        <input aria-label="GitHub repository" placeholder="owner/repository" maxlength="201" bind:value={githubRepos[current.id]} />
        <input aria-label="GitHub branch" placeholder="branch" maxlength="200" bind:value={githubBranches[current.id]} />
        <button class="lp-focus-button" type="button" disabled={githubBusy[current.id]} onclick={inspectPublicGitHub}>Check GitHub</button>
       </div>
       {#if githubResults[current.id] && githubScopeKeys[current.id]===((githubRepos[current.id]??"").trim()+"@"+(githubBranches[current.id]??"").trim())}
        <p role="status">{githubResults[current.id].status}{githubResults[current.id].reason?" — "+githubResults[current.id].reason:""}</p>
        {#if githubResults[current.id].headSha}
         <p>HEAD: <code>{githubResults[current.id].headSha}</code></p>
        {/if}
        {#if githubResults[current.id].commits?.length}
         <p>{githubResults[current.id].commits?.length} new commit(s) since the saved session baseline. Review required; this does not prove chat service completion.</p>
        {/if}
       {/if}
      </section>
        </details>
        <details class="lp-browser-detail"><summary>Supporting-page observation</summary>
      {#if mountedSlots.includes(current.id)}
       <section class="lp-browser-observation" aria-label="Compact browser observation">
        <button type="button" class="lp-focus-button" aria-expanded={!!observationOpen[current.id]}
         onclick={toggleObservation}>
         {observationOpen[current.id]?"Hide compact observation":"Compact observation"}
        </button>
        {#if observationOpen[current.id]}
         <p>One explicitly approved public HTTPS supporting tab only. Choose
          whether this one-time grant can be consumed by the local desktop or the
          authenticated workspace MCP/CLI owner. Page labels may contain private
          data: do not approve account pages or sensitive sites. The main chat tab is excluded.</p>
         <p>Eligible site: <strong>{observationStatus[current.id]?.eligibleOrigin??"Not available — refresh status"}</strong></p>
         <div class="lp-browser-observation-tools">
          <button type="button" class="lp-focus-button"
           disabled={observationBusy[current.id]||tabBusy[current.id]||
            !tabs[current.id]||tabs[current.id].activeTab==="main"||
            !observationStatus[current.id]?.eligibleOrigin||
            !observationStatus[current.id]?.pageFingerprint}
           onclick={allowObservation}>Allow one snapshot</button>
          <select aria-label="Snapshot recipient" bind:value={observationRecipient[current.id]}>
           <option value="desktop">Desktop only</option>
           <option value="mcp">Workspace MCP/CLI client only</option>
          </select>
          <select aria-label="Snapshot mode" bind:value={observationMode[current.id]}>
           <option value="compact">Compact</option><option value="delta">Delta</option>
          </select>
          <button type="button" class="lp-focus-button"
           disabled={observationBusy[current.id]||!observationStatus[current.id]?.armed||
            observationStatus[current.id]?.recipient!=="desktop"}
           onclick={readObservation}>Read locally</button>
          <button type="button" class="lp-focus-button"
           disabled={observationBusy[current.id]||!observationStatus[current.id]?.armed}
           onclick={cancelObservation}>Cancel approval</button>
          <button type="button" class="lp-focus-button" disabled={observationBusy[current.id]}
           onclick={()=>refreshObservation(current.id)}>Refresh</button>
          {#if observationStatus[current.id]?.armed}<span role="status">One snapshot approved for {observationStatus[current.id].recipient}</span>{/if}
         </div>
         {#if observationNotice[current.id]}<p role="status">{observationNotice[current.id]}</p>{/if}
         {#if observationText[current.id]}<pre>{observationText[current.id]}</pre>{/if}
        {/if}
       </section>
      {/if}
        </details>
         </div>
        {/if}
        {:else if browserPanel[current.id]==="library"}
      {#if mountedSlots.includes(current.id)}
       <section class="lp-browser-library" aria-label="Browser history and bookmarks">
        <div class="lp-browser-library-tools">
  
         <button type="button" class="lp-focus-button"
          disabled={bookmarkListBusy[current.id]||tabBusy[current.id]||
            !tabs[current.id]||tabs[current.id].activeTab==="main"}
          onclick={addCurrentBookmark}>Bookmark this tab</button>
        </div>
        {#if libraryOpen[current.id]}
         <div class="lp-browser-library-sections">
          <div>
           <strong>Saved bookmarks</strong>
           {#if !browserBookmarks[current.id]?.length}<p>No supporting-page bookmarks saved.</p>{/if}
           {#each browserBookmarks[current.id]??[] as url (url)}
            <div class="lp-browser-library-link">
             <button type="button" onclick={()=>openLibraryUrl(url)} title={url}>{url}</button>
             <button type="button" aria-label={"Remove bookmark "+url}
              disabled={bookmarkListBusy[current.id]} onclick={()=>deleteBookmark(url)}>×</button>
            </div>
           {/each}
          </div>
          <div>
           <strong>Recent support pages (current app session only)</strong>
           {#if !sessionHistory[current.id]?.length}<p>No recent supporting-page navigation.</p>{/if}
           {#each sessionHistory[current.id]??[] as url (url)}
            <div class="lp-browser-library-link">
             <button type="button" onclick={()=>openLibraryUrl(url)} title={url}>{url}</button>
            </div>
           {/each}
          </div>
         </div>
        {/if}
       </section>
      {/if}
       {:else if browserPanel[current.id]==="downloads"}
      {#if mountedSlots.includes(current.id)}
       <section class="lp-browser-downloads" aria-label="Browser download manager">
        <div class="lp-browser-download-tools">
  
         <button type="button" class="lp-focus-button"
          disabled={downloadBusy[current.id]||downloads[current.id]?.armed||
            !tabs[current.id]||tabs[current.id].activeTab==="main"}
          onclick={()=>downloadPermission("arm_browser_download")}>Allow next download</button>
         <button type="button" class="lp-focus-button"
          disabled={downloadBusy[current.id]||!downloads[current.id]?.armed}
          onclick={()=>downloadPermission("cancel_browser_download_arm")}>Cancel approval</button>
         <button type="button" class="lp-focus-button"
          disabled={downloadBusy[current.id]} onclick={()=>refreshDownloads(current.id)}>Refresh</button>
         {#if downloads[current.id]?.armed}<span role="status">One download armed</span>{/if}
        </div>
        {#if downloadOpen[current.id]}
         <div class="lp-download-list">
          <p>Default: blocked. Download request URLs must match the approved page origin. Cross-site/CDN requests are denied. Approved files use random .bin names in app-local data; transfers have no in-progress size limit. Do not execute files without verification.</p>
          {#if !downloads[current.id]?.records?.length}<p>No observed download events for this workspace.</p>{/if}
          {#each downloads[current.id]?.records??[] as item,i (i)}
           <p><strong>{item.status}</strong>{item.fileName?" · "+item.fileName:""}</p>
          {/each}
          {#if downloadMessage[current.id]}<p role="status">{downloadMessage[current.id]}</p>{/if}
         </div>
        {/if}
       </section>
      {/if}
       {:else if browserPanel[current.id]==="permissions"}
      {#if mountedSlots.includes(current.id)}
       <section class="lp-browser-permissions" aria-label="Browser site permissions">
        <div class="lp-browser-permission-tools">
  
         <button type="button" class="lp-focus-button"
          disabled={permissionsBusy[current.id]}
          onclick={()=>inspectSitePermissions(current.id)}>Refresh permissions</button>
        </div>
        {#if permissionsOpen[current.id]}
         <div class="lp-browser-permission-list">
          <strong>New requests: denied by default</strong>
          <p>Camera, microphone, location, notifications, clipboard read,
           screen capture, file-system access and other site permission prompts
           are not granted by this application.</p>
          <p>Existing WebView2 permissions saved before this policy are not audited
           or cleared here. Sign-in cookies are not changed.</p>
          {#if permissionsNotice[current.id]}<p role="status">{permissionsNotice[current.id]}</p>{/if}
          {#if permissionSnapshots[current.id]?.events?.length}
           <strong>Recent blocked permission types (current app session)</strong>
           {#each permissionSnapshots[current.id].events as item,i (i)}
            <p>{item.permission}: {item.status}</p>
           {/each}
          {:else}
           <p>No blocked requests observed or status not yet refreshed.</p>
          {/if}
         </div>
        {/if}
       </section>
      {/if}
       {/if}
       </div>
      </aside>
     {/if}
    </div>
   </div>
  </section>
 </main>
</div>
