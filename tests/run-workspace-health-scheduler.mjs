import assert from "node:assert/strict";
import {scheduleWorkspaceHealth} from "../src/prompt/workspace-health-scheduler.mjs";
const workspaces=Array.from({length:10},(_,i)=>({workspaceId:"w"+i,sessionId:"s"+i,status:"READY"}));
const signals=workspaces.map(w=>({trusted:true,workspaceId:w.workspaceId,sessionId:w.sessionId,code:"READY",responseTerminal:true,pendingPrompt:false}));
let result=scheduleWorkspaceHealth({workspaces,signals,maxActive:2});
assert.equal(result.ready,true);assert.equal(result.activeSlots,2);
assert.equal(result.actions.filter(x=>x.action==="PLAN_NEXT").length,2);
assert.equal(result.actions.filter(x=>x.action==="WAIT").length,8);
result=scheduleWorkspaceHealth({workspaces,signals:[{...signals[0],code:"CONTEXT_EXHAUSTED"},...signals.slice(1)],pending:[{workspaceId:"w0",state:"RESERVED"}]});
assert.equal(result.actions[0].action,"RECONCILE");
result=scheduleWorkspaceHealth({workspaces,signals:[{...signals[0],code:"RATE_LIMITED"},...signals.slice(1)]});
assert.equal(result.actions[0].action,"WAIT");
assert.equal(scheduleWorkspaceHealth({workspaces,signals:[...signals,signals[0]]}).ready,false);
// Circular selection preserves original display order and cursor arithmetic.
for(const cursor of [0,1,9,10,31])for(const maxActive of [1,2,10]){
 const plan=scheduleWorkspaceHealth({workspaces,signals,cursor,maxActive});
 const expected=new Set(Array.from({length:maxActive},(_,i)=>"w"+((cursor+i)%10)));
 assert.deepEqual(plan.actions.map(a=>a.workspaceId),workspaces.map(w=>w.workspaceId));
 assert.deepEqual(plan.actions.filter(a=>a.action==="PLAN_NEXT").map(a=>a.workspaceId),
  workspaces.filter(w=>expected.has(w.workspaceId)).map(w=>w.workspaceId));
 assert.equal(plan.activeSlots,maxActive);
 assert.equal(plan.nextCursor,(cursor+maxActive)%10);
}
const blocked=scheduleWorkspaceHealth({workspaces,signals,
 pending:[{workspaceId:"w0",state:"ACKNOWLEDGED"},{workspaceId:"w0",state:"RESERVED"},
 {workspaceId:"w1",state:"RESPONSE_VERIFIED"}],maxActive:10});
assert.equal(blocked.actions[0].action,"RECONCILE");
assert.equal(blocked.actions[1].action,"PLAN_NEXT");
for(const bad of [{signals:Array(1)},{pending:Array(1)},{pending:[{workspaceId:"foreign"}]}])
 assert.equal(scheduleWorkspaceHealth({workspaces,signals,...bad}).reason,"CROSS_WORKSPACE_OR_DUPLICATE_SIGNAL");
// Missing, malformed or explicitly pending host evidence must not plan a turn.
for(const pendingPrompt of [undefined,null,"false",0,true]){
 const partial=scheduleWorkspaceHealth({workspaces,signals:[{...signals[0],pendingPrompt},...signals.slice(1)],maxActive:10});
 assert.equal(partial.actions[0].action,"PAUSE");
 assert.equal(partial.actions[0].reason,"INSUFFICIENT_HOST_EVIDENCE");
 assert.equal(partial.activeSlots,9);
}
const spoof={workspaceId:["w0"],sessionId:"s0",status:"READY"};
const identity=scheduleWorkspaceHealth({workspaces:[spoof],signals:[{...spoof,trusted:true,
 code:"READY",responseTerminal:true,pendingPrompt:false}]});
assert.equal(identity.actions[0].action,"PAUSE");
assert.equal(identity.activeSlots,0);
console.log("Workspace health scheduler scenarios authored, NOT_EXECUTED");
