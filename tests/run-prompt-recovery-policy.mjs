import assert from "node:assert/strict";
import {classifyPromptRecovery} from "../src/prompt/prompt-recovery.mjs";
import {TrustedPromptPolicy} from "../src/prompt/trusted-prompt-policy.mjs";
import {PromptDispatchGate} from "../src/prompt/prompt-dispatch-gate.mjs";
import {PromptOutbox} from "../src/prompt/prompt-outbox.mjs";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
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
// The actual outbox must enforce both the scheduler limit and the host
// limit under its reservation lock, including work arriving after planning.
const root=await mkdtemp(join(tmpdir(),"lazy-dispatch-capacity-"));
try{
 for(const [requested,hostCap] of [[1,2],[2,1]]){
  const store=new PromptOutbox(join(root,"cap-"+requested+".json"));
  let sends=0;
  const gate=new PromptDispatchGate({store,verifySession:async()=>true,
   policy:{resolve:async()=>({authorized:true,promptLimit:4,maxConcurrent:hostCap})},
   sendPrompt:async()=>{sends++;return {accepted:true,receipt:{responseHandle:"h1"}};}
  });
  assert.equal((await gate.send(originalPlan,{maxConcurrent:requested})).status,"SENT");
  const before=await store.read();
  assert.deepEqual(await gate.send({...originalPlan,workspaceId:"w2",sessionId:"s2",taskId:"t2"},
   {maxConcurrent:requested}),{status:"NOT_SENT",reason:"GLOBAL_CAPACITY_REACHED"});
  assert.equal(sends,1);
  assert.deepEqual(await store.read(),before);
 }
 const store=new PromptOutbox(join(root,"changed.json"));
 let resolutions=0,sends=0;
 const changing=new PromptDispatchGate({store,verifySession:async()=>true,
  policy:{resolve:async()=>({authorized:true,promptLimit:4,maxConcurrent:++resolutions===1?2:3})},
  sendPrompt:async()=>{sends++;throw Error("UNEXPECTED_SEND");}
 });
 const held=await changing.send(originalPlan,{maxConcurrent:1});
 assert.equal(held.reason,"HOST_POLICY_CHANGED_BEFORE_SEND");
 assert.equal(held.status,"RECONCILE_REQUIRED");
 assert.equal(sends,0);
 assert.equal((await store.pending("w1"))[0].promptId,held.promptId);
 for(const [requested,hostCap,budget,reason] of [
  [0,2,4,"INVALID_DISPATCH_LIMIT"],[11,2,4,"INVALID_DISPATCH_LIMIT"],
  [1,"2",4,"INVALID_HOST_BUDGET"],[1,0,4,"INVALID_HOST_BUDGET"],
  [1,2,0,"INVALID_HOST_BUDGET"]
 ]){
  const denied=new PromptDispatchGate({
   store:{reserve:async()=>{throw Error("UNEXPECTED_RESERVATION");},ack:async()=>{throw Error("UNEXPECTED_ACK");}},
   verifySession:async()=>true,
   policy:{resolve:async()=>({authorized:true,promptLimit:budget,maxConcurrent:hostCap})},
   sendPrompt:async()=>{throw Error("UNEXPECTED_SEND");}
  });
  assert.deepEqual(await denied.send(originalPlan,{maxConcurrent:requested}),{status:"NOT_SENT",reason});
 }
 // A completed provider callback does not mean the original workspace
 // is still authorized. Exercise the actual policy and persisted outbox.
 for(const mode of ["STOPPED","PAUSED","rebound","revision","policy unavailable","session revoked during policy","budget only","unchanged"]){
  const store=new PromptOutbox(join(root,"late-"+mode+".json"));
  let status="READY",sessionId="s1",contextRevision=3,promptLimit=4;
  let sent=0,authorized=true;
  const policy=new TrustedPromptPolicy({
   verifyIdentity:async()=>true,
   readWorkspace:async()=>{
    if(sent&&mode==="policy unavailable")throw Error("POLICY_UNAVAILABLE");
    if(sent&&mode==="session revoked during policy")authorized=false;
    return {workspaceId:"w1",sessionId,contextRevision,status,promptLimit};
   }
  });
  const gate=new PromptDispatchGate({store,policy,verifySession:async()=>authorized,
   sendPrompt:async()=>{
    sent++;
    if(mode==="STOPPED"||mode==="PAUSED")status=mode;
    if(mode==="rebound")sessionId="other";
    if(mode==="revision")contextRevision++;
    if(mode==="budget only")promptLimit=3;
    return {accepted:true,receipt:{responseHandle:"h1"}};
   }
  });
  const result=await gate.send(originalPlan,{hostIdentity:"trusted",maxConcurrent:1});
  const pending=(await store.pending("w1"))[0];
  assert.equal(sent,1);
  assert.equal(pending.promptId,result.promptId);
  assert.equal(pending.sessionId,"s1");
  if(mode==="budget only"||mode==="unchanged"){
   assert.equal(result.status,"SENT",mode);
   assert.equal(pending.state,"ACKNOWLEDGED");
   assert.equal(pending.responseHandle,"h1");
  }else{
   assert.equal(result.status,"RECONCILE_REQUIRED",mode);
   assert.equal(result.reason,mode==="policy unavailable"?"ACK_ADMISSION_UNAVAILABLE":
    mode==="session revoked during policy"?"SESSION_CHANGED_AFTER_SEND":"HOST_POLICY_DENIED_AFTER_SEND",mode);
   assert.equal(pending.state,"RESERVED");
   assert.equal(pending.responseHandle,undefined);
   // A hold cannot lead to another send of the reserved prompt.
   const again=await gate.send(originalPlan,{hostIdentity:"trusted",maxConcurrent:1});
   assert.equal(again.status,"NOT_SENT");
   assert.equal(sent,1);
  }
 }
}finally{await rm(root,{recursive:true,force:true});}
console.log("Prompt recovery and pre-send authorization scenarios authored.");
