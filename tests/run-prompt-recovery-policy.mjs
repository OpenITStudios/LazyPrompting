import assert from "node:assert/strict";
import {classifyPromptRecovery} from "../src/prompt/prompt-recovery.mjs";
import {TrustedPromptPolicy} from "../src/prompt/trusted-prompt-policy.mjs";
import {PromptDispatchGate} from "../src/prompt/prompt-dispatch-gate.mjs";
const args={workspaceId:"w1",sessionId:"s1"};
assert.equal(classifyPromptRecovery({...args,items:[]}).status,"READY");
assert.equal(classifyPromptRecovery({...args,items:[{...args,promptId:"p1",state:"RESERVED"}]}).status,"RECONCILE_REQUIRED");
assert.equal(classifyPromptRecovery({...args,items:[{...args,promptId:"p1",state:"ACKNOWLEDGED",responseHandle:"h1"}]}).status,"OBSERVE_ONLY");
assert.equal(classifyPromptRecovery({...args,items:[{workspaceId:"w1",sessionId:"s2",promptId:"p1",state:"RESERVED"}]}).reason,"CROSS_SESSION_PENDING_PROMPT");
const policy=new TrustedPromptPolicy({verifyIdentity:async x=>x.hostIdentity==="trusted",readWorkspace:async()=>({workspaceId:"w1",sessionId:"s1",contextRevision:3,status:"READY",promptLimit:4})});
assert.equal((await policy.resolve({...args,contextRevision:3,hostIdentity:"trusted"})).authorized,true);
assert.equal((await policy.resolve({...args,contextRevision:3,hostIdentity:"fake"})).authorized,false);
for(const reason of ["host policy", "session identity"]){
 let reserved=false,sends=0,acks=0;
 const gate=new PromptDispatchGate({
  store:{reserve:async()=>{reserved=true;return {reserved:true,promptId:"p1"};},ack:async()=>{acks++;}},
  policy:reason==="host policy"?{resolve:async()=>({authorized:!reserved,promptLimit:4,maxConcurrent:2})}:null,
  verifySession:async()=>reason==="host policy"||!reserved,
  sendPrompt:async()=>{sends++;return {accepted:true,receipt:{responseHandle:"h1"}};}
 });
 const result=await gate.send({...args,status:"READY_TO_SEND",taskId:"t1",contextRevision:3,prompt:"Continue"},
  {hostIdentity:"trusted",promptLimit:4});
 assert.equal(result.status,"RECONCILE_REQUIRED");
 assert.equal(result.promptId,"p1");
 assert.equal(sends,0);
 assert.equal(acks,0);
}
console.log("Prompt recovery and pre-send authorization checks passed.");
