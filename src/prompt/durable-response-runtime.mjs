import {ResponseObserver} from "./response-observer.mjs";
import {ResponseLifecycle} from "./response-lifecycle.mjs";
import {DurableEvaluationQueue} from "./durable-evaluation-queue.mjs";
import {createSchedulerFileLease} from "./scheduler-file-lease.mjs";
import {DurableProgressReview} from "./durable-progress-review.mjs";
// Fail-closed composition: same durable queue, exclusive lifecycle sweep.
export function createDurableResponseRuntime({outbox,queuePath,leasePath,progressPath=null,observeResponse,verifySession,evaluate}={}){
 if(!outbox||typeof outbox.read!=="function"||typeof outbox.pending!=="function"||
    typeof outbox.reconcile!=="function"||typeof observeResponse!=="function"||
    typeof verifySession!=="function"||typeof evaluate!=="function")
  throw Error("DURABLE_RESPONSE_RUNTIME_DEPENDENCIES_REQUIRED");
 const queue=new DurableEvaluationQueue(queuePath);
 const withLease=createSchedulerFileLease(leasePath);
 const observer=new ResponseObserver({outbox,observeResponse,verifySession,evaluationQueue:queue});
 const progress=progressPath===null?null:new DurableProgressReview(progressPath);
 // Existing outbox order is the only chronology; response IDs are opaque.
 // Reject a historical event that would overwrite a newer progress cursor.
 const requireProgressOrder=async({workspaceId,sessionId,responseId})=>{
  if(!progress)return;
  const [snapshot,stored]=await Promise.all([outbox.read(),progress.read()]);
  const rows=snapshot.items.filter(row=>row.workspaceId===workspaceId&&row.state==="RESPONSE_VERIFIED");
  const indexOf=(id,session)=>{
   const matches=rows.map((row,index)=>({row,index})).filter(x=>x.row.responseId===id);
   if(matches.length!==1||matches[0].row.sessionId!==session)
    throw Error("PROGRESS_ORDER_UNVERIFIED");
   return matches[0].index;
  };
  const target=indexOf(responseId,sessionId);
  const previous=stored.items.find(row=>row.workspaceId===workspaceId);
  if(previous&&(previous.sessionId!==sessionId||
     indexOf(previous.responseId,previous.sessionId)>target))
   throw Error("PROGRESS_ORDER_REVIEW_REQUIRED");
 };
 const verifiedEvaluate=async (input,hostIdentity)=>{
  if(progress){
   await requireProgressOrder(input);
   // The durable reads above may outlive the lifecycle's session check.
   if((await verifySession({workspaceId:input.workspaceId,sessionId:input.sessionId,hostIdentity}))!==true)
    throw Error("EVALUATION_SESSION_UNVERIFIED");
  }
  const result=await evaluate(input);
  if(progress){
   if(result?.verified!==true||typeof result.progressMade!=="boolean")
    throw Error("VERIFIED_PROGRESS_EVIDENCE_REQUIRED");
   await requireProgressOrder(input);
   if((await verifySession({workspaceId:input.workspaceId,sessionId:input.sessionId,hostIdentity}))!==true)
    throw Error("PROGRESS_SESSION_UNVERIFIED");
   await progress.record({workspaceId:input.workspaceId,sessionId:input.sessionId,
    responseId:input.responseId,verified:true,progressMade:result.progressMade});
  }
  return result;
 };
 const lifecycle=new ResponseLifecycle({outbox,observer,evaluate:verifiedEvaluate,evaluationQueue:queue,verifySession});
 return Object.freeze({
  inspect:async options=>{
   try{return await withLease(()=>lifecycle.inspect(options));}
   catch{return {status:"BLOCKED",reason:"RESPONSE_LIFECYCLE_LEASE_UNAVAILABLE"};}
  },
  pendingEvaluations:()=>queue.pending(),
  progressSnapshot:()=>progress?progress.snapshot():Promise.resolve([])
 });
}
