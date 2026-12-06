import assert from "node:assert/strict";
import {planNonblockingDispatch} from "../src/prompt/nonblocking-dispatch-planner.mjs";
const workspaces=Array.from({length:4},(_,i)=>({workspaceId:"w"+i,sessionId:"s"+i,status:"READY"}));
const signals=workspaces.map(w=>({trusted:true,workspaceId:w.workspaceId,sessionId:w.sessionId,code:"READY",responseTerminal:true,pendingPrompt:false}));
let x=planNonblockingDispatch({workspaces,signals,maxDispatches:2,maxInFlight:4});
assert.deepEqual(x.dispatch.map(a=>a.workspaceId),["w0","w1"]);
x=planNonblockingDispatch({workspaces,signals,cursor:x.nextCursor,maxDispatches:2,maxInFlight:4});
assert.deepEqual(x.dispatch.map(a=>a.workspaceId),["w2","w3"]);
x=planNonblockingDispatch({workspaces,signals,pending:[{workspaceId:"w0",state:"ACKNOWLEDGED"}],maxDispatches:4,maxInFlight:2});
assert.equal(x.dispatch.length,1);
assert.ok(x.dispatch.every(a=>a.workspaceId!=="w0"));
x=planNonblockingDispatch({workspaces,signals:signals.map((s,i)=>i===1?{...s,code:"GENERATING"}:s),maxDispatches:4});
assert.ok(x.dispatch.every(a=>a.workspaceId!=="w1"));
for(const cursor of [0,1,3,4,9])for(const maxDispatches of [1,2,4]){
 const plan=planNonblockingDispatch({workspaces,signals,cursor,maxDispatches,maxInFlight:4});
 assert.deepEqual(plan.dispatch.map(a=>a.workspaceId),
  Array.from({length:maxDispatches},(_,i)=>"w"+((cursor+i)%4)));
 assert.equal(plan.nextCursor,(cursor+maxDispatches)%4);
}
const full=planNonblockingDispatch({workspaces,signals,maxInFlight:1,
 pending:[{workspaceId:"w0",state:"ACKNOWLEDGED"},{workspaceId:"w0",state:"RESERVED"}]});
assert.equal(full.inFlight,1);
assert.deepEqual(full.dispatch,[]);
assert.equal(full.observe[0].workspaceId,"w0");
// Pending evaluation holds only its workspace, even across session changes.
const backlog=[{workspaceId:"w0",sessionId:"old",responseId:"r0",state:"PENDING"}];
const waiting=planNonblockingDispatch({workspaces,signals,pendingEvaluations:backlog,maxDispatches:1,maxInFlight:1});
assert.equal(waiting.inFlight,0);
assert.deepEqual(waiting.dispatch,[{workspaceId:"w1",sessionId:"s1"}]);
assert.equal(waiting.actions[0].reason,"PENDING_EVALUATION_EXISTS");
for(const pendingEvaluations of [null,Array(1),[...backlog,...backlog],[{...backlog[0],responseId:["r0"]}]]){
 const denied=planNonblockingDispatch({workspaces,signals,pendingEvaluations});
 assert.equal(denied.reason,"INVALID_EVALUATION_BACKLOG");
 assert.deepEqual(denied.dispatch,[]);
}
console.log("Nonblocking dispatch source scenarios authored, NOT_EXECUTED");
