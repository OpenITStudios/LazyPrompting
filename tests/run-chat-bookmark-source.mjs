// Read-only source-graph regression, not Rust compile or native chat service QA.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {resolve,dirname} from "node:path";
import {fileURLToPath} from "node:url";

const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const read=path=>readFileSync(resolve(root,path),"utf8");
const bookmark=read("apps/desktop/src-tauri/src/chat_bookmarks.rs");
const main=read("apps/desktop/src-tauri/src/main.rs");
const pipe=read("apps/desktop/src-tauri/src/browser_mcp_pipe.rs");
const stdio=read("apps/desktop/src-tauri/src/mcp_stdio_host.rs");
const ui=read("apps/desktop/src/App.svelte");
const css=read("apps/desktop/src/app.css");
const handoff=read("apps/desktop/src-tauri/src/chat_manual_handoff.rs");
const summary=read("apps/desktop/src/app/browser-work-summary.mjs");
let checks=0;
function yes(ok,reason){assert.ok(ok,reason);checks++;}

yes(main.includes("mod chat_bookmarks;"),"native module connected");
for(const name of ["chat_bookmark_status","save_chat_bookmark",
 "restore_chat_bookmark","forget_chat_bookmark"]){
 yes(main.includes("chat_bookmarks::"+name),"Tauri route for "+name);
 yes(ui.includes('invoke("'+name+'"') || ui.includes('>("'+name+'"'),"user-visible callback for "+name);
 yes(!stdio.includes('chat_bookmarks::'+name),"bookmark stays outside installed MCP catalog");
}
yes(bookmark.includes('webview.label() != "main"'),"only main window can bookmark");
yes(bookmark.includes('url.host_str() != Some("chatgpt.com")'),"exact chat service host");
yes(bookmark.includes('url.scheme() != "https"'),"TLS only");
yes(bookmark.includes('url.query().is_some()'),"query excluded, including temporary chat");
yes(bookmark.includes('url.fragment().is_some()'),"fragment excluded");
yes(bookmark.includes('id.len() != 36'),"UUID conversation path");
yes(bookmark.includes('read_at(&root, &id)?.ok_or_else'),"read-only existing bookmark is required to restore");
const savedRestore=bookmark.slice(bookmark.indexOf("fn saved_restore_link_at("),bookmark.indexOf("pub async fn forget_chat_bookmark("));
const savedOnlyPath=savedRestore.slice(0,savedRestore.indexOf("let label = crate::embedded_webview::label_for"));
yes(savedOnlyPath.includes("candidate_workspace_at(root, &chat_digest(&url))")&&
 savedOnlyPath.includes('if saved_only == Some(true)')&&
 savedOnlyPath.includes('saved_restore_link_at(&root, &workspace_id)')&&
 savedOnlyPath.includes('"status":"SAVED_LINK_ONLY"')&&
 savedOnlyPath.includes('"sessionVerified":false,"nextPromptAllowed":false')&&
 !savedOnlyPath.includes("control_browser(")&&!savedOnlyPath.includes("ensure_workspace("),
 "explicit saved-only restore reads exact local bookmark without browser or session effects");
yes(bookmark.includes("fn saved_restore_link_is_read_only_and_exact()"),
 "native source fixture covers missing, held, duplicate and corrupt bookmarks");
yes(ui.includes('savedOnly=!mountedSlots.includes(id)')&&
 ui.includes('"restore_chat_bookmark",{workspaceId:id,savedOnly}')&&
 ui.includes('receipt.status!=="SAVED_LINK_ONLY"')&&
 ui.includes('workspaceState.selectedId!==id||mountedSlots.includes(id)')&&
 ui.includes('navigator.clipboard.writeText(url)')&&
 ui.includes("Copy saved link for Helium"),
 "closed workspace copies an explicit local receipt, not a browser command");
