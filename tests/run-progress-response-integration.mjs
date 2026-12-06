import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {DurableEvaluationQueue} from "../src/prompt/durable-evaluation-queue.mjs";
import {DurableProgressReview} from "../src/prompt/durable-progress-review.mjs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createDurableResponseRuntime} from "../src/prompt/durable-response-runtime.mjs";
const dir=await mkdtemp(join(tmpdir(),"lazy-progress-runtime-"));
try{
 const older={workspaceId:"w",sessionId:"s",promptId:"p0",responseHandle:"h0",state:"RESPONSE_VERIFIED",responseId:"r0"};
 const newer={workspaceId:"w",sessionId:"s",promptId:"p",responseHandle:"h",state:"ACKNOWLEDGED"};
 const rows=[older,newer];
 const outbox={read:async()=>({items:structuredClone(rows)}),
  pending:async()=>rows.filter(row=>row.state!=="RESPONSE_VERIFIED"),
  reconcile:async({responseId})=>{Object.assign(newer,{state:"RESPONSE_VERIFIED",responseId});return {completed:true};}};
 const queue=new DurableEvaluationQueue(join(dir,"q.json"));
 await queue.enqueue({workspaceId:"w",sessionId:"s",responseId:"r0"});
 let failOlder=true,observations=0;
 const evaluated=[];
 const runtime=createDurableResponseRuntime({outbox,queuePath:join(dir,"q.json"),leasePath:join(dir,"lease"),
  progressPath:join(dir,"progress.json"),verifySession:async()=>true,
  observeResponse:async()=>{observations++;return {trusted:true,complete:true,sessionId:"s",responseHandle:"h",responseId:"r",text:"done"};},
  evaluate:async({responseId})=>{
   evaluated.push(responseId);
   if(responseId==="r0"&&failOlder)throw Error("TEMPORARY_EVALUATION_FAILURE");
   return {verified:true,progressMade:false};
  }});
 const scope={workspaces:[{workspaceId:"w",sessionId:"s"}]};
 const held=await runtime.inspect(scope);
 assert.equal(held.results[0].status,"EVALUATION_REQUIRED");
 assert.equal(observations,0,"new observation must not overtake old evaluation");
 assert.equal(newer.state,"ACKNOWLEDGED");
 failOlder=false;
 const result=await runtime.inspect(scope);
 assert.deepEqual(result.results.map(x=>x.responseId),["r0","r"]);
 assert.ok(result.results.every(x=>x.status==="EVALUATED"));
 assert.deepEqual(evaluated,["r0","r0","r"]);
 assert.equal((await runtime.progressSnapshot())[0].noProgressCycles,2);
 // Historical cursor already ahead of pending work: do not replay the
 // old response into the counter. Use a separate queue, same existing state.
 const historicalQueue=new DurableEvaluationQueue(join(dir,"historical.json"));
 await historicalQueue.enqueue({workspaceId:"w",sessionId:"s",responseId:"r0"});
 const historical=createDurableResponseRuntime({outbox,queuePath:join(dir,"historical.json"),leasePath:join(dir,"lease"),
  progressPath:join(dir,"progress.json"),verifySession:async()=>true,
  observeResponse:async()=>{throw Error("UNEXPECTED_OBSERVATION");},
  evaluate:async()=>{throw Error("UNEXPECTED_OLD_EVALUATION");}});
 const stale=await historical.inspect(scope);
 assert.equal(stale.results[0].status,"EVALUATION_REQUIRED");
 assert.equal((await historical.pendingEvaluations()).length,1);
 assert.equal((await historical.progressSnapshot())[0].noProgressCycles,2);
 assert.equal((await new DurableProgressReview(join(dir,"progress.json")).read()).items[0].responseId,"r");
 // Exercise both fresh observation and committed backlog replay. Revoke the
 // session during the progress-order read, after the lifecycle's admission.
 for(const recovery of [false,true]){
  const key=recovery?"replay":"fresh",workspaceId="w-"+key,sessionId="s-"+key;
  const row={workspaceId,sessionId,promptId:"p",responseHandle:"h",
   state:recovery?"RESPONSE_VERIFIED":"ACKNOWLEDGED",...(recovery?{responseId:"r"}:{})};
  const queuePath=join(dir,key+"-queue.json"),progressPath=join(dir,key+"-progress.json");
  const q=new DurableEvaluationQueue(queuePath);
  if(recovery)await q.enqueue({workspaceId,sessionId,responseId:"r"});
  let reads=0,authorized=true,revoke=true,evalCalls=0,observeCalls=0;
  const hostIdentity={fixture:key};
  const rt=createDurableResponseRuntime({
   outbox:{
    read:async()=>{if(++reads===2&&revoke)authorized=false;return {items:[structuredClone(row)]};},
    pending:async()=>row.state==="ACKNOWLEDGED"?[structuredClone(row)]:[],
    reconcile:async({responseId})=>{Object.assign(row,{state:"RESPONSE_VERIFIED",responseId});return {completed:true};}
   },
   queuePath,progressPath,leasePath:join(dir,key+"-lease"),
   verifySession:async scope=>{
    assert.equal(scope.workspaceId,workspaceId);assert.equal(scope.sessionId,sessionId);
    assert.equal(scope.hostIdentity,hostIdentity);return authorized;
   },
   observeResponse:async()=>{observeCalls++;return {trusted:true,complete:true,sessionId,responseHandle:"h",responseId:"r",text:"done"};},
   evaluate:async()=>{evalCalls++;return {verified:true,progressMade:false};}
  });
  const request={workspaces:[{workspaceId,sessionId}],hostIdentity};
  const denied=await rt.inspect(request);
  assert.equal(denied.results[0].status,"EVALUATION_REQUIRED");
  assert.equal(evalCalls,0,"revoked session must not reach evaluator after progress reads");
  assert.equal((await rt.pendingEvaluations()).length,1);
  assert.deepEqual(await rt.progressSnapshot(),[]);
  assert.equal(row.state,"RESPONSE_VERIFIED");
  assert.equal(observeCalls,recovery?0:1);
  authorized=true;revoke=false;
  const resumed=await rt.inspect(request);
  assert.equal(resumed.results[0].status,"EVALUATED");
  assert.equal(resumed.results[0].recovered,true);
  assert.equal(evalCalls,1);
  assert.equal((await rt.pendingEvaluations()).length,0);
  assert.equal((await rt.progressSnapshot())[0].noProgressCycles,1);
  assert.equal(observeCalls,recovery?0:1,"recovery must not observe or send again");
 }
 // Recreate the interrupted state: progress committed, queue completion
 // absent. A conflicting replay must not settle the queue or alter progress.
 for(const recorded of [false,true]){
  const key=recorded?"reset":"increment",workspaceId="w-"+key,sessionId="s-"+key;
  const queuePath=join(dir,key+"-q.json"),progressPath=join(dir,key+"-p.json");
  const q=new DurableEvaluationQueue(queuePath),p=new DurableProgressReview(progressPath);
  const identity={workspaceId,sessionId,responseId:"r"};
  await q.enqueue(identity);
  await p.record({...identity,verified:true,progressMade:recorded});
  const before=await p.read();
  let verdict=!recorded,calls=0;
  const rt=createDurableResponseRuntime({
   outbox:{
    read:async()=>({items:[{...identity,promptId:"p",responseHandle:"h",state:"RESPONSE_VERIFIED"}]}),
    pending:async()=>[],reconcile:async()=>{throw Error("UNEXPECTED_RECONCILE");}
   },
   queuePath,progressPath,leasePath:join(dir,key+"-lease"),
   verifySession:async()=>true,
   observeResponse:async()=>{throw Error("UNEXPECTED_OBSERVATION");},
   evaluate:async input=>{
    calls++;assert.equal(input.recovery,true);
    assert.equal(input.workspaceId,workspaceId);assert.equal(input.sessionId,sessionId);
    assert.equal(input.responseId,"r");
    return {verified:true,progressMade:verdict};
   }
  });
  const request={workspaces:[{workspaceId,sessionId}]};
  const held=await rt.inspect(request);
  assert.equal(held.results[0].status,"EVALUATION_REQUIRED");
  assert.equal((await rt.pendingEvaluations()).length,1);
  assert.deepEqual(await p.read(),before);
  verdict=recorded;
  const resumed=await rt.inspect(request);
  assert.equal(resumed.results[0].status,"EVALUATED");
  assert.equal(resumed.results[0].recovered,true);
  assert.equal((await rt.pendingEvaluations()).length,0);
  assert.deepEqual(await p.read(),before);
  assert.equal(calls,2,"the injected evaluator still owns idempotent replay");
 }
}finally{await rm(dir,{recursive:true,force:true});}
console.log("Progress response integration source tests authored, NOT_EXECUTED");
