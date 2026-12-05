import assert from "node:assert/strict";
import {planAdaptiveEventSweep} from "../src/prompt/adaptive-event-supervisor.mjs";
const workspaces=Array.from({length:4},(_,i)=>({workspaceId:"w"+i,sessionId:"s"+i,status:"READY"}));
const signals=workspaces.map(w=>({trusted:true,workspaceId:w.workspaceId,sessionId:w.sessionId,code:"READY",responseTerminal:true,pendingPrompt:false}));
const events=[{trusted:true,workspaceId:"w2",sessionId:"s2",type:"RESPONSE_COMPLETED"}];
const result=planAdaptiveEventSweep({workspaces,signals,events,maxDispatches:2});
assert.equal(result.ready,true);
assert.equal(result.dispatch[0].workspaceId,"w2");
const stalled=planAdaptiveEventSweep({workspaces,signals,progress:[{workspaceId:"w0",verified:true,noProgressCycles:3}]});
assert.equal(stalled.review.length,1);
assert.equal(stalled.dispatch.some(x=>x.workspaceId==="w0"),false);
assert.equal(planAdaptiveEventSweep({workspaces,signals,events:[{...events[0],trusted:false}]}).ready,false);
const defaultPlan=planAdaptiveEventSweep({workspaces,signals});
assert.equal(defaultPlan.ready,true);
assert.equal(defaultPlan.dispatch.length,2);
const onePending=planAdaptiveEventSweep({workspaces,signals,pending:[{workspaceId:"w0",state:"ACKNOWLEDGED"}]});
assert.equal(onePending.dispatch.length,1);
assert.equal(planAdaptiveEventSweep({workspaces,signals,maxDispatches:0}).ready,false);
assert.equal(planAdaptiveEventSweep({workspaces,signals,maxInFlight:11}).ready,false);
const ordered=planAdaptiveEventSweep({workspaces,signals,cursor:3,maxDispatches:4,maxInFlight:4,
 events:[events[0],{...events[0],workspaceId:"w0",sessionId:"s0"},events[0]],
 progress:[{workspaceId:"w2",verified:true,noProgressCycles:3}]});
assert.deepEqual(ordered.dispatch.map(x=>x.workspaceId),["w0","w3","w1"]);
assert.deepEqual(ordered.review.map(x=>x.workspaceId),["w2"]);
assert.equal(ordered.eventsConsidered,3);
assert.equal(ordered.nextCursor,3,"cursor remains receipt-driven");
for(const bad of [{workspaces:null},{workspaces:Array(1)},{events:Array(1)},
 {events:[{...events[0],sessionId:"s0"}]},{progress:[{workspaceId:"w0",verified:false,noProgressCycles:3}]}]){
 const result=planAdaptiveEventSweep({workspaces,signals,...bad});
 assert.equal(result.ready,false);
 assert.deepEqual(result.dispatch,[]);
}
console.log("Adaptive event supervisor source tests authored, NOT_EXECUTED");
