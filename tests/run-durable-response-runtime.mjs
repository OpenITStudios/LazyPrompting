import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createDurableResponseRuntime} from "../src/prompt/durable-response-runtime.mjs";
const dir=await mkdtemp(join(tmpdir(),"lazy-response-runtime-"));
try{
 let state="ACKNOWLEDGED",count=0;
 const outbox={read:async()=>({items:[{workspaceId:"w",sessionId:"s",promptId:"p",responseHandle:"h",state}]}),
 pending:async()=>state==="RESPONSE_VERIFIED"?[]:[{workspaceId:"w",sessionId:"s",promptId:"p",responseHandle:"h",state}],
 reconcile:async()=>{state="RESPONSE_VERIFIED";return {completed:true};}};
 const runtime=createDurableResponseRuntime({outbox,queuePath:join(dir,"queue.json"),leasePath:join(dir,"lease"),
  verifySession:async()=>true,observeResponse:async()=>({trusted:true,complete:true,sessionId:"s",responseHandle:"h",responseId:"r",text:"done"}),
  evaluate:async()=>{count++;return {decision:"REVIEW"};}});
 const result=await runtime.inspect({workspaces:[{workspaceId:"w",sessionId:"s"}]});
 assert.equal(result.status,"INSPECTION_COMPLETE");
 assert.equal(result.results[0].status,"EVALUATED");
 assert.equal(count,1);
 assert.equal((await runtime.pendingEvaluations()).length,0);
 // Missing results on fresh evaluation and backlog recovery must leave
 // the durable queue open. Reconstruct the runtime for each inspection.
 const row={workspaceId:"w2",sessionId:"s2",promptId:"p2",responseHandle:"h2",state:"ACKNOWLEDGED"};
 const options={workspaces:[{workspaceId:"w2",sessionId:"s2"}]};
 let observations=0,attempts=0;
 const expected={decision:"REVIEW",note:"Recovered evaluator result"};
 const inputs=[];
 const dependencies={
  outbox:{read:async()=>({items:[structuredClone(row)]}),
   pending:async()=>row.state==="ACKNOWLEDGED"?[structuredClone(row)]:[],
   reconcile:async({responseId})=>{Object.assign(row,{state:"RESPONSE_VERIFIED",responseId});return {completed:true};}},
  queuePath:join(dir,"missing-result.json"),leasePath:join(dir,"missing-result-lease"),
  verifySession:async()=>true,
  observeResponse:async()=>{observations++;return {trusted:true,complete:true,sessionId:"s2",responseHandle:"h2",responseId:"r2",text:"done"};},
  evaluate:async input=>{inputs.push(input);return [undefined,null,expected][attempts++];}
 };
 for(let i=0;i<3;i++){
  const rt=createDurableResponseRuntime(dependencies);
  const outcome=(await rt.inspect(options)).results[0];
  if(i<2){
   assert.equal(outcome.status,"EVALUATION_REQUIRED");
   assert.equal(outcome.reason,"EVALUATION_RESULT_UNAVAILABLE");
   assert.deepEqual(await rt.pendingEvaluations(),[{workspaceId:"w2",sessionId:"s2",responseId:"r2",state:"PENDING"}]);
  }else{
   assert.equal(outcome.status,"EVALUATED");
   assert.equal(outcome.recovered,true);
   assert.deepEqual(outcome.evaluation,expected);
   assert.deepEqual(await rt.pendingEvaluations(),[]);
  }
  assert.equal(observations,1);
  assert.equal(row.state,"RESPONSE_VERIFIED");
 }
 assert.deepEqual(inputs,[
  {workspaceId:"w2",sessionId:"s2",responseId:"r2",text:"done"},
  {workspaceId:"w2",sessionId:"s2",responseId:"r2",text:null,recovery:true},
  {workspaceId:"w2",sessionId:"s2",responseId:"r2",text:null,recovery:true}
 ]);
}finally{await rm(dir,{recursive:true,force:true});}
console.log("Durable response runtime scenarios authored, NOT_EXECUTED");
