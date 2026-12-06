import assert from "node:assert/strict";
import {ResponseObserver} from "../src/prompt/response-observer.mjs";
import {ResponseLifecycle} from "../src/prompt/response-lifecycle.mjs";
const state={items:[{workspaceId:"w",sessionId:"s",promptId:"p",responseHandle:"h",state:"ACKNOWLEDGED"}]};
const queued=[];
const queue={
 enqueue:async x=>{
  const prior=queued.find(y=>y.responseId===x.responseId);
  if(!prior)queued.push({...x,state:"PENDING"});
  if(revokeOnEnqueue)sessionAuthorized=false;
  return prior?{enqueued:false,state:prior.state}:{enqueued:true};
 },
 pending:async()=>queued.filter(x=>x.state==="PENDING"),
 complete:async x=>{
  const item=queued.find(y=>y.responseId===x.responseId);
  assert.equal(x.verified,true);
  if(failEvaluationCommit)return {completed:false};
  item.state="EVALUATED";return {completed:true};
 }
};
let failCommit=false,unconfirmedCommit=false,revokeOnPending=false,revokeOnEnqueue=false;
let observations=0,failEvaluationCommit=false;
const outbox={read:async()=>structuredClone(state),pending:async()=>{
  if(revokeOnPending)sessionAuthorized=false;
  return state.items.filter(x=>x.state!=="RESPONSE_VERIFIED");
 },
 reconcile:async({responseId,expectedSessionId,expectedResponseHandle,promptId})=>{
  assert.equal(queued.length,1);
  assert.equal(expectedSessionId,"s");assert.equal(expectedResponseHandle,"h");assert.equal(promptId,"p");
  if(failCommit)throw Error("OUTBOX_WRITE_FAILED");
  if(unconfirmedCommit)return {completed:false};
  Object.assign(state.items[0],{state:"RESPONSE_VERIFIED",responseId});
  return {completed:true};
 }};
let reply={trusted:true,complete:true,sessionId:"s",responseHandle:"h",responseId:"r",text:"done"};
let sessionAuthorized=true;
let revokeOnResponse=false;
const observer=new ResponseObserver({outbox,evaluationQueue:queue,verifySession:async()=>sessionAuthorized,
 observeResponse:async()=>{
  observations++;
  if(revokeOnResponse)sessionAuthorized=false;
  return reply;
 }});
