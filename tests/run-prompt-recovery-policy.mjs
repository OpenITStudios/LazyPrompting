import assert from "node:assert/strict";
import {classifyPromptRecovery} from "../src/prompt/prompt-recovery.mjs";
import {TrustedPromptPolicy} from "../src/prompt/trusted-prompt-policy.mjs";
import {PromptDispatchGate} from "../src/prompt/prompt-dispatch-gate.mjs";
const args={workspaceId:"w1",sessionId:"s1"};
assert.equal(classifyPromptRecovery({...args,items:[]}).status,"READY");
assert.equal(classifyPromptRecovery({...args,items:[{...args,promptId:"p1",state:"RESERVED"}]}).status,"RECONCILE_REQUIRED");
assert.equal(classifyPromptRecovery({...args,items:[{...args,promptId:"p1",state:"ACKNOWLEDGED",responseHandle:"h1"}]}).status,"OBSERVE_ONLY");
assert.equal(classifyPromptRecovery({...args,items:[{workspaceId:"w1",sessionId:"s2",promptId:"p1",state:"RESERVED"}]}).reason,"CROSS_SESSION_PENDING_PROMPT");
// Restart must not infer a clear outbox from missing or malformed identities.
const completed={...args,promptId:"p0",state:"RESPONSE_VERIFIED",responseHandle:"h0",responseId:"r0"};
assert.equal(classifyPromptRecovery({...args,items:[completed]}).status,"READY");
assert.equal(classifyPromptRecovery({...args,items:[{...completed,sessionId:"old-session"}]}).status,"READY");
for(const row of [{...completed,responseId:undefined},{...completed,responseHandle:["h0"]},
 {...completed,sessionId:null},{...completed,promptId:""}])
 assert.equal(classifyPromptRecovery({...args,items:[row]}).reason,"INVALID_COMPLETED_RECEIPT");
for(const items of [[null],Array(1),[{workspaceId:["w1"],state:"RESERVED"}]])
 assert.equal(classifyPromptRecovery({...args,items}).status,"BLOCKED");
for(const input of [{...args,workspaceId:["w1"]},{...args,sessionId:1}])
 assert.equal(classifyPromptRecovery({...input,items:[]}).status,"BLOCKED");
for(const row of [{...args,promptId:["p1"],state:"RESERVED"},
 {...args,promptId:"p1",state:"ACKNOWLEDGED",responseHandle:["h1"]},
 {...args,promptId:"p1",state:"SESSION_PENDING",sessionId:undefined}])
 assert.equal(classifyPromptRecovery({...args,items:[row]}).status,"BLOCKED");
assert.equal(classifyPromptRecovery({...args,items:[{workspaceId:"w2",sessionId:"s2",
 promptId:"p2",state:"RESERVED"}]}).status,"READY");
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
// Injected callbacks only. A confirmed receipt is required on both sides
// of the same reservation; mutation of the caller's plan cannot change it.
const originalPlan={...args,status:"READY_TO_SEND",taskId:"t1",contextRevision:3,prompt:"Continue"};
for(const mode of ["valid","invalid reservation","unknown reservation","invalid handle","revoked after send","unknown ack","mutated plan"]){
 let sent=0,acked=0,authorized=true;
 const plan={...originalPlan};
 const gate=new PromptDispatchGate({
  store:{
   reserve:async input=>{
    assert.equal(input.workspaceId,"w1");assert.equal(input.prompt,"Continue");
    if(mode==="invalid reservation")return {reserved:true,promptId:["p1"]};
    if(mode==="unknown reservation")return undefined;
    if(mode==="mutated plan"){plan.workspaceId="other";plan.sessionId="other";plan.prompt="changed";}
    return {reserved:true,promptId:"p1"};
   },
   ack:async input=>{
    acked++;
    assert.deepEqual(input,{workspaceId:"w1",promptId:"p1",expectedSessionId:"s1",hostReceipt:{responseHandle:"h1"}});
    return mode==="unknown ack"?undefined:{acknowledged:true};
   }
  },
  verifySession:async()=>authorized,
  sendPrompt:async input=>{
   sent++;assert.deepEqual(input,{sessionId:"s1",prompt:"Continue",idempotencyKey:"p1"});
   if(mode==="revoked after send")authorized=false;
   return {accepted:true,receipt:{responseHandle:mode==="invalid handle"?["h1"]:"h1"}};
  }
 });
 const result=await gate.send(plan,{hostIdentity:"trusted",promptLimit:4});
 assert.equal(result.status,["valid","mutated plan"].includes(mode)?"SENT":"RECONCILE_REQUIRED",mode);
 assert.equal(sent,["invalid reservation","unknown reservation"].includes(mode)?0:1,mode);
 assert.equal(acked,["valid","mutated plan","unknown ack"].includes(mode)?1:0,mode);
}
for(const invalid of [{workspaceId:["w1"]},{taskId:1},{contextRevision:-1},{prompt:" "},{prompt:"界".repeat(4001)}]){
 const denied=new PromptDispatchGate({
  store:{reserve:async()=>{throw Error("UNEXPECTED_RESERVATION");},ack:async()=>{throw Error("UNEXPECTED_ACK");}},
  verifySession:async()=>{throw Error("UNEXPECTED_VERIFICATION");},
  sendPrompt:async()=>{throw Error("UNEXPECTED_SEND");}
 });
 assert.equal((await denied.send({...originalPlan,...invalid})).reason,"INVALID_PROMPT_PLAN");
}
console.log("Prompt recovery and pre-send authorization checks passed.");
