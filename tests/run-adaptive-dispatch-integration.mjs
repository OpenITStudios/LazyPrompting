import assert from "node:assert/strict";
import {NonblockingDispatchCoordinator} from "../src/prompt/nonblocking-dispatch-coordinator.mjs";
import {TrustedAdaptiveSnapshot} from "../src/prompt/trusted-adaptive-snapshot.mjs";
const workspaces=Array.from({length:3},(_,i)=>({workspaceId:"w"+i,sessionId:"s"+i,status:"READY"}));
const signals=workspaces.map(w=>({trusted:true,workspaceId:w.workspaceId,sessionId:w.sessionId,code:"READY",responseTerminal:true,pendingPrompt:false}));
let cursor=0;const sent=[];
const coordinator=new NonblockingDispatchCoordinator({
 withSchedulerLease:async fn=>fn(),readCursor:async()=>cursor,
 saveCursor:async({expectedCursor,nextCursor})=>{assert.equal(cursor,expectedCursor);cursor=nextCursor;},
 readSnapshot:async()=>({workspaces,signals,pending:[]}),
 adaptiveSnapshot:{inspect:async()=>({ready:true,dispatch:[{workspaceId:"w2",sessionId:"s2"}],review:[]})},
 makePlan:async t=>({...t,status:"READY_TO_SEND",taskId:"t",contextRevision:0,prompt:"continue"}),
 dispatchGate:{send:async p=>{sent.push(p.workspaceId);return {status:"SENT"};}}
});
const result=await coordinator.sweep({maxDispatches:2,maxInFlight:3});
assert.equal(result.status,"SWEEP_COMPLETE");
assert.deepEqual(sent,["w2"]);
assert.equal(cursor,1);
// Guard preserves tuple identity, per-sweep limits and unique candidates.
for(const dispatch of [
 [{workspaceId:"w2",sessionId:"s2"},{workspaceId:"w2",sessionId:"s2"}],
 [{workspaceId:"w0",sessionId:"s0"},{workspaceId:"w1",sessionId:"s1"},{workspaceId:"w2",sessionId:"s2"}],
 [{workspaceId:"w2",sessionId:"foreign"}],
 Array(1)
]){
 coordinator.adaptiveSnapshot={inspect:async()=>({ready:true,dispatch})};
 const held=await coordinator.sweep({maxDispatches:2,maxInFlight:3});
 assert.equal(held.reason,"ADAPTIVE_SNAPSHOT_STALE");
 assert.deepEqual(sent,["w2"]);
 assert.equal(cursor,1);
}
const colonWorkspaces=[{workspaceId:"a:b",sessionId:"c",status:"READY"}];
coordinator.readSnapshot=async()=>({workspaces:colonWorkspaces,
 signals:[{...colonWorkspaces[0],trusted:true,code:"READY",responseTerminal:true,pendingPrompt:false}],pending:[]});
coordinator.adaptiveSnapshot={inspect:async()=>({ready:true,dispatch:[{workspaceId:"a",sessionId:"b:c"}]})};
assert.equal((await coordinator.sweep()).reason,"ADAPTIVE_SNAPSHOT_STALE");
assert.deepEqual(sent,["w2"]);
// Real adaptive planner composition: event-priority membership must not
// be restricted to the ordinary cursor prefix when capacity is small.
let priorityCursor=0;
let pending=[];
let currentWorkspaces=workspaces;
const prioritized=[];
const readPrioritySnapshot=async()=>({workspaces:currentWorkspaces,signals,pending});
const realAdaptive=new TrustedAdaptiveSnapshot({
 readWorkspaces:async()=>currentWorkspaces,readSignals:async()=>signals,
 readOutbox:async()=>pending,readCursor:async()=>priorityCursor,
 readEvents:async()=>[{workspaceId:"w2",sessionId:"s2",trusted:true,type:"RESPONSE_COMPLETED"}],
 progressStore:{snapshot:async()=>[]}
});
const composed=new NonblockingDispatchCoordinator({
 withSchedulerLease:async fn=>fn(),readCursor:async()=>priorityCursor,
 saveCursor:async({expectedCursor,nextCursor})=>{assert.equal(expectedCursor,priorityCursor);priorityCursor=nextCursor;},
 readSnapshot:readPrioritySnapshot,adaptiveSnapshot:realAdaptive,
 makePlan:async target=>({...target,status:"READY_TO_SEND",taskId:"t",contextRevision:0,prompt:"continue"}),
 dispatchGate:{send:async(plan,options)=>{prioritized.push([plan.workspaceId,options.maxConcurrent]);return {status:"SENT"};}}
});
assert.equal((await composed.sweep({maxDispatches:1,maxInFlight:1})).status,"SWEEP_COMPLETE");
assert.deepEqual(prioritized,[["w2",1]]);
assert.equal(priorityCursor,1);
// Existing in-flight work must still reduce the number of admitted candidates.
pending=[{workspaceId:"w0",state:"ACKNOWLEDGED"}];
assert.equal((await composed.sweep({maxDispatches:2,maxInFlight:1})).outcomes.length,0);
assert.equal(priorityCursor,1);
composed.adaptiveSnapshot={inspect:async()=>({ready:true,dispatch:[
 {workspaceId:"w1",sessionId:"s1"},{workspaceId:"w2",sessionId:"s2"}
]})};
assert.equal((await composed.sweep({maxDispatches:2,maxInFlight:2})).reason,"ADAPTIVE_SNAPSHOT_STALE");
assert.deepEqual(prioritized,[["w2",1]]);
assert.equal(priorityCursor,1);
// Independent snapshot may deny a stale adaptive candidate after STOP.
currentWorkspaces=workspaces.map(w=>w.workspaceId==="w2"?{...w,status:"STOPPED"}:w);
composed.adaptiveSnapshot={inspect:async()=>({ready:true,dispatch:[{workspaceId:"w2",sessionId:"s2"}]})};
assert.equal((await composed.sweep({maxDispatches:1,maxInFlight:2})).reason,"ADAPTIVE_SNAPSHOT_STALE");
assert.equal((await composed.sweep({maxInFlight:11})).reason,"INVALID_DISPATCH_LIMITS");
assert.equal(priorityCursor,1);
assert.deepEqual(prioritized,[["w2",1]]);
console.log("Adaptive dispatch integration source scenarios authored, NOT_EXECUTED");
