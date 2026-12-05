import assert from "node:assert/strict";
import {mkdtemp,readFile,rm,writeFile,mkdir,truncate,stat,utimes} from "node:fs/promises";
import {spawnSync} from "node:child_process";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {PromptOutbox} from "../src/prompt/prompt-outbox.mjs";
import {UncertainDeliveryReconciler} from "../src/prompt/uncertain-delivery-reconciler.mjs";
const root=await mkdtemp(join(tmpdir(),"lazy prompt outbox 'é'-"));
try{
 const outbox=new PromptOutbox(join(root,"outbox.json"));
 const req={workspaceId:"ws1",sessionId:"chat1",taskId:"t1",contextRevision:1,prompt:"Continue exact work",promptLimit:2,maxConcurrent:2};
 // Oversized state fails before JSON parsing and is never silently reset,
 // overwritten, or treated as a fresh outbox. Sparse truncation avoids
 // allocating a huge fixture in memory.
 const byteLimit=16*1024*1024;
 const oversizedFile=join(root,"oversized-outbox.json");
 await writeFile(oversizedFile,JSON.stringify({schemaVersion:1,items:[]}));
 await truncate(oversizedFile,byteLimit+1);
 const oversizedBox=new PromptOutbox(oversizedFile);
 await assert.rejects(()=>oversizedBox.read(),/OUTBOX_SIZE_LIMIT/);
 await assert.rejects(()=>oversizedBox.reserve(req),/OUTBOX_SIZE_LIMIT/);
 assert.equal((await stat(oversizedFile)).size,byteLimit+1);
 const oversizedWriteFile=join(root,"oversized-write.json");
 const oversizedWrite=new PromptOutbox(oversizedWriteFile);
 await assert.rejects(()=>oversizedWrite.transaction(state=>{
  state.testPadding="x".repeat(byteLimit);return {reserved:true};
 }),/OUTBOX_SIZE_LIMIT/);
 await assert.rejects(()=>stat(oversizedWriteFile),{code:"ENOENT"});

 const first=await outbox.reserve(req);
 assert.equal(first.reserved,true);
 const reopened=new PromptOutbox(join(root,"outbox.json"));
 const promptFile=join(root,"outbox.json");
 const mark=async file=>{
  await utimes(file,new Date("2001-01-01T00:00:00Z"),new Date("2001-01-01T00:00:00Z"));
  return {bytes:await readFile(file,"utf8"),mtime:(await stat(file)).mtimeMs};
 };
 const assertUnchanged=async(file,before)=>{
  assert.equal(await readFile(file,"utf8"),before.bytes);
  assert.equal((await stat(file)).mtimeMs,before.mtime);
 };
 const firstState=await mark(promptFile);
 assert.deepEqual(await reopened.reserve(req),{reserved:false,reason:"WORKSPACE_PROMPT_PENDING"});
 await assertUnchanged(promptFile,firstState);
 // Generic trusted transactions may return a denial-shaped receipt and
 // still mutate state; only the private no-op receipt bypasses publication.
 const genericFile=join(root,"generic-outbox.json");
 const generic=new PromptOutbox(genericFile);
 assert.deepEqual(await generic.transaction(state=>{
  state.fixtureMarker=true;
  return {reserved:false,reason:"FIXTURE"};
 }),{reserved:false,reason:"FIXTURE"});
 assert.equal((await generic.read()).fixtureMarker,true);
 const emptyReviewFile=join(root,"empty-review.json");
 const emptyReview=new PromptOutbox(emptyReviewFile);
 assert.deepEqual(await emptyReview.reviewOperatorChatAttempt({
  workspaceId:"workspace-01",conversationDigest:"a".repeat(64),promptDigest:"b".repeat(64)
 }),{reviewed:false,reason:"NO_OPERATOR_CHAT_ATTEMPT",resultVerified:false,nextPromptAllowed:false});
 await assert.rejects(()=>stat(emptyReviewFile),{code:"ENOENT"});
 const deniedBindFile=join(root,"denied-bind.json");
 const deniedBind=new PromptOutbox(deniedBindFile);
 assert.deepEqual(await deniedBind.bindChatPluginIdentity({
  bind:"a".repeat(48),workspaceId:"workspace-01",goalDigest:"a".repeat(64),
  conversationDigest:"b".repeat(64),principalTag:"c".repeat(64)
 }),{bound:false,reason:"CHAT_PLUGIN_BIND_UNAVAILABLE",resultVerified:false,nextPromptAllowed:false});
 await assert.rejects(()=>stat(deniedBindFile),{code:"ENOENT"});
 assert.equal((await outbox.pending("ws1")).length,1);
 for(const change of [{workspaceId:["ws1"]},{sessionId:["chat1"]},{taskId:["t1"]}])
  await assert.rejects(()=>outbox.reserve({...req,...change}),/INVALID_PROMPT_RESERVATION/);
 await assert.rejects(()=>outbox.ack({workspaceId:"ws1",promptId:first.promptId,hostReceipt:{responseHandle:["handle1"]}}),/INVALID_PROMPT_ACK/);
 assert.deepEqual(await outbox.ack({workspaceId:"ws1",promptId:first.promptId,hostReceipt:{responseHandle:"handle1"}}),{acknowledged:true});
 await assert.rejects(()=>outbox.reconcile({workspaceId:"ws1",promptId:first.promptId,responseId:["response1"],verified:true}),/TRUSTED_RESPONSE_REQUIRED/);
 for(const [expectedSessionId,expectedResponseHandle] of [["different-chat","handle1"],["chat1","different-handle"]]){
  await assert.rejects(()=>outbox.reconcile({workspaceId:"ws1",promptId:first.promptId,
   responseId:"response1",verified:true,expectedSessionId,expectedResponseHandle}),/RESPONSE_STATE_MISMATCH/);
 }
 assert.equal((await outbox.pending("ws1"))[0].state,"ACKNOWLEDGED");
 await outbox.reconcile({workspaceId:"ws1",promptId:first.promptId,responseId:"response1",verified:true});
 assert.equal((await outbox.pending("ws1")).length,0);
 assert.equal((await outbox.reserve(req)).reserved,true);

 const recovered=(await reopened.pending("ws1"))[0];
 const lookup={trusted:true,sessionId:"chat1",idempotencyKey:recovered.promptId,status:"ACCEPTED"};
 const reconcileDelivery=responseHandle=>new UncertainDeliveryReconciler({outbox:reopened,
  verifySession:async()=>true,lookupDelivery:async()=>({...lookup,responseHandle})})
  .inspect({workspaceId:"ws1",sessionId:"chat1"});
 assert.equal((await reconcileDelivery("handle1")).reason,"PREVIOUS_RESPONSE_HANDLE",
  "the previous turn's receipt must not acknowledge this prompt after restart");
 assert.equal((await reopened.reserve(req)).reason,"WORKSPACE_PROMPT_PENDING");
 assert.equal((await reopened.pending("ws1"))[0].state,"RESERVED");
 await reopened.transaction(state=>{state.items.find(item=>item.promptId===recovered.promptId).state="RECONCILE_REQUIRED";});
 const replay={workspaceId:"ws1",promptId:recovered.promptId,hostReceipt:{responseHandle:"handle2"}};
 await assert.rejects(()=>reopened.ack(replay),/PROMPT_ACK_STATE_MISMATCH/);
 await assert.rejects(()=>reopened.ack({...replay,expectedSessionId:"other-chat"}),/PROMPT_ACK_STATE_MISMATCH/);
 assert.equal((await reconcileDelivery("handle2")).status,"ACKNOWLEDGED");

 // A corrupted completed receipt must not release an unknown action for
 // another send. Keep distinct response handles and IDs valid: some
 // legitimate transports use different values for these identities.
 const originalVerified=(await outbox.read()).items.find(x=>x.state==="RESPONSE_VERIFIED");
 assert.equal(originalVerified.responseHandle,"handle1");
 assert.equal(originalVerified.responseId,"response1");
 const drop=(row,...fields)=>{
  const clone={...row};
  for(const field of fields)delete clone[field];
  return clone;
 };
 const pending=drop({...originalVerified,state:"RESERVED"},"responseHandle","responseId");
 const legacyItem={...pending,workspaceId:"api-workspace-01",sessionId:"conv_legacy"};
 const legacyRun={
  workspaceId:"api-workspace-01",runId:"11111111-1111-1111-1111-111111111111",
  conversationId:"conv_legacy",goalDigest:"a".repeat(64),lastDecision:null,
  lastResponseId:null,maxOutputTokens:512,maxTotalTokens:4096,maxTurns:1,
  model:"gpt-fixture",state:"RECONCILE_REQUIRED",totalTokens:0,turnCount:0
 };
 const legacyFile=join(root,"legacy-api-outbox.json");
 const legacyBox=new PromptOutbox(legacyFile);
 await writeFile(legacyFile,JSON.stringify({
  schemaVersion:1,items:[legacyItem],apiGoalRuns:[legacyRun]
 }));
 await assert.rejects(()=>legacyBox.reserve({...req,workspaceId:legacyItem.workspaceId}),
  /INVALID_PROMPT_RESERVATION/);
 assert.equal((await legacyBox.reserve({...req,maxConcurrent:1})).reserved,true);
 const afterUpgrade=await legacyBox.read();
 assert.deepEqual(afterUpgrade.apiGoalRuns,[legacyRun]);
 assert.deepEqual(afterUpgrade.items[0],legacyItem);

 const corruptExamples=[
  [{...pending,workspaceId:["ws1"]}],
  [{...pending,sessionId:["chat1"]}],
  [{...pending,taskId:["t1"]}],
  [{...pending,promptId:[pending.promptId]}],
  [drop(originalVerified,"responseHandle")],
  [drop(originalVerified,"responseId")],
  [{...originalVerified,responseId:"not a valid ID"}],
  [drop({...originalVerified,state:"ACKNOWLEDGED"},"responseHandle","responseId")],
  [originalVerified,{...originalVerified,workspaceId:"ws2"}],
  [pending,{...pending,promptId:"12345678-1234-1234-1234-123456789abc"}]
 ];
 const damaged=join(root,"damaged-prompt-outbox.json");
 const damagedBox=new PromptOutbox(damaged);
 for(const items of corruptExamples){
  const encoded=JSON.stringify({schemaVersion:1,items});
  await writeFile(damaged,encoded);
  await assert.rejects(()=>damagedBox.read(),/CORRUPT_PROMPT_OUTBOX/);
  await assert.rejects(()=>damagedBox.reserve(req),/CORRUPT_PROMPT_OUTBOX/);
  // A refused transaction never rewrites the disk record or grants replay.
  assert.equal(await readFile(damaged,"utf8"),encoded);
 }
 // Preserve the uniqueness and capacity rules of all five persisted row kinds.
 const fixtureId="12345678-1234-1234-1234-123456789abc";
 const fixtureId2="87654321-4321-4321-4321-abcdefabcdef";
 const browserRow={actionId:fixtureId,reservationNonce:"a".repeat(32),
  workspaceId:"workspace-01",origin:"http://127.0.0.1:1425/browser-preview.html",
  documentEpoch:1,snapshotFingerprint:"a".repeat(64),targetDigest:"b".repeat(64),
  operation:"CLICK",textDigest:null,state:"RESERVED"};
 const operatorRow={attemptId:fixtureId,workspaceId:"workspace-01",
  conversationDigest:"a".repeat(64),promptDigest:"b".repeat(64),state:"ATTEMPT_UNVERIFIED"};
 const pluginRow={turnId:fixtureId,workspaceId:"workspace-01",
  goalDigest:"a".repeat(64),conversationDigest:"b".repeat(64),promptDigest:"c".repeat(64),
  bindDigest:"d".repeat(64),claimDigest:"e".repeat(64),receiptDigest:"f".repeat(64),
  state:"RESERVED_UNVERIFIED"};
 for(const [field,key,row,terminal] of [
  ["items","promptId",pending,originalVerified],
  ["browserActions","actionId",browserRow,{...browserRow,state:"VERIFIED",resultDigest:"c".repeat(64)}],
  ["operatorChatAttempts","attemptId",operatorRow,{...operatorRow,state:"REVIEWED_UNVERIFIED"}],
  ["chatPluginIntents","turnId",pluginRow,null],
  ["apiGoalRuns","runId",legacyRun,{...legacyRun,state:"STOPPED"}]
 ]){
  const fixture=rows=>({schemaVersion:1,items:[],[field]:rows});
  const another={...row,[key]:row[key]===fixtureId2?fixtureId:fixtureId2};
  const valid=fixture([row]);
  await writeFile(damaged,JSON.stringify(valid));
  assert.deepEqual(await damagedBox.read(),valid);
  for(const rows of [[row,row],[row,another],Array(field==="apiGoalRuns"?101:1001).fill(row),[null]]){
   const encoded=JSON.stringify(fixture(rows));
   await writeFile(damaged,encoded);
   await assert.rejects(()=>damagedBox.read(),/CORRUPT_PROMPT_OUTBOX/);
   assert.equal(await readFile(damaged,"utf8"),encoded);
  }
  if(terminal){
   const history=fixture([terminal,{...terminal,[key]:terminal[key]===fixtureId2?fixtureId:fixtureId2}]);
   await writeFile(damaged,JSON.stringify(history));
   assert.deepEqual(await damagedBox.read(),history);
  }
 }
 // Unknown delivery without a response handle remains a pending hold, not
 // a corruption that the store clears or silently upgrades.
 await writeFile(damaged,JSON.stringify({schemaVersion:1,items:[
  {...pending,state:"RECONCILE_REQUIRED"}
 ]}));
 const legacyDenied=await mark(damaged);
 assert.equal((await damagedBox.reserve(req)).reason,"WORKSPACE_PROMPT_PENDING");
 await assertUnchanged(damaged,legacyDenied);
 await writeFile(damaged,JSON.stringify({schemaVersion:1,items:[originalVerified]}));
 assert.equal((await damagedBox.reserve(req)).reserved,true);

 // Native online chat send-attempts remain UNVERIFIED after restart.
 // No real chat browser, message, cookie or user data is involved.
 const operatorFile=join(root,"operator-chat-outbox.json");
 const operator=new PromptOutbox(operatorFile);
 const input={workspaceId:"workspace-01",conversationDigest:"a".repeat(64),
  promptDigest:"b".repeat(64)};
 const attempt=await operator.reserveOperatorChatAttempt(input);
 assert.equal(attempt.reserved,true);
 assert.equal(attempt.deliveryVerified,false);
 assert.equal(attempt.resultVerified,false);
 assert.equal(attempt.nextPromptAllowed,false);
 assert.match(attempt.attemptId,/^[a-f0-9-]{36}$/);
 const afterCrash=new PromptOutbox(operatorFile);
 const operatorState=await mark(operatorFile);
 assert.deepEqual(await afterCrash.reserveOperatorChatAttempt(input),{
  reserved:false,reason:"OPERATOR_PROMPT_ALREADY_ATTEMPTED"
 });
 await assertUnchanged(operatorFile,operatorState);
 const raw=await readFile(operatorFile,"utf8");
 assert.equal(raw.includes("https://chatgpt.com"),false);
 assert.equal(raw.includes("Secret prompt"),false);
 assert.equal(raw.includes("deliveryVerified"),false);
 assert.equal(raw.includes("ATTEMPT_UNVERIFIED"),true);
 // A distinct, separately reviewed followup or conversation remains
 // possible. No unverified attempt is promoted into VERIFIED.
 assert.equal((await afterCrash.reserveOperatorChatAttempt({
  ...input,promptDigest:"c".repeat(64)
 })).reason,"WORKSPACE_OPERATOR_CHAT_PENDING");
 assert.equal((await afterCrash.reserveOperatorChatAttempt({
  ...input,conversationDigest:"d".repeat(64)
 })).reason,"WORKSPACE_OPERATOR_CHAT_PENDING");
 const pendingBinding=await afterCrash.pendingOperatorChatAttempt("workspace-01");
 assert.equal(pendingBinding.active,1);
 assert.equal(pendingBinding.ambiguous,false);
 assert.equal(pendingBinding.promptDigest,input.promptDigest);
 assert.equal(pendingBinding.conversationDigest,input.conversationDigest);
 assert.equal(pendingBinding.deliveryVerified,false);
 assert.equal(pendingBinding.resultVerified,false);
 await assert.rejects(()=>afterCrash.reviewOperatorChatAttempt({
  ...input,approved:true
 }),/INVALID_OPERATOR_CHAT_REVIEW/);
 await assert.rejects(()=>afterCrash.reviewOperatorChatAttempt({
  ...input,promptDigest:"c".repeat(64)
 }),/OPERATOR_CHAT_REVIEW_SCOPE_MISMATCH/);
 const review=await afterCrash.reviewOperatorChatAttempt(input);
 assert.deepEqual(review,{reviewed:true,attemptId:attempt.attemptId,
  state:"REVIEWED_UNVERIFIED",resultVerified:false,nextPromptAllowed:false});
 assert.equal((await afterCrash.pendingOperatorChatAttempt("workspace-01")).active,0);
 assert.equal((await afterCrash.reviewOperatorChatAttempt(input)).reviewed,false);
 const repeated=await new PromptOutbox(operatorFile).reserveOperatorChatAttempt(input);
 assert.equal(repeated.reserved,true); // Later explicitly reviewed turn.
 assert.notEqual(repeated.attemptId,attempt.attemptId);
 assert.equal((await afterCrash.reserveOperatorChatAttempt(input)).reason,
  "OPERATOR_PROMPT_ALREADY_ATTEMPTED");
 assert.equal((await afterCrash.reserveOperatorChatAttempt({
  ...input,promptDigest:"c".repeat(64)
 })).reason,"WORKSPACE_OPERATOR_CHAT_PENDING");
 for(const invalid of [
  {...input,approved:true},{...input,text:"Secret prompt"},
  {...input,workspaceId:"workspace-11"},
  {...input,workspaceId:"../workspace-01"},
  {...input,conversationDigest:"0".repeat(64)},
  {...input,promptDigest:"0".repeat(64)},
  {...input,promptDigest:"f".repeat(63)}
 ])await assert.rejects(()=>operator.reserveOperatorChatAttempt(invalid),
  /INVALID_OPERATOR_CHAT_ATTEMPT/);
 // Do not convert a corrupt outbox into an empty record or retry.
 const state=JSON.parse(await readFile(operatorFile,"utf8"));
 const forged=structuredClone(state);
 forged.operatorChatAttempts[0].sent=true;
 await writeFile(operatorFile,JSON.stringify(forged));
 await assert.rejects(()=>new PromptOutbox(operatorFile).read(),
  /CORRUPT_PROMPT_OUTBOX/);
 // A reviewed history row may repeat an identical prompt hash in
 // another explicitly approved turn; that is valid and not a replay.
 const reviewedHistory=structuredClone(state);
 reviewedHistory.operatorChatAttempts.push({...state.operatorChatAttempts[0],
  attemptId:"12345678-1234-1234-1234-123456789abc"});
 await writeFile(operatorFile,JSON.stringify(reviewedHistory));
 const historical=await new PromptOutbox(operatorFile).read();
 assert.equal(historical.operatorChatAttempts.length,
  state.operatorChatAttempts.length+1);
 assert.equal(historical.operatorChatAttempts[0].state,"REVIEWED_UNVERIFIED");

 // Two unresolved entries for the SAME workspace are corrupt even when
 // prompt hashes differ; never replace them with a guessed winner.
 const duplicated=structuredClone(state);
 duplicated.operatorChatAttempts.push({...state.operatorChatAttempts.at(-1),
  attemptId:"87654321-4321-4321-4321-abcdefabcdef",
  promptDigest:"f".repeat(64)});
 await writeFile(operatorFile,JSON.stringify(duplicated));
 await assert.rejects(()=>new PromptOutbox(operatorFile).read(),
  /CORRUPT_PROMPT_OUTBOX/);
 // Same-file operations remain mutually exclusive before a new chat
 // reservation; a pending Codex prompt or preview action denies it.
 // The reverse collision matters too: a pending ordinary chat
 // attempt must block other same-file workspace operations.
 const activeFile=new PromptOutbox(join(root,"operator-active.json"));
 assert.equal((await activeFile.reserveOperatorChatAttempt(input)).reserved,true);
 assert.equal((await activeFile.reserve({
  workspaceId:"workspace-01",sessionId:"chat2",taskId:"task2",
  contextRevision:1,prompt:"A new Codex task",promptLimit:3
 })).reason,"WORKSPACE_OPERATOR_CHAT_PENDING");
 const goal="12345678-1234-1234-1234-123456789abc";
 assert.equal((await activeFile.reserveAgentIntent({
  workspaceId:"workspace-01",taskId:"task1",goalId:goal,
  runId:goal+"."+"f".repeat(32),profileId:"codex",
  scopeHash:"c".repeat(64),sourceSha:"d".repeat(40),
  contextRevision:1,prompt:"A later agent",promptLimit:3
 })).reason,"WORKSPACE_OPERATOR_CHAT_PENDING");
 assert.equal((await activeFile.reservePreviewActionIntent({
  workspaceId:"workspace-01",documentEpoch:3,
  snapshotFingerprint:"c".repeat(64),targetDigest:"d".repeat(64),
  operation:"CLICK",textDigest:null
 })).reason,"WORKSPACE_OPERATOR_CHAT_PENDING");

 const collisionFile=join(root,"operator-collision.json");
 const collision=new PromptOutbox(collisionFile);
 assert.equal((await collision.reserve({
  workspaceId:"workspace-01",sessionId:"chat1",taskId:"task1",
  contextRevision:1,prompt:"Scheduled Codex turn",promptLimit:2
 })).reserved,true);
 assert.equal((await collision.reserveOperatorChatAttempt(input)).reason,
  "WORKSPACE_PROMPT_PENDING");
 const previewCollision=new PromptOutbox(join(root,"operator-preview-collision.json"));
 assert.equal((await previewCollision.reservePreviewActionIntent({
  workspaceId:"workspace-01",documentEpoch:3,
  snapshotFingerprint:"b".repeat(64),targetDigest:"c".repeat(64),
  operation:"CLICK",textDigest:null
 })).reserved,true);
 assert.equal((await previewCollision.reserveOperatorChatAttempt(input)).reason,
  "WORKSPACE_BROWSER_ACTION_PENDING");
 // Two concurrent send attempts must not both be admitted. The
 // losing caller may receive OUTBOX_LOCK_BUSY or a held-state result;
 // neither permits an automatic retry of the chat UI action.
 const simultaneous=new PromptOutbox(join(root,"operator-concurrent.json"));
 const requests=await Promise.allSettled([
  simultaneous.reserveOperatorChatAttempt(input),
  new PromptOutbox(simultaneous.path).reserveOperatorChatAttempt({
   ...input,promptDigest:"e".repeat(64)
  })
 ]);
 const accepted=requests.filter(x=>x.status==="fulfilled"&&x.value.reserved);
 assert.equal(accepted.length,1);
 for(const result of requests){
  if(result.status==="rejected")
   assert.match(String(result.reason),/OUTBOX_LOCK_BUSY/);
  else if(!result.value.reserved)
   assert.equal(result.value.reason,"WORKSPACE_OPERATOR_CHAT_PENDING");
 }
 const concurrentState=await new PromptOutbox(simultaneous.path).read();
 assert.equal(concurrentState.operatorChatAttempts.filter(x=>
  x.state==="ATTEMPT_UNVERIFIED").length,1);

 // A review persisted just before the native CAS/draft swap must not
 // become a second send. On uncertain callback the original draft can
 // be reconciled manually; the outbox stays unverified for the chat host.
 const lostReceipt=new PromptOutbox(join(root,"operator-lost-review.json"));
 assert.equal((await lostReceipt.reserveOperatorChatAttempt(input)).reserved,true);
 assert.equal((await lostReceipt.reviewOperatorChatAttempt(input)).reviewed,true);
 const afterLostAck=new PromptOutbox(lostReceipt.path);
 assert.equal((await afterLostAck.pendingOperatorChatAttempt("workspace-01")).active,0);
 assert.equal((await afterLostAck.reviewOperatorChatAttempt(input)).reviewed,false);
 assert.equal((await afterLostAck.reserveOperatorChatAttempt(input)).reserved,true);
 assert.equal((await afterLostAck.pendingOperatorChatAttempt("workspace-01")).resultVerified,false);

 // Lock recovery is never automatic. The owner file is created
 // only by an admitted PromptOutbox transaction; a live process or
 // malformed/legacy lock must remain held, without cleanup or retry.
 const lockToken="11111111-1111-1111-1111-111111111111";
 const live=new PromptOutbox(join(root,"live-owner.json"));
 await mkdir(live.lock);
 await writeFile(join(live.lock,"owner.json"),JSON.stringify({
  version:1,pid:process.pid,token:lockToken
 })+"\n");
 assert.equal((await live.inspectInterruptedLock()).status,"LOCK_HELD");
 await assert.rejects(()=>live.recoverInterruptedLock({ownerToken:lockToken}),
  /OUTBOX_LOCK_NOT_CONFIRMED_STALE/);
 await rm(live.lock,{recursive:true,force:true});

 const unknown=new PromptOutbox(join(root,"unknown-owner.json"));
 await mkdir(unknown.lock); // Legacy or crashed-before-owner lock.
 assert.equal((await unknown.inspectInterruptedLock()).status,"LOCK_UNVERIFIED");
 await assert.rejects(()=>unknown.recoverInterruptedLock({ownerToken:lockToken}),
  /OUTBOX_LOCK_NOT_CONFIRMED_STALE/);
 await rm(unknown.lock,{recursive:true,force:true});

 // The process exited before a lock owner record was installed.
 // This fixture is synthetic; it never sends browser/live chat effects.
 const child=spawnSync(process.execPath,
  ["-e","process.stdout.write(String(process.pid))"],{
   encoding:"utf8",windowsHide:true,timeout:5000
  });
 assert.equal(child.status,0);
 const oldPid=Number(child.stdout);
 assert.ok(Number.isSafeInteger(oldPid)&&oldPid>0);
 const orphan=new PromptOutbox(join(root,"orphan.json"));
 await mkdir(orphan.lock);
 await writeFile(join(orphan.lock,"owner.json"),JSON.stringify({
  version:1,pid:oldPid,token:lockToken
 })+"\n");
 assert.deepEqual(await orphan.inspectInterruptedLock(),{
  status:"LOCK_STALE_CANDIDATE",ownerToken:lockToken
 });
 await assert.rejects(()=>orphan.recoverInterruptedLock({
  ownerToken:"22222222-2222-2222-2222-222222222222"
 }),/OUTBOX_LOCK_NOT_CONFIRMED_STALE/);
 assert.equal((await orphan.recoverInterruptedLock({ownerToken:lockToken})).recovered,true);
 assert.equal((await orphan.inspectInterruptedLock()).status,"UNLOCKED");
 assert.equal((await orphan.reserveOperatorChatAttempt(input)).reserved,true);
 assert.equal((await new PromptOutbox(orphan.path).reserveOperatorChatAttempt(input)).reason,
  "OPERATOR_PROMPT_ALREADY_ATTEMPTED");
}finally{await rm(root,{recursive:true,force:true});}
console.log("Prompt outbox and durable operator-chat restart/replay fixtures authored");
