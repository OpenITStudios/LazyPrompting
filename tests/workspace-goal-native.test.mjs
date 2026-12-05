import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {handleNativeWorkspaceGoal} from "../src/prompt/native-workspace-goal.mjs";
import {PromptOutbox} from "../src/prompt/prompt-outbox.mjs";
import {CheckpointStore} from "../src/supervisor/checkpoint-store.mjs";
import {CapabilityRouter} from "../src/gateway/capability-router.mjs";

const sha="a".repeat(40);
const proposal=(workspaceId="workspace-01")=>({
 workspaceId,repository:"OpenITStudios/Example",branch:"Local",
 baseSha:sha,objective:"Improve browser efficiency with bounded evidence.",
 acceptance:["Compare resource metrics without regressing browser controls."],
 constraints:["Preserve native STOP."],nonGoals:[],
 preserve:["Keep existing ChatGPT conversation identity."],
 allowedActions:["Inspect source"],
 limits:{maxIterations:6,maxMinutes:120,maxModelTokens:12000}
});
const approval=contract=>({
 source:"NATIVE_HOST",trusted:true,operatorApproved:true,
 operation:"APPROVE_GOAL",goalId:contract.goalId,
 workspaceId:contract.workspaceId,goalHash:contract.goalHash,
 revision:contract.revision,repository:contract.repository,
 branch:contract.branch,baseSha:contract.baseSha
});
const call=(action,dataDir,payload)=>
 handleNativeWorkspaceGoal({action,dataDir,payload});