yes(bookmark.includes('BOOKMARK_ACTIVE_PAGE_PROTECTED'),"active page cannot be silently replaced");
yes(bookmark.includes('BOOKMARK_ALREADY_BOUND'),"no cross-workspace saved conversation alias");
yes(bookmark.includes('MoveFileExW'),"Windows atomic source publish");
yes(bookmark.includes('BOOKMARK_INVALID'),"corrupt persisted input rejected");
yes(bookmark.includes('sessionVerified":false'),"navigation is not account/session attestation");
yes(!bookmark.includes('document.querySelector') && !bookmark.includes('document.cookie') &&
    !bookmark.includes('chat-send-candidate'),"no chat service page extraction");
const start=pipe.indexOf('value["manualChatAction"]');
const end=pipe.indexOf('let request=serde_json::from_value::<BrowserRequest>(value)',start);
yes(start>0&&end>start,"manual chat action has a distinct branch");
const manual=pipe.slice(start,end);
yes(manual.indexOf("chat_manual_handoff::prepare")>=0&&
 manual.indexOf("chat_manual_handoff::prepare")<manual.indexOf("leases.authorize"),
 "reject malformed handoff before acquiring lease");
yes(manual.includes('tauri::EventTarget::webview("main")')&&
 manual.includes('"workspace-chat-draft"'),"manual draft is presented only to the main app webview");
yes(manual.indexOf('"workspace-chat-draft"')>manual.indexOf("leases.authorize"),
 "manual draft event is emitted only after native workspace lease admission");
yes(ui.includes('listen<ManualDraftReceipt>("workspace-chat-draft"')&&
 ui.includes("acceptManualDraft(payload)"),"desktop subscribes to authenticated native preview");
yes(ui.includes("receipt.sent!==false")&&ui.includes("receipt.sessionVerified!==false")&&
 ui.includes("receipt.resultVerified!==false")&&ui.includes("receipt.nextPromptAllowed!==false"),
 "desktop rejects falsely authorized or verified preview receipts");
yes(ui.includes("navigator.clipboard?.writeText")&&ui.includes("manualDraftArea?.select()"),
 "copy has an operator-selected fallback");
yes(ui.includes("readonly value={manualDrafts[current.id]}")&&
 ui.includes("onclick={dismissManualDraft}"),"review panel cannot edit or send the prompt");
yes(css.includes(".lp-manual-handoff textarea"),"manual draft panel has bounded desktop layout");
for(const handler of ["saveChatBookmark","reopenChatBookmark","forgetChatBookmark"]){
 yes(ui.includes("onclick={"+handler+"}"),"explicit UI action: "+handler);
}
yes(css.includes(".lp-chat-bookmark-actions"),"desktop recovery layout");
// A URL-only, native-operator deletion workflow must reuse the existing
// bookmark and PromptOutbox. Source wiring is not Windows/chat service QA.
const host=read("apps/desktop/src-tauri/src/gateway_session.rs");
const gateway=read("src/gateway/mcp-gateway.mjs");
const chatCleanupRead=["review_previous_chat_cleanup","settle_previous_chat_cleanup"];
for(const name of chatCleanupRead){
 yes(main.includes("chat_bookmarks::"+name),"main-owned Tauri cleanup route "+name);
 yes(ui.includes('"'+name+'"'),"user-operated Work cleanup action "+name);
 yes(!stdio.includes(name),"no destructive cleanup MCP capability "+name);
}
yes(bookmark.includes("cleanup_candidate: Option<CleanupCandidate>"),
 "old-chat candidate belongs to existing bookmark owner");
yes(bookmark.includes("rollover_prepared: bool")&&
 bookmark.includes("BOOKMARK_ROLLOVER_NOT_PREPARED")&&
 bookmark.includes('update_rollover_at(&root,"workspace-01",&original,"PREPARE_ROLLOVER",None)'),
 "explicit rollover intent, not ordinary bookmark movement, creates a candidate");
