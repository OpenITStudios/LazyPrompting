import assert from "node:assert/strict";
import {ResponseObserver} from "../src/prompt/response-observer.mjs";
import {ResponseLifecycle} from "../src/prompt/response-lifecycle.mjs";
const state={items:[{workspaceId:"w",sessionId:"s",promptId:"p",responseHandle:"h",state:"ACKNOWLEDGED"}]};
const queued=[];
const queue={
 enqueue:async x=>{if(!queued.some(y=>y.responseId===x.responseId))queued.push({...x,state:"PENDING"});},
 pending:async()=>queued.filter(x=>x.state==="PENDING"),
 complete:async x=>{const item=queued.find(y=>y.responseId===x.responseId);assert.equal(x.verified,true);item.state="EVALUATED";}
};
let failCommit=false;
const outbox={read:async()=>structuredClone(state),pending:async()=>state.items.filter(x=>x.state!=="RESPONSE_VERIFIED"),
 reconcile:async({responseId})=>{
  assert.equal(queued.length,1);
  if(failCommit)throw Error("OUTBOX_WRITE_FAILED");
  Object.assign(state.items[0],{state:"RESPONSE_VERIFIED",responseId});
 }};
let reply={trusted:true,complete:true,sessionId:"s",responseHandle:"h",responseId:"r",text:"done"};
let sessionAuthorized=true;
let revokeOnResponse=false;
const observer=new ResponseObserver({outbox,evaluationQueue:queue,verifySession:async()=>sessionAuthorized,
 observeResponse:async()=>{
  if(revokeOnResponse)sessionAuthorized=false;
  return reply;
 }});
let evaluated=[];
const lifecycle=new ResponseLifecycle({outbox,observer,evaluationQueue:queue,evaluate:async input=>{
 evaluated.push(input.text);return {decision:"REVIEW"};
}});
const scope={workspaces:[{workspaceId:"w",sessionId:"s"}]};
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
const replay=await lifecycle.inspect(scope);
assert.equal(replay.results[0].recovered,true);
assert.deepEqual(evaluated,[reply.text,null]);
console.log("Durable response bridge scenarios passed with an injected host");