let evaluated=[];
const lifecycle=new ResponseLifecycle({outbox,observer,evaluationQueue:queue,
 verifySession:async()=>sessionAuthorized,evaluate:async input=>{
 evaluated.push(input.text);return {decision:"REVIEW"};
}});
const scope={workspaces:[{workspaceId:"w",sessionId:"s"}]};
revokeOnPending=true;
const staleRead=await lifecycle.inspect(scope);
assert.equal(staleRead.results[0].reason,"SESSION_AUTHENTICATION_FAILED");
assert.equal(observations,0);
assert.equal(queued.length,0);
revokeOnPending=false;sessionAuthorized=true;
for(const input of [{workspaceId:["w"],sessionId:"s"},{workspaceId:"w",sessionId:1}]){
 assert.equal((await observer.inspect(input)).reason,"INVALID_IDENTITY");
}
const originalRow=state.items[0];
for(const row of [null,{...originalRow,workspaceId:"other"},{...originalRow,promptId:["p"]},
 {...originalRow,responseHandle:["h"]}]){
 state.items[0]=row;
 // Direct observer fixture: bypass the lifecycle's read-side filtering.
 const probe=new ResponseObserver({outbox:{pending:async()=>[row],reconcile:async()=>{throw Error("UNEXPECTED_COMMIT");}},
  verifySession:async()=>true,observeResponse:async()=>{throw Error("UNEXPECTED_OBSERVATION");}});
 assert.equal((await probe.inspect({workspaceId:"w",sessionId:"s"})).status,"BLOCKED");
}
state.items[0]=originalRow;
revokeOnResponse=true;
const revoked=await lifecycle.inspect(scope);
assert.equal(revoked.results[0].reason,"SESSION_AUTHENTICATION_FAILED");
assert.equal(state.items[0].state,"ACKNOWLEDGED");
assert.deepEqual(queued,[]);
assert.deepEqual(evaluated,[]);
revokeOnResponse=false;
sessionAuthorized=true;
for(const [patch,status,reason] of [
 [{complete:false},"WAITING","RESPONSE_NOT_COMPLETE"],
 [{responseHandle:"different"},"BLOCKED","UNTRUSTED_RESPONSE_IDENTITY"],
 [{responseId:["r"]},"BLOCKED","UNTRUSTED_RESPONSE_IDENTITY"],
 [{text:undefined},"REVIEW_REQUIRED","RESPONSE_TEXT_UNAVAILABLE"],
 [{text:"   "},"REVIEW_REQUIRED","RESPONSE_TEXT_UNAVAILABLE"],
 [{text:"x".repeat(16001)},"REVIEW_REQUIRED","RESPONSE_TEXT_LIMIT_EXCEEDED"]
]){
 const original=reply;reply={...reply,...patch};
 const hold=await lifecycle.inspect(scope);
 assert.equal(hold.results[0].status,status);
 assert.equal(hold.results[0].reason,reason);
 assert.equal(state.items[0].state,"ACKNOWLEDGED");
 assert.equal(queued.length,0);
 assert.equal(evaluated.length,0);
 reply=original;
}
reply={...reply,text:"x".repeat(15996)+"\nend"};
revokeOnEnqueue=true;
const staleEnqueue=await lifecycle.inspect(scope);
assert.equal(staleEnqueue.results[0].reason,"SESSION_AUTHENTICATION_FAILED");
assert.equal(state.items[0].state,"ACKNOWLEDGED");
assert.equal((await queue.pending()).length,1);
assert.deepEqual(evaluated,[]);
revokeOnEnqueue=false;sessionAuthorized=true;
// A different response for the acknowledged handle must not create a second
// queue identity, settle the outbox or reach the evaluator.
const recoveryReply=reply;
reply={...reply,responseId:"different"};
const mismatch=await lifecycle.inspect(scope);
assert.equal(mismatch.results[0].reason,"RECOVERY_RESPONSE_ID_MISMATCH");
assert.equal(state.items[0].state,"ACKNOWLEDGED");
assert.equal(queued.length,1);
assert.equal(queued[0].responseId,"r");
assert.deepEqual(evaluated,[]);
reply=recoveryReply;
const observationsBeforeOldSession=observations;
queued[0].sessionId="old-session";
const oldSession=await lifecycle.inspect(scope);
assert.equal(oldSession.results[0].reason,"AMBIGUOUS_EVALUATION_HISTORY");
assert.equal(observations,observationsBeforeOldSession);
assert.equal(state.items[0].state,"ACKNOWLEDGED");
assert.deepEqual(evaluated,[]);
queued[0].sessionId="s";
unconfirmedCommit=true;
const unknownCommit=await lifecycle.inspect(scope);
assert.equal(unknownCommit.results[0].reason,"RESPONSE_COMMIT_UNKNOWN");
assert.deepEqual(evaluated,[]);
unconfirmedCommit=false;
failCommit=true;
const failure=await lifecycle.inspect(scope);
assert.equal(failure.results[0].status,"RECONCILE_REQUIRED");
assert.equal((await queue.pending()).length,1);
assert.deepEqual(evaluated,[],"a queued answer cannot be evaluated before the outbox commit");
failCommit=false;
const result=await lifecycle.inspect(scope);
assert.deepEqual(evaluated,[reply.text]);
assert.equal(result.results[0].status,"EVALUATED");
assert.equal((await queue.pending()).length,0);
// A restart after the outbox commit may resume the queued evaluation.
queued[0].state="PENDING";
sessionAuthorized=false;
const deniedReplay=await lifecycle.inspect(scope);
assert.equal(deniedReplay.results[0].reason,"SESSION_AUTHENTICATION_FAILED");
assert.deepEqual(evaluated,[reply.text]);
assert.equal(queued[0].state,"PENDING");
sessionAuthorized=true;
state.items.push({...state.items[0],promptId:"other"});
assert.equal((await lifecycle.inspect(scope)).results[0].reason,"AMBIGUOUS_EVALUATION_HISTORY");
state.items.pop();
failEvaluationCommit=true;
const unknownEvaluation=await lifecycle.inspect(scope);
assert.equal(unknownEvaluation.results[0].status,"EVALUATION_COMMIT_REQUIRED");
assert.equal(queued[0].state,"PENDING");
failEvaluationCommit=false;
const replay=await lifecycle.inspect(scope);
assert.equal(replay.results[0].recovered,true);
assert.deepEqual(evaluated,[reply.text,null,null]);
assert.equal(queued[0].state,"EVALUATED");
state.items[0].state="ACKNOWLEDGED";
const reused=await lifecycle.inspect(scope);
assert.equal(reused.results[0].reason,"RESPONSE_ID_ALREADY_EVALUATED");
assert.equal(state.items[0].state,"ACKNOWLEDGED");
// A held historical evaluation is scoped to its workspace; other workspaces
// remain eligible. Use an injected observer to exercise the lifecycle boundary.
const isolatedCalls=[];
const isolated=new ResponseLifecycle({
 outbox:{read:async()=>({items:[
  {workspaceId:"w",sessionId:"s",state:"ACKNOWLEDGED"},
  {workspaceId:"other",sessionId:"s2",state:"ACKNOWLEDGED"}]})},
 observer:{inspect:async input=>{
  isolatedCalls.push(input.workspaceId);
  return {status:"WAITING",reason:"RESPONSE_NOT_COMPLETE"};
 }},
 evaluationQueue:{pending:async()=>[{workspaceId:"w",sessionId:"old",responseId:"r",state:"PENDING"}],
  complete:async()=>{throw Error("UNEXPECTED_COMPLETE");}},
 verifySession:async()=>true,evaluate:async()=>{throw Error("UNEXPECTED_EVALUATION");}
});
const isolatedResult=await isolated.inspect({workspaces:[...scope.workspaces,{workspaceId:"other",sessionId:"s2"}]});
assert.equal(isolatedResult.results[0].reason,"AMBIGUOUS_EVALUATION_HISTORY");
assert.equal(isolatedResult.results[1].status,"WAITING");
assert.deepEqual(isolatedCalls,["other"]);
console.log("Durable response bridge scenarios authored for an injected host");