yes(bookmark.includes("reviewed_for_manual_delete: bool")&&
 bookmark.includes("previously_reviewed_cleanup_at(&root,&workspace_id,&latest)? != reviewed")&&
 bookmark.includes("CHAT_CLEANUP_REVIEW_RETIRED")&&
 bookmark.includes("CHAT_CLEANUP_REVIEW_REQUIRED")&&
 !bookmark.includes("fn mark_cleanup_reviewed_at("),
 "legacy approval is read-only; new deletion approval is retired");
const settle=bookmark.slice(bookmark.indexOf("pub async fn settle_previous_chat_cleanup("),bookmark.indexOf("#[cfg(test)]",bookmark.indexOf("pub async fn settle_previous_chat_cleanup(")));
yes(settle.includes("cleanup_candidate_at(&root,&workspace_id,&now)? != candidate")&&
 (settle.match(/cleanup_effects_clear\(&app,&workspace_id\)\?/g)??[]).length===2,
 "both local settlement actions recheck effects and exact pair");
yes(bookmark.includes("OPERATOR_ROLLOVER_PREPARED")&&
 bookmark.includes('record.rollover_prepared = true'),
 "native Send once stays held after preparation");
yes(bookmark.includes("if !current.rollover_prepared")&&
 bookmark.includes('if switching { cleanup_effects_clear(&app,&id)?; }'),
 "unprepared bookmark change fails before slow gateway preflight");
yes(bookmark.includes("fn cleanup_candidate_at(")&&
 bookmark.includes("fn settle_cleanup_at("),"previous/current URL CAS and local resolution");
yes(bookmark.includes("BOOKMARK_PREVIOUS_CLEANUP_PENDING"),
 "pending cleanup cannot silently be overwritten or forgotten");
const forget=bookmark.slice(bookmark.indexOf("pub async fn forget_chat_bookmark("),
 bookmark.indexOf("pub async fn chat_rollover_status("));
const deleteGuard=bookmark.slice(bookmark.indexOf("fn delete_at("),bookmark.indexOf("fn main_only("));
const goalOwner=read("apps/desktop/src-tauri/src/workspace_goal_native.rs");
const forgetGoal=goalOwner.slice(goalOwner.indexOf("pub(crate) fn ensure_bookmark_forget_goal_clear("),
 goalOwner.indexOf("fn helium_binding_phase("));
yes(deleteGuard.includes("BOOKMARK_ROLLOVER_HISTORY_PROTECTED")&&
 deleteGuard.includes("record.rollover_prepared")&&deleteGuard.includes("!record.full_chat_digests.is_empty()")&&
 deleteGuard.includes("n >= CHAT_ESTIMATE_CAP_TOKENS")&&
 deleteGuard.indexOf("preflight()?;")<deleteGuard.indexOf("fs::remove_file("),
 "forget cannot erase protected local history or skip recovery preflight");
yes(forget.includes("LOCK.lock()")&&forget.includes("cleanup_effects_clear(&app, &id)?;")&&
 forget.includes("ensure_bookmark_forget_goal_clear(&app, &id)?;")&&
 forget.includes(".cleanup_has_pending(&id)?"),
 "native forget checks canonical outbox, goal and draft owner under bookmark lock");
yes(forgetGoal.includes("verify_status(workspace, status)?")&&
 forgetGoal.includes('status["phase"] != "UNINITIALIZED"')&&
 forgetGoal.includes("BOOKMARK_GOAL_PROTECTED"),
 "forget requires verified uninitialized native goal, not an assumed idle state");
yes(bookmark.includes("fn forget_preserves_rollover_and_recovery_holds()"),
 "Rust negative fixture preserves bytes on denied forget");
yes(bookmark.includes("fn cleanup_effects_clear(")&&
 host.includes("fn cleanup_pending_effects(")&&
 gateway.includes('"lazyprompting/workspaceCleanupPending"'),
 "native cleanup reuses canonical outbox via authenticated gateway");