test("Code Mode avoids extra restart/probe after a verified goal read",async()=>{
 // Source-structure regression only. Windows gateway lifecycle must still be
 // independently tested; a lost gateway process must hold, never auto-retry.
 const rust=await readFile(new URL("../apps/desktop/src-tauri/src/browser_mcp_pipe.rs",
  import.meta.url),"utf8");
 const start=rust.indexOf("let (workspace_goal_status,workspace_goal_key)=");
 const invoke=rust.indexOf("let output=tauri::async_runtime::spawn_blocking",start);
 const post=rust.indexOf("if let Some((ws,lease))=workspace_goal_key.as_ref()",invoke);
 const end=rust.indexOf("if let Some(ws)=handoff_workspace",post);
 assert.ok(start>=0 && invoke>start && post>invoke && end>post);
 const pre=rust.slice(start,invoke);
 const call=rust.slice(invoke,post);
 const recheck=rust.slice(post,end);
 assert.match(pre,/gateway\.probe_packaged\(&root\)/);
 assert.match(pre,/leases\.capture_owned\(ws,client\.unwrap\(\)\)/);
 assert.match(pre,/Some\(\(key,lease\)\) if key==ws=>lease\.clone\(\)/);
 assert.match(pre,/Some\(\(ws\.to_owned\(\),lease\)\)/);
 assert.equal((pre.match(/leases\.require_current\(ws,&lease\)/g)??[]).length,2);
 assert.match(call,/if workspace_goal_status\.is_none\(\)/);
 assert.match(call,/gateway\.request_code_mode/);
 assert.match(recheck,/gateway\.workspace_goal/);
 assert.equal((recheck.match(/leases\.require_current\(ws,lease\)/g)??[]).length,2);
 assert.match(pre,/helium_key\.as_ref\(\)\.or\(handoff_lease\.as_ref\(\)\)/);
 assert.match(call,/composition_lease\.as_ref\(\)/);
 assert.match(call,/handoff_lease_for_callback\.as_ref\(\)/);
 assert.match(call,/require_handoff_lease\(\)\?;\s*inbox\.retain\(draft\)/);
 assert.match(call,/require_handoff_lease\(\)\?;\s*inbox\.advance\(/);
 const tail=rust.slice(end,rust.indexOf("match verified",end));
 assert.match(tail,/workspace_goal_key\.as_ref\(\)[\s\S]*?leases\.require_current\(ws,lease\)[\s\S]*?Ok\(output\)/);
 assert.doesNotMatch(recheck,/gateway\.probe_packaged\(/);
 assert.match(recheck,/if Some\(current\)!=workspace_goal_before/);
});

test("native-private goal is operator reviewed, durable and never dispatched",async t=>{
 const root=await mkdtemp(join(tmpdir(),"lp-native-goal-"));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const empty=await call("status",root,{workspaceId:"workspace-01"});
 assert.equal(empty.phase,"UNINITIALIZED");
 assert.equal(empty.goalId,null);
 assert.equal(empty.checkpointVersion,null);
 assert.equal(empty.nextPromptAllowed,false);
 const prepared=await call("preview",root,{
  goalId:"goal-01",request:proposal()
 });
 assert.equal(prepared.source,"NATIVE_WORKSPACE_GOAL_PREVIEW");
 const contract=prepared.contract;
 assert.equal(contract.goalId,"goal-01");
 assert.equal(contract.revision,1);
 assert.equal(contract.goalHash.length,64);
 assert.equal((await call("status",root,{workspaceId:"workspace-01"})).phase,
  "UNINITIALIZED","preview is read-only");
 await assert.rejects(()=>call("commit",root,{
  contract,approval:{...approval(contract),source:"MODEL"}
 }),/NATIVE_GOAL_APPROVAL_REQUIRED/);
 await assert.rejects(()=>call("commit",root,{
  contract,approval:{...approval(contract),goalHash:"f".repeat(64)}
 }),/NATIVE_GOAL_APPROVAL_REQUIRED/);
 const stored=await call("commit",root,{contract,approval:approval(contract)});
 assert.equal(stored.phase,"PAUSED");
 assert.equal(stored.chatState,"UNBOUND");
 assert.equal(stored.checkpointVersion,0);
 assert.equal(stored.operatorApproved,true);
 assert.equal(stored.sourceVerified,false);
 assert.equal(stored.chatTurnVerified,false);
 assert.equal(stored.nextPromptAllowed,false);
 assert.equal(stored.qa,"NOT_EXECUTED");
 assert.deepEqual(await call("status",root,{workspaceId:"workspace-01"}),stored,
  "restart-style read uses the same canonical checkpoint");
 const duplicate=await call("preview",root,{goalId:"goal-02",request:proposal()});
 assert.equal(duplicate.reason,"GOAL_ALREADY_EXISTS");
 await assert.rejects(()=>call("commit",root,{contract,approval:approval(contract)}),
  /ALREADY_INITIALIZED/);
 assert.equal((await call("status",root,{workspaceId:"workspace-02"})).phase,
  "UNINITIALIZED","second workspace cannot read first goal");
 for(const wrong of [
  {action:"status",dataDir:root,payload:{workspaceId:"workspace-11"}},
  {action:"preview",dataDir:root,payload:{goalId:"bad",request:{...proposal(),approved:true}}},
  {action:"commit",dataDir:root,payload:{contract:{...contract,objective:"changed"},
   approval:approval(contract)}}
 ])await assert.rejects(()=>handleNativeWorkspaceGoal(wrong));
});

test("unsettled outbox effect blocks checkpoint approval before any send",async t=>{
 const root=await mkdtemp(join(tmpdir(),"lp-native-goal-hold-"));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const outbox=new PromptOutbox(join(root,"outbox.json"));
 const pending=await outbox.reserve({workspaceId:"workspace-03",
  sessionId:"session-03",taskId:"task-03",contextRevision:0,
  prompt:"Synthetic pending intent; not sent",promptLimit:3});
 assert.equal(pending.reserved,true);
 const preview=await call("preview",root,{
  goalId:"goal-03",request:proposal("workspace-03")});
 // A preview may display an unchanged proposal, but no approval can commit.
 if(preview.contract) {
  const value=await call("commit",root,{
   contract:preview.contract,approval:approval(preview.contract)});
  assert.equal(value.reason,"GOAL_OUTBOX_NOT_QUIESCENT");
 }else{
  assert.equal(preview.reason,"GOAL_OUTBOX_NOT_QUIESCENT");
 }
 assert.equal((await call("status",root,{workspaceId:"workspace-03"})).phase,
  "UNINITIALIZED");
});

test("Code Mode combines native-scoped goal health with a pure status read",async()=>{
 const root=await mkdtemp(join(tmpdir(),"lp-native-goal-code-mode-"));
 try{
  const preview=await call("preview",root,{
   goalId:"goal-05",request:proposal("workspace-05")});
  const status=await call("commit",root,{
   contract:preview.contract,approval:approval(preview.contract)});
  const gateway=new CapabilityRouter();
  try{
   const code=[
    "const g=await tools.workspace_goal.status();",
    "const s=await tools.supervisor.status();",
    "return {phase:g.phase,revision:g.goalRevision,",
    "review:g.requiresReconciliation,qa:g.qa,",
    "next:g.nextPromptAllowed,backend:s.gateway};"
   ].join("\n");
   const result=await gateway.executeNativeCode(code,
    null,null,null,null,null,null,null,null,null,null,status);
   assert.equal(result.status,"OK",JSON.stringify(result));
   assert.equal(result.structuredContent.toolCalls,2);
   const individual=(await gateway.invoke("supervisor.status",{})).structuredContent;
   assert.deepEqual(result.structuredContent.value,{
    phase:"PAUSED",revision:1,review:false,qa:"NOT_EXECUTED",
    next:false,backend:individual.gateway
   });
   // This is only a source-fixture round-trip comparison, not a token claim.
   const outerRoundTrips={separate:2,composed:1};
   assert.equal(outerRoundTrips.separate-outerRoundTrips.composed,1);
   assert.equal((await gateway.invoke("code_mode.execute",{code})).code,
    "CODE_MODE_CAPABILITY_DENIED");
   const forged=await gateway.executeNativeCode(code,
    null,null,null,null,null,null,null,null,null,null,
    {...status,nextPromptAllowed:true});
   assert.equal(forged.code,"CODE_MODE_WORKSPACE_GOAL_INVALID");
   const badVersion=await gateway.executeNativeCode(code,
    null,null,null,null,null,null,null,null,null,null,
    {...status,checkpointVersion:-1});
   assert.equal(badVersion.code,"CODE_MODE_WORKSPACE_GOAL_INVALID");
   const missingVersion=await gateway.executeNativeCode(code,
    null,null,null,null,null,null,null,null,null,null,
    Object.fromEntries(Object.entries(status).filter(([key])=>key!=="checkpointVersion")));
   assert.equal(missingVersion.code,"CODE_MODE_WORKSPACE_GOAL_INVALID");
   const wrong=await gateway.executeNativeCode(code,
    null,null,null,null,null,null,null,null,null,null,
    {...status,workspaceId:"workspace-11"});
   assert.equal(wrong.code,"CODE_MODE_WORKSPACE_GOAL_INVALID");
   // A same-workspace checkpoint transition must change the bounded
   // status fingerprint/version; Code Mode cannot silently reuse an old read.
   const checkpoint=new CheckpointStore(join(root,"goal-contracts",
    "workspace-05","checkpoint.json"));
   const stopped=await checkpoint.apply({
    type:"STOP",goalId:preview.contract.goalId,expectedVersion:0
   });
   assert.equal(stopped.ok,true);
   const latest=await call("status",root,{workspaceId:"workspace-05"});
   assert.equal(latest.phase,"STOPPED");
   assert.equal(latest.checkpointVersion,1);
   assert.notDeepEqual(latest,status);
   const compact=await gateway.executeNativeCode(code,
    null,null,null,null,null,null,null,null,null,null,latest);
   assert.equal(compact.status,"OK",JSON.stringify(compact));
   assert.equal(compact.structuredContent.value.phase,"STOPPED");
  }finally{await gateway.close();}
 }finally{await rm(root,{recursive:true,force:true});}
});

test("native goal status never projects a malformed pending task as clear",async t=>{
 const root=await mkdtemp(join(tmpdir(),"lp-native-goal-task-"));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const workspaceId="workspace-01";
 const {contract}=await call("preview",root,{goalId:"goal-01",request:proposal()});
 await call("commit",root,{contract,approval:approval(contract)});
 const checkpoint=new CheckpointStore(join(root,"goal-contracts",workspaceId,"checkpoint.json"));
 const initial=await checkpoint.read();
 const status=()=>call("status",root,{workspaceId});
 assert.equal((await status()).pendingTask,false);
 for(const pendingTaskId of [undefined,""," ","bad/id","a".repeat(129),0,false,{},["task-01"]]){
  await checkpoint.writeAtomically({...initial,pendingTaskId});
  await assert.rejects(status,/GOAL_CHECKPOINT_SCOPE_INVALID/);
 }
 for(const phase of ["PAUSED","STOPPED","RECONCILE_REQUIRED"]){
  await checkpoint.writeAtomically({...initial,phase,pendingTaskId:"task-01"});
  const receipt=await status();
  assert.equal(receipt.phase,phase);
  assert.equal(receipt.pendingTask,true);
  assert.equal(receipt.nextPromptAllowed,false);
 }
 await checkpoint.writeAtomically(initial);
 assert.equal((await status()).pendingTask,false);
});

test("native workspace routes and standalone handoff preserve the original lease lifetime",async()=>{
 const rust=await readFile(new URL("../apps/desktop/src-tauri/src/browser_mcp_pipe.rs",
  import.meta.url),"utf8");
 const section=(from,to)=>{
  const a=rust.indexOf(from),b=rust.indexOf(to,a+from.length);
  assert.ok(a>=0&&b>a);
  return rust.slice(a,b);
 };
 const goal=section('value["workspaceGoalAction"].as_str()', 'value["chatRolloverAction"].as_str()');
 assert.match(goal,/leases\.claim_owned\(&ws,client\.unwrap\(\)\)/);
 assert.match(goal,/\.await;[\s\S]*?leases\.require_current\(&ws,&lease\)/);
 assert.match(goal,/Err\(_\) if action=="prepare"=>Err\("GOAL_COMMIT_RECONCILE_REQUIRED"/);
 const rollover=section('value["chatRolloverAction"].as_str() {\n                        let args', 'value["codeModeAction"].as_str()');
 assert.match(rollover,/leases\.claim_owned\(ws,client\.unwrap\(\)\)/);
 assert.match(rollover,/Ok\(Ok\(report\)\) => match leases\.require_current\(ws,&lease\)/);
 const handoff=section("let (handoff_workspace,handoff_status,handoff_lease)=", "let (helium_binding,helium_key)=");
 assert.match(handoff,/leases\.capture_owned\(ws,client\.unwrap\(\)\)/);
 assert.match(handoff,/leases\.require_current\(ws,&lease\)/);
 assert.match(handoff,/Some\(\(ws\.to_owned\(\),lease\)\)/);
 const direct=section('value["manualChatAction"].as_str()', "let request=serde_json::from_value::<BrowserRequest>");
 assert.match(direct,/leases\.claim_owned\(workspace, client\.unwrap\(\)\)/);
 assert.equal((direct.match(/leases\.require_current\(workspace,&lease\)/g)??[]).length,2);
 assert.match(direct,/BROWSER_MCP_EFFECT_RECONCILE_REQUIRED/);
});

test("native goal approval checks the original lease before dialog and commit",async()=>{
 const route=await readFile(new URL("../apps/desktop/src-tauri/src/browser_mcp_pipe.rs",
  import.meta.url),"utf8");
 const native=await readFile(new URL("../apps/desktop/src-tauri/src/workspace_goal_native.rs",
  import.meta.url),"utf8");
 const start=route.indexOf('value["workspaceGoalAction"].as_str()');
 const end=route.indexOf('value["chatRolloverAction"].as_str()',start);
 assert.ok(start>=0&&end>start);
 const request=route.slice(start,end);
 assert.match(request,/let captured=lease\.clone\(\);[\s\S]*?workspace_goal_native::request\([\s\S]*?move \|\| owner\.require_current\(&key,&captured\)/);
 assert.match(request,/\.await;[\s\S]*?leases\.require_current\(&ws,&lease\)/);
 const begin=native.indexOf("fn do_request(");
 const finish=native.indexOf("fn helium_binding_phase(",begin);
 assert.ok(begin>=0&&finish>begin);
 const body=native.slice(begin,finish);
 const checks=[...body.matchAll(/require_owner\(\)\?;/g)].map(m=>m.index);
 const preview=body.indexOf('let preview = gateway.workspace_goal(');
 const dialog=body.indexOf('if !crate::operator_confirmation::confirm(');
 const approval=body.indexOf('let approval = json!(');
 const commit=body.indexOf('let saved = gateway');
 assert.equal(checks.length,3);
 assert.ok(checks[0]<preview&&preview<checks[1]&&checks[1]<dialog&&
  dialog<approval&&approval<checks[2]&&checks[2]<commit);
 assert.match(native,/spawn_blocking\(move \|\| do_request\(&app, &action, input, require_owner\)\)/);
});

test("Helium recovery preflight preserves canonical holds and rechecks the draft",async()=>{
 const native=await readFile(new URL("../apps/desktop/src-tauri/src/workspace_goal_native.rs",
  import.meta.url),"utf8");
 const start=native.indexOf("pub(crate) async fn helium_binding_preflight(");
 const end=native.indexOf("pub(crate) async fn request(",start);
 assert.ok(start>=0&&end>start);
 const section=native.slice(start,end);
 const effects=section.indexOf("cleanup_effects_clear(&app, &workspace)");
 const goal=section.indexOf('gateway.workspace_goal(&app, "status"');
 const validate=section.indexOf("verify_status(&workspace, status)");
 const phase=section.indexOf("helium_binding_phase(&status)?;");
 const draft=section.indexOf("drafts.cleanup_has_pending(&workspace)");
 assert.ok(effects>=0&&effects<goal&&goal<validate&&validate<phase&&phase<draft);
 assert.match(section,/cleanup_has_pending\(&workspace\)[\s\S]*?map_err\(\|_\| "HELIUM_RECOVERY_UNAVAILABLE"\)\?[\s\S]*?return Err\("HELIUM_MANUAL_DRAFT_PENDING"\)/);
 assert.equal((section.match(/gateway\.workspace_goal\(/g)??[]).length,1);
 assert.doesNotMatch(section,/\.commit\(|\.send\(|\.reserve\(/);
});

test("initial operator bookmark uses existing command and recovery gate without embedded navigation",async()=>{
 const native=await readFile(new URL("../apps/desktop/src-tauri/src/chat_bookmarks.rs",import.meta.url),"utf8");
 const ui=await readFile(new URL("../apps/desktop/src/App.svelte",import.meta.url),"utf8");
 const start=native.indexOf("pub async fn save_chat_bookmark(");
 const end=native.indexOf("let label = crate::embedded_webview::label_for",start);
 assert.ok(start>=0&&end>start);
 const branch=native.slice(start,end);
 assert.match(branch,/operator_url: Option<String>/);
 const confirm=branch.indexOf("crate::operator_confirmation::confirm(");
 const gate=branch.indexOf("helium_binding_preflight(&app, &workspace_id).await?");
 const write=branch.indexOf("save_initial_operator_bookmark_at(&root, &id, &url)");
 assert.ok(confirm>=0&&confirm<gate&&gate<write);
 assert.match(branch,/"sessionVerified":false/);
 assert.match(branch,/"nextPromptAllowed":false/);
 assert.doesNotMatch(branch,/control_browser\(|get_webview\(|\.navigate\(|\.eval\(/);
 assert.match(ui,/invoke<[\s\S]*?>\("save_chat_bookmark",\{workspaceId:id,operatorUrl:url\}\)/);
 assert.match(ui,/\{#key current.id\}[\s\S]*?onsubmit=\{registerInitialChatBookmark\}/);
 assert.match(ui,/await invoke\("save_chat_bookmark",\{workspaceId:id\}\)/);
});

test("closed workspace recovery uses native draft and outbox owners without browser effects",async()=>{
 const ui=await readFile(new URL("../apps/desktop/src/App.svelte",import.meta.url),"utf8");
 const native=await readFile(new URL("../apps/desktop/src-tauri/src/chat_manual_handoff.rs",import.meta.url),"utf8");
 const start=ui.indexOf('aria-label="Native recovery without workspace WebView"');
 const end=ui.indexOf("</details>",start);
 assert.ok(start>=0&&end>start);
 const panel=ui.slice(start,end);
 for(const token of ["refreshPendingManualHandoff(current.id,true)","onclick={copyManualDraft}",
  "onclick={dismissManualDraft}","refreshOperatorAttemptStatus(current.id)",
  "onclick={recoverInterruptedOutbox}"])assert.ok(panel.includes(token),token);
 assert.doesNotMatch(panel,/sendReviewedDraftOnce|prepareNextDraft|confirmHeldOperatorReview|openLocalPreview/);
 const read=ui.slice(ui.indexOf("async function refreshOperatorAttemptStatus("),
  ui.indexOf("async function prepareNextDraft("));
 assert.match(read,/"operator_chat_attempt_status"/);
 assert.doesNotMatch(read,/mountedSlots/);
 const snapshot=ui.slice(ui.indexOf("async function refreshPendingManualHandoff("),
  ui.indexOf("async function clearNativeManualHandoff("));
 assert.match(snapshot,/snapshot\.draft\.workspaceId!==id/);
 assert.match(snapshot,/nativeDraftFingerprints\[id\]!==observedFingerprint/);
 assert.match(snapshot,/snapshot\.draft!==null/);
 const dismiss=ui.slice(ui.indexOf("async function dismissManualDraft("),
  ui.indexOf("function checkRollover("));
 assert.match(dismiss,/clearNativeManualHandoff\(id,fingerprint\)/);
 assert.match(dismiss,/if\(nativeDraftFingerprints\[id\]!==fingerprint\)return;/);
 assert.match(dismiss,/continuationBusy\[id\]=true/);
 const nativeRead=native.slice(native.indexOf("pub(crate) async fn operator_chat_attempt_status("),
  native.indexOf("pub(crate) async fn advance_manual_handoff("));
 assert.match(nativeRead,/pending_operator_chat_send/);
 assert.match(nativeRead,/state\.snapshot\(&workspace_id\)/);
 assert.match(nativeRead,/state\.dismiss\(&workspace_id, &expected_fingerprint\)/);
 assert.doesNotMatch(nativeRead,/embedded_webview|get_webview\(/);
});

test("saved rollover diagnostics reuse the MCP projection and cannot authorize live effects",async()=>{
 const native=await readFile(new URL("../apps/desktop/src-tauri/src/chat_bookmarks.rs",import.meta.url),"utf8");
 const ui=await readFile(new URL("../apps/desktop/src/App.svelte",import.meta.url),"utf8");
 const start=native.indexOf("pub async fn chat_rollover_status(");
 const end=native.indexOf("let label = crate::embedded_webview::label_for",start);
 assert.ok(start>=0&&end>start);
 const saved=native.slice(start,end);
 assert.match(saved,/saved_only: Option<bool>/);
 assert.match(saved,/if saved_only == Some\(true\)/);
 assert.match(saved,/saved_rollover_status\(&root, &workspace_id\)/);
 assert.doesNotMatch(saved,/get_webview\(|\.navigate\(|\.eval\(|write_record_at\(|save_at\(/);
 const read=ui.slice(ui.indexOf("async function refreshSavedRolloverStatus("),
  ui.indexOf("async function refreshRolloverStatus("));
 assert.match(read,/savedOnly:true/);
 assert.match(read,/NATIVE_BOOKMARK_OPERATOR_REPORT/);
 assert.match(read,/r\.sendBlocked!==true/);
 assert.match(read,/r\.sourceVerified!==false\|\|r\.resultVerified!==false/);
 assert.doesNotMatch(read,/rolloverStatuses\[id\]\s*=|update_chat_rollover|sendReviewedDraftOnce|confirm_operator_chat_review/);
 const panel=ui.slice(ui.indexOf('aria-label="Native recovery without workspace WebView"'),
  ui.indexOf("</details>",ui.indexOf('aria-label="Native recovery without workspace WebView"')));
 assert.match(panel,/refreshSavedRolloverStatus\(current.id\)/);
 assert.doesNotMatch(panel,/updateChatRollover|settlePreviousChatCleanup|confirmHeldOperatorReview/);
 const live=ui.slice(ui.indexOf("async function refreshRolloverStatus("),
  ui.indexOf("async function updateChatRollover("));
 assert.match(live,/checkRollover\(r,id\)/);
 assert.doesNotMatch(live,/savedOnly/);
});

test("desktop connection status separates shell, metadata link, bookmark and execution",async()=>{
 const ui=await readFile(new URL("../apps/desktop/src/App.svelte",import.meta.url),"utf8");
 const owner=await readFile(new URL("../apps/desktop/src-tauri/src/helium_native_message.rs",import.meta.url),"utf8");
 const start=ui.indexOf("async function heliumConnection(");
 const end=ui.indexOf("type BrowserPanel=",start);
 assert.ok(start>=0&&end>start);
 const link=ui.slice(start,end);
 assert.match(link,/invoke<HeliumWorkspaceStatus>\("helium_pair_status",\{workspaceId:id\}\)/);
 assert.match(link,/invoke<unknown>\("helium_connect"\)/);
 assert.match(link,/value==="DISCONNECTED"\?"Disconnected":"Status unavailable"/);
 assert.match(link,/action==="connect"&&value==="BROWSER_ACTIVATION_REQUESTED"/);
 assert.match(link,/action==="connect"&&value==="WAITING_FOR_BROWSER_EVENT"/);
 assert.match(link,/heliumStatus="Disconnect requested"/);
 assert.doesNotMatch(link,/ensure_workspace|observe_workspace|workspace_browser\.open|setInterval|setTimeout/);
 assert.ok(ui.includes('name:"MCP client",status:nativeDesktop?"Not checked":"Unavailable"'));
 assert.ok(ui.includes('name:"Legacy embedded view"'));
 assert.ok(ui.includes('Legacy embedded view status only, not Helium'));
 assert.ok(ui.includes('Local bookmark saved":"Bookmark not confirmed"'));
 assert.ok(ui.includes('Local binding —'));
 assert.match(link,/r\.workspaceId!==id/);
 assert.match(link,/r\.automationEnabled!==false\|\|r\.nextPromptAllowed!==false/);
 assert.match(link,/workspaceState\.selectedId===id/);
 assert.ok(ui.includes('Execution binding and automated prompting remain unavailable.'));
 const nativeStatus=owner.slice(owner.indexOf("pub(crate) fn helium_pair_status("),owner.indexOf("pub(crate) fn helium_pair_end("));
 assert.match(nativeStatus,/state\.status\(\)/);
 assert.match(nativeStatus,/Some\(workspace\) => state\.workspace_status\(workspace\)/);
 assert.match(nativeStatus,/webview\.label\(\) != "main"/);
 assert.doesNotMatch(nativeStatus,/ensure_workspace|observe_workspace|claim_owned/);
 const diagnostic=owner.slice(owner.indexOf("fn workspace_status(&self, workspace: &str)"),
  owner.indexOf("fn active_status(",owner.indexOf("fn workspace_status(&self, workspace: &str)")));
 assert.match(diagnostic,/Self::observe_workspace_at\(active, workspace\)/);
 assert.match(diagnostic,/Err\("GOAL_LEASE_REQUIRED" \| "WORKSPACE_OWNED_BY_OTHER_CLIENT"\) => "STALE"/);
 assert.match(diagnostic,/"automationEnabled":false,"nextPromptAllowed":false/);
 assert.doesNotMatch(diagnostic,/claim_owned|ensure_workspace|localBindingRevision|last_hint|chat_digest/);
});
