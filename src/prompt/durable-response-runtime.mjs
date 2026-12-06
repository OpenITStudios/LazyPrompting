import {ResponseObserver} from "./response-observer.mjs";
import {ResponseLifecycle} from "./response-lifecycle.mjs";
import {DurableEvaluationQueue} from "./durable-evaluation-queue.mjs";
import {createSchedulerFileLease} from "./scheduler-file-lease.mjs";
import {DurableProgressReview} from "./durable-progress-review.mjs";
import {DurableSchedulerCursor} from "./durable-scheduler-cursor.mjs";
import {NonblockingDispatchCoordinator} from "./nonblocking-dispatch-coordinator.mjs";
import {TrustedAdaptiveSnapshot} from "./trusted-adaptive-snapshot.mjs";
import {PromptDispatchGate} from "./prompt-dispatch-gate.mjs";
import {UncertainDeliveryReconciler} from "./uncertain-delivery-reconciler.mjs";
import {resolve,sep} from "node:path";
// Fail-closed composition: same durable queue, exclusive lifecycle sweep.
export function createDurableResponseRuntime({outbox,queuePath,leasePath,progressPath=null,observeResponse,verifySession,evaluate,dispatch=null}={}){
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
 const pendingEvaluations=()=>queue.pending();
 const progressSnapshot=()=>progress?progress.snapshot():Promise.resolve([]);
 let operations={};
 if(dispatch!==null){
  const {cursorPath,readWorkspaces,readSignals,readEvents=null,makePlan,sendPrompt,lookupDelivery,policy}=dispatch;
  if(![readWorkspaces,readSignals,makePlan,sendPrompt,lookupDelivery].every(fn=>typeof fn==="function")||
     (readEvents!==null&&typeof readEvents!=="function")||
     !policy||typeof policy.resolve!=="function"||
     typeof outbox.reserve!=="function"||typeof outbox.ack!=="function"||
     typeof outbox.path!=="string"||!outbox.path.trim())
   throw Error("DURABLE_DISPATCH_DEPENDENCIES_REQUIRED");
  const cursor=new DurableSchedulerCursor(cursorPath);
  // Keep each file and lock directory distinct; a path inside a lease or
  // another state file is also invalid. This is lexical, not OS attestation.
  const paths=[resolve(outbox.path),resolve(outbox.path)+".lock",queue.path,queue.lock,
   resolve(leasePath),cursor.path,...(progress?[progress.path,progress.lock]:[])];
  const names=process.platform==="win32"?paths.map(p=>p.toLowerCase()):paths;
  for(let i=0;i<names.length;i++)for(let j=i+1;j<names.length;j++)
   if(names[i]===names[j]||names[i].startsWith(names[j]+sep)||names[j].startsWith(names[i]+sep))
    throw Error("DURABLE_RUNTIME_STORAGE_COLLISION");
  const readOutbox=async()=>(await outbox.read()).items;
  const readCursor=()=>cursor.read();
  const readSnapshot=async()=>{
   const workspaces=await readWorkspaces();
   const signals=await readSignals({workspaces:workspaces.map(w=>({workspaceId:w.workspaceId,sessionId:w.sessionId}))});
   return {workspaces,signals,pending:await readOutbox()};
  };
  const adaptiveSnapshot=readEvents===null?null:new TrustedAdaptiveSnapshot({
   readWorkspaces,readSignals,readOutbox,readEvents,readCursor,progressStore:{snapshot:progressSnapshot}
  });
  const coordinator=new NonblockingDispatchCoordinator({readSnapshot,readCursor,
   saveCursor:input=>cursor.save(input),makePlan,adaptiveSnapshot,
   withSchedulerLease:withLease,readPendingEvaluations:pendingEvaluations,
   dispatchGate:new PromptDispatchGate({store:outbox,sendPrompt,verifySession,policy})
  });
  const reconciler=new UncertainDeliveryReconciler({outbox,verifySession,lookupDelivery});
  operations={
   sweep:options=>coordinator.sweep(options),
   reconcileDelivery:async options=>{
    try{return await withLease(()=>reconciler.inspect(options));}
    catch{return {status:"BLOCKED",reason:"DELIVERY_RECONCILIATION_LEASE_UNAVAILABLE"};}
   }
  };
 }
 return Object.freeze({
  inspect:async options=>{
   try{return await withLease(()=>lifecycle.inspect(options));}
   catch{return {status:"BLOCKED",reason:"RESPONSE_LIFECYCLE_LEASE_UNAVAILABLE"};}
  },
  pendingEvaluations,progressSnapshot,...operations
 });
}