yes(gateway.includes("store.unresolvedWorkspaceEffects({workspaceId:p.workspaceId})"),
 "all pending effects, not only chat sends, block deletion review");
yes(handoff.includes("fn cleanup_has_pending(")&&handoff.includes("self.drafts.try_lock()")&&
 bookmark.includes("drafts.cleanup_has_pending(workspace)?"),
 "pending native manual drafts and busy review lock block cleanup/switch safely");
yes(bookmark.includes("BOOKMARK_PAGE_CHANGED")&&
 bookmark.includes("chat_url(&live).as_deref()!=Some(url.as_str())"),
 "bookmark rechecks protected Chat B URL after the canonical pending-effect preflight");
yes(handoff.includes("fn cleanup_guard_denies_pending_drafts_and_busy_owner()"),
 "Rust negative fixture checks pending drafts and reverse lock contention");
yes(summary.includes('cleanupState==="PENDING_REVIEW"')&&
 summary.includes('chatState==="FULL_CONFIRMED"')&&
 summary.includes('oldChatReviewed'),
 "one presentation owner derives rollover and cleanup steps");
yes(!ui.includes('await tabAction("open_support_tab",undefined,old)')&&
 !ui.includes("cleanupReviewTab")&&!ui.includes("copyReviewedOldChatUrl")&&
 ui.includes("Prior review recovered."),
 "retired deletion workflow cannot create or close a review tab");
yes(ui.includes("rolloverRefreshQueued[id]"),
 "busy status hydration has a queued read rather than a stale result");
yes(css.includes(".lp-work-summary-step"),
 "single conversation stage indicator is styled without a second dashboard");
yes(bookmark.includes("crate::operator_confirmation::confirm("),
 "separate native user confirmation");
yes(bookmark.includes("serverDeletionVerified")&&
 !bookmark.includes('serverDeletionVerified":true'),
 "no claim of chat service server deletion verification");
yes(bookmark.includes('action=="REPORTED_DELETED"')&&
 bookmark.includes('action=="KEEP"'),
 "delete report and keep remain distinct");
yes(bookmark.includes('let _lock = LOCK.lock()')&&
 bookmark.includes('if switching { cleanup_effects_clear(&app,&id)?; }'),
 "switch checks canonical outbox while the bookmark owner is locked");
yes(bookmark.includes("fn previous_chat_cleanup_is_scoped_local_and_persistent()"),
 "Rust regression covers URL scope, cleanup persistence, Keep and local report");
yes(ui.includes('if(!await updateChatRollover("PREPARE_ROLLOVER"))return;')&&
 ui.includes("Prepare New Chat + copy Codex request")&&
 ui.includes('onclick={()=>updateChatRollover("CANCEL_ROLLOVER")}')&&
 ui.includes('r.sendBlocked===(r.state==="FULL_CONFIRMED"||r.state==="ESTIMATE_CAP_HOLD"||r.rolloverPrepared)')&&
 bookmark.includes('OPERATOR_CHAT_ESTIMATE_CAP_HOLD'),
 "one Work panel preserves prepared/sendBlocked native state");
yes(ui.includes("Recover prior review")&&
 ui.includes("Report prior deletion")&&ui.includes("Keep previous chat")&&
 !ui.includes("Review and open old chat"),
 "Work prefers retention; legacy report recovery remains available");
yes(ui.includes('onclick={()=>settlePreviousChatCleanup("KEEP")}')&&
 ui.includes('onclick={()=>settlePreviousChatCleanup("REPORTED_DELETED")}'),
 "cleanup UI does not automatically issue a deletion action");
yes(!ui.includes('fetch("/backend-api')&&
 !bookmark.includes('/backend-api/'),
 "no chat service private API delete transport");

yes(read("docs/operations/current-state.md").includes("This is the **single active continuation owner**"),
 "canonical active status file remains the single continuation owner");
console.log("Chat bookmark/handoff source graph: PASS ("+checks+
 " checks; no Rust compilation, browser use or chat service acceptance)");
