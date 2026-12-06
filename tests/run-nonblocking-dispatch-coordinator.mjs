import assert from "node:assert/strict";
import {NonblockingDispatchCoordinator} from "../src/prompt/nonblocking-dispatch-coordinator.mjs";
 import {createDurableResponseRuntime} from "../src/prompt/durable-response-runtime.mjs";
import {PromptOutbox} from "../src/prompt/prompt-outbox.mjs";
import {DurableSchedulerCursor} from "../src/prompt/durable-scheduler-cursor.mjs";
import {createSchedulerFileLease} from "../src/prompt/scheduler-file-lease.mjs";
import {mkdtemp,rm,writeFile,readFile} from "node:fs/promises";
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
  let evaluatorReady=false,observations=0,lookups=0;
  const sent=[];
  const ws=workspaces.slice(0,2),sig=signals.slice(0,2);
  const queuePath=join(root,prefix+"-queue.json"),cursorPath=join(root,prefix+"-cursor.json");
  const cursor=new DurableSchedulerCursor(cursorPath);
  const config={outbox,queuePath,leasePath,
   verifySession:async()=>true,
   observeResponse:async()=>{observations++;return {trusted:true,complete:true,sessionId:"s0",responseHandle:"h0",responseId:"r0",text:"done"};},
   evaluate:async()=>evaluatorReady?{decision:"REVIEW"}:null,
   dispatch:{
    cursorPath,readWorkspaces:async()=>ws,readSignals:async()=>sig,
    readEvents:adaptive?async()=>[{trusted:true,workspaceId:"w0",sessionId:"s0",type:"RESPONSE_COMPLETED"}]:null,
    makePlan:async target=>({...target,status:"READY_TO_SEND",taskId:"next",contextRevision:0,prompt:"continue"}),
    policy:{resolve:async()=>({authorized:true,promptLimit:4,maxConcurrent:2})},
    sendPrompt:async({sessionId})=>{sent.push(sessionId);return sessionId==="s1"
     ?{accepted:true,receipt:{responseHandle:"next-"+sessionId}}:undefined;},
    lookupDelivery:async({sessionId,idempotencyKey})=>{lookups++;return {trusted:true,sessionId,idempotencyKey,status:"ACCEPTED",responseHandle:"next-"+sessionId};}
   }
  };
  const runtime=createDurableResponseRuntime(config);
  const scope={workspaces:[workspaces[0]]};
  // The same on-disk lease must block every effectful entrypoint.
  await createSchedulerFileLease(leasePath)(async()=>{
   assert.equal((await runtime.inspect(scope)).reason,"RESPONSE_LIFECYCLE_LEASE_UNAVAILABLE");
   assert.equal((await runtime.sweep()).reason,"SCHEDULER_LEASE_UNAVAILABLE");
   assert.equal((await runtime.reconcileDelivery(workspaces[0])).reason,"DELIVERY_RECONCILIATION_LEASE_UNAVAILABLE");
  });
  assert.equal(observations,0);assert.equal(lookups,0);assert.deepEqual(sent,[]);
  assert.equal((await runtime.inspect(scope)).results[0].reason,"EVALUATION_RESULT_UNAVAILABLE");
  assert.equal((await outbox.pending("w0")).length,0);
  assert.equal((await runtime.pendingEvaluations()).length,1);
  const firstSweep=await runtime.sweep({maxDispatches:1,maxInFlight:2});
  assert.equal(firstSweep.status,"SWEEP_COMPLETE");
  assert.deepEqual(sent,["s1"],prefix);
  assert.equal(await cursor.read(),1);
  evaluatorReady=true;
  const reopened=createDurableResponseRuntime(config);
  assert.equal((await reopened.inspect(scope)).results[0].status,"EVALUATED");
  assert.equal(observations,1);
  assert.equal((await reopened.pendingEvaluations()).length,0);
  assert.equal((await reopened.sweep({maxDispatches:1,maxInFlight:2})).outcomes[0].status,"RECONCILE_REQUIRED");
  assert.deepEqual(sent,["s1","s0"],prefix);
  assert.equal(await cursor.read(),2);
  const reservation=(await outbox.pending("w0"))[0];
  assert.equal(reservation.state,"RESERVED");
  assert.deepEqual(await reopened.reconcileDelivery(workspaces[0]),{status:"ACKNOWLEDGED",promptId:reservation.promptId});
  assert.equal(lookups,1);assert.deepEqual(sent,["s1","s0"]);
  assert.equal((await outbox.pending("w0"))[0].responseHandle,"next-s0");
  const queueBytes=await readFile(queuePath,"utf8");
  await writeFile(queuePath,"invalid queue");
  const before=await outbox.read();
  assert.equal((await reopened.sweep()).reason,"EVALUATION_QUEUE_UNAVAILABLE");
  assert.deepEqual(await outbox.read(),before);
  assert.equal(await cursor.read(),2);
  assert.deepEqual(sent,["s1","s0"]);
  await writeFile(queuePath,queueBytes);
  for(const cursorPath of [queuePath,leasePath,join(leasePath,"cursor"),outbox.path,outbox.path+".lock"])
   assert.throws(()=>createDurableResponseRuntime({...config,dispatch:{...config.dispatch,cursorPath}}),/DURABLE_RUNTIME_STORAGE_COLLISION/);
  assert.throws(()=>createDurableResponseRuntime({...config,dispatch:{...config.dispatch,policy:null}}),/DURABLE_DISPATCH_DEPENDENCIES_REQUIRED/);
 }
}finally{await rm(root,{recursive:true,force:true});}
console.log("Nonblocking dispatch coordinator source scenarios authored, NOT_EXECUTED");
