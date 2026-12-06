import assert from "node:assert/strict";
import {NonblockingDispatchCoordinator} from "../src/prompt/nonblocking-dispatch-coordinator.mjs";
import {TrustedAdaptiveSnapshot} from "../src/prompt/trusted-adaptive-snapshot.mjs";
import {createDurableResponseRuntime} from "../src/prompt/durable-response-runtime.mjs";
import {PromptOutbox} from "../src/prompt/prompt-outbox.mjs";
import {PromptDispatchGate} from "../src/prompt/prompt-dispatch-gate.mjs";
import {createSchedulerFileLease} from "../src/prompt/scheduler-file-lease.mjs";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
const workspaces=Array.from({length:3},(_,i)=>({workspaceId:"w"+i,sessionId:"s"+i,status:"READY"}));
const signals=workspaces.map(w=>({trusted:true,workspaceId:w.workspaceId,sessionId:w.sessionId,code:"READY",responseTerminal:true,pendingPrompt:false}));
let cursor=0,called=[];
const coordinator=new NonblockingDispatchCoordinator({
 withSchedulerLease:async work=>work(),
 readSnapshot:async()=>({workspaces,signals,pending:[]}),
 readCursor:async()=>cursor,
 saveCursor:async({expectedCursor,nextCursor})=>{assert.equal(expectedCursor,cursor);cursor=nextCursor;},
 makePlan:async t=>({...t,status:"READY_TO_SEND",taskId:"task",contextRevision:0,prompt:"continue"}),
 dispatchGate:{send:async p=>{called.push(p.workspaceId);return {status:"SENT"};}}
});
const result=await coordinator.sweep({maxDispatches:2,maxInFlight:3});
assert.equal(result.status,"SWEEP_COMPLETE");
assert.deepEqual(called,["w0","w1"]);
assert.equal(cursor,2);
for(const receipt of [undefined,{status:"UNKNOWN"}]){
 coordinator.dispatchGate={send:async()=>receipt};
 const before=cursor;
 const uncertain=await coordinator.sweep({maxDispatches:1,maxInFlight:3});
 assert.equal(uncertain.outcomes[0].status,"RECONCILE_REQUIRED");
 assert.equal(uncertain.outcomes[0].reason,"DISPATCH_OUTCOME_UNKNOWN");
 assert.equal(cursor,before+1);
}
coordinator.dispatchGate={send:async()=>({status:"NOT_SENT",reason:"BLOCKED"})};
const before=cursor;
assert.equal((await coordinator.sweep({maxDispatches:1,maxInFlight:3})).outcomes[0].status,"NOT_SENT");
assert.equal(cursor,before);
// Real durable owners and the same scheduler lease: an observed response
// with missing evaluation cannot admit the next prompt, but another slot can.
const root=await mkdtemp(join(tmpdir(),"lazy-dispatch-eval-"));
try{
 for(const adaptive of [false,true]){
  const prefix=adaptive?"adaptive":"ordinary";
  const leasePath=join(root,prefix+"-lease");
  const outbox=new PromptOutbox(join(root,prefix+"-outbox.json"));
  const first=await outbox.reserve({workspaceId:"w0",sessionId:"s0",taskId:"first",
   contextRevision:0,prompt:"first",promptLimit:4,maxConcurrent:2});
  await outbox.ack({workspaceId:"w0",promptId:first.promptId,expectedSessionId:"s0",hostReceipt:{responseHandle:"h0"}});
  let evaluatorReady=false,observations=0,localCursor=0;
  const sent=[];
  const runtime=createDurableResponseRuntime({outbox,queuePath:join(root,prefix+"-queue.json"),leasePath,
   verifySession:async()=>true,
   observeResponse:async()=>{observations++;return {trusted:true,complete:true,sessionId:"s0",responseHandle:"h0",responseId:"r0",text:"done"};},
   evaluate:async()=>evaluatorReady?{decision:"REVIEW"}:null
  });
  const scope={workspaces:[workspaces[0]]};
  assert.equal((await runtime.inspect(scope)).results[0].reason,"EVALUATION_RESULT_UNAVAILABLE");
  assert.equal((await outbox.pending("w0")).length,0);
  assert.equal((await runtime.pendingEvaluations()).length,1);
  const ws=workspaces.slice(0,2),sig=signals.slice(0,2);
  const readPending=async()=>(await outbox.read()).items;
  const adaptiveSnapshot=adaptive?new TrustedAdaptiveSnapshot({
   readWorkspaces:async()=>ws,readSignals:async()=>sig,readOutbox:readPending,
   readEvents:async()=>[{trusted:true,workspaceId:"w0",sessionId:"s0",type:"RESPONSE_COMPLETED"}],
   progressStore:{snapshot:async()=>[]},readCursor:async()=>localCursor
  }):null;
  const scheduler=new NonblockingDispatchCoordinator({
   withSchedulerLease:createSchedulerFileLease(leasePath),
   readPendingEvaluations:runtime.pendingEvaluations,
   readSnapshot:async()=>({workspaces:ws,signals:sig,pending:await readPending()}),
   readCursor:async()=>localCursor,
   saveCursor:async({expectedCursor,nextCursor})=>{assert.equal(expectedCursor,localCursor);localCursor=nextCursor;},
   makePlan:async target=>({...target,status:"READY_TO_SEND",taskId:"next",contextRevision:0,prompt:"continue"}),
   dispatchGate:new PromptDispatchGate({store:outbox,verifySession:async()=>true,
    policy:{resolve:async()=>({authorized:true,promptLimit:4,maxConcurrent:2})},
    sendPrompt:async({sessionId})=>{sent.push(sessionId);return {accepted:true,receipt:{responseHandle:"next-"+sessionId}};}
   }),adaptiveSnapshot
  });
  const firstSweep=await scheduler.sweep({maxDispatches:1,maxInFlight:2});
  assert.equal(firstSweep.status,"SWEEP_COMPLETE");
  assert.deepEqual(sent,["s1"],prefix);
  assert.equal(localCursor,1);
  evaluatorReady=true;
  assert.equal((await runtime.inspect(scope)).results[0].status,"EVALUATED");
  assert.equal(observations,1);
  assert.equal((await runtime.pendingEvaluations()).length,0);
  assert.equal((await scheduler.sweep({maxDispatches:1,maxInFlight:2})).outcomes[0].status,"SENT");
  assert.deepEqual(sent,["s1","s0"],prefix);
  assert.equal(localCursor,2);
  for(const [reader,reason] of [
   [async()=>{throw Error("QUEUE_UNAVAILABLE");},"EVALUATION_QUEUE_UNAVAILABLE"],
   [async()=>undefined,"INVALID_EVALUATION_BACKLOG"],
   [async()=>[null],"INVALID_EVALUATION_BACKLOG"]
  ]){
   scheduler.readPendingEvaluations=reader;
   const before=await outbox.read();
   assert.equal((await scheduler.sweep()).reason,reason);
   assert.deepEqual(await outbox.read(),before);
   assert.equal(localCursor,2);
   assert.deepEqual(sent,["s1","s0"]);
  }
 }
}finally{await rm(root,{recursive:true,force:true});}
console.log("Nonblocking dispatch coordinator source scenarios authored, NOT_EXECUTED");
