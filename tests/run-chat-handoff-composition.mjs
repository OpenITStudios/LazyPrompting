import assert from "node:assert/strict";
import {HandoffCoordinator} from "../src/prompt/handoff-coordinator.mjs";
import {classifySessionHealth} from "../src/prompt/session-health.mjs";
import {ChatSessionHost} from "../src/transport/chat-session-host.mjs";
const workspace={workspaceId:"w1",sessionId:"s1",taskIds:["t1"],contextRevision:2,status:"PAUSED"};
const context={workspaceId:"w1",sessionId:"s1",taskId:"t1",contextRevision:2,goal:"Continue project",nextAction:"Inspect last work"};
let sent=null,switches=0,activations=0,wrongProof={};
let current=workspace, stopOnReserve=false, pendingOnVerify=false, pending=[];
const capabilities=Object.fromEntries(["createSession","sendPrompt","observeResponse","lookupSession","verifySession","lookupDelivery"].map(name=>[name,true]));
const host=new ChatSessionHost({
 manifest:{kind:"SUPPORTED_CHAT_SESSION_HOST",providerId:"test-host",integrationId:"test-adapter",
  documented:true,approved:true,unattendedUseApproved:true,supportsExistingConsumerChats:true,capabilities},
 attestation:{trusted:true,providerId:"test-host",integrationId:"test-adapter",
  sessionBindingVerified:true,existingChatBindingVerified:true},
 callbacks:{
  createSession:async args=>{sent=args;return {sessionId:"s2"};},
  verifySession:async args=>{
   if(pendingOnVerify)pending=[{workspaceId:"w1",state:"ACKNOWLEDGED"}];
   return {trusted:true,workspaceId:args.workspaceId,sessionId:args.sessionId,
    contextRevision:args.contextRevision,handoffId:args.handoffId,capsuleHash:args.capsuleHash,
    contextAccepted:true,...wrongProof};
  },
  async sendPrompt(){throw Error("UNEXPECTED_SECOND_SEND");},
  async observeResponse(){throw Error("UNEXPECTED_OBSERVATION");},
  async lookupSession(){throw Error("UNEXPECTED_LOOKUP");},
  async lookupDelivery(){throw Error("UNEXPECTED_LOOKUP");}
 }
});
const coordinator=new HandoffCoordinator({
 registry:{read:async()=>({version:1,workspaces:[current]}),switchSession:async()=>{switches++;return {ok:true};}},
 ledger:{reserve:async()=>{
  if(stopOnReserve)current={...workspace,status:"STOPPED"};
  return {reserved:true,handoffId:"h1"};
 },activate:async()=>{activations++;return {activated:true};}},
 outbox:{pending:async()=>pending},
 createSession:args=>host.createSession(args),
 verifyNewSession:args=>host.verifySession(args)
});
stopOnReserve=true;
assert.equal((await coordinator.begin({workspaceId:"w1",context})).reason,"WORKSPACE_CHANGED_BEFORE_HANDOFF");
assert.equal(sent,null);
assert.equal(switches,0);
stopOnReserve=false;
current=workspace;
pendingOnVerify=true;
assert.equal((await coordinator.begin({workspaceId:"w1",context})).reason,"PENDING_PROMPT_REQUIRES_RECONCILIATION");
assert.equal(switches,0);
assert.equal(activations,0);
pendingOnVerify=false;
pending=[];
for(const patch of [{handoffId:"older-handoff"},{capsuleHash:"a".repeat(64)}]){
 wrongProof=patch;
 const rejected=await coordinator.begin({workspaceId:"w1",context});
 assert.equal(rejected.status,"RECONCILE_REQUIRED","only the exact reservation and context can replace the chat");
 assert.equal(switches,0);
 assert.equal(activations,0);
}
wrongProof={};
assert.equal((await coordinator.begin({workspaceId:"w1",context})).status,"HANDOFF_COMPLETE_PAUSED");
assert.equal(switches,1);
assert.equal(activations,1);
assert.match(sent.bootstrapPrompt,/Continue the same work/);
assert.doesNotMatch(sent.bootstrapPrompt,/Checkpoint commit:/);
const accepted=sent;
await assert.rejects(()=>host.createSession({...accepted,bootstrapPrompt:"é".repeat(6001)}),/INVALID_SESSION_CREATE_SCOPE/);
assert.equal(sent,accepted,"oversized bootstrap must not reach the host");
assert.equal(classifySessionHealth({workspaceId:"w1",sessionId:"s1",hostSignal:{trusted:true,workspaceId:"w1",sessionId:"s1",code:"CONTEXT_EXHAUSTED"}}).action,"PREPARE_HANDOFF");
assert.equal(classifySessionHealth({workspaceId:"w1",sessionId:"s1",hostSignal:{trusted:true,workspaceId:"w1",sessionId:"s1",code:"RATE_LIMITED"}}).action,"WAIT");
assert.equal(classifySessionHealth({workspaceId:"w1",sessionId:"s1",hostSignal:{trusted:false,code:"READY"}}).action,"PAUSE");
console.log("Chat handoff through an injected session host passed (no live ChatGPT transport)");
