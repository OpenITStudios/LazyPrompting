import {planNonblockingDispatch} from "./nonblocking-dispatch-planner.mjs";
// One sweep, sequential acceptance receipts; response completion is NOT awaited.
// Single scheduler owner required; host must persist cursor and serialize sweeps.
export class NonblockingDispatchCoordinator {
 constructor({readSnapshot,readCursor,saveCursor,makePlan,dispatchGate,withSchedulerLease,adaptiveSnapshot=null,readPendingEvaluations=null}={}){
  if(typeof readSnapshot!=="function"||typeof readCursor!=="function"||
     typeof saveCursor!=="function"||typeof makePlan!=="function"||
     !dispatchGate||typeof dispatchGate.send!=="function"||
     typeof withSchedulerLease!=="function"||
     (adaptiveSnapshot!==null&&typeof adaptiveSnapshot.inspect!=="function")||
     (readPendingEvaluations!==null&&typeof readPendingEvaluations!=="function"))
   throw new Error("DISPATCH_COORDINATOR_DEPENDENCIES_REQUIRED");
  Object.assign(this,{readSnapshot,readCursor,saveCursor,makePlan,dispatchGate,withSchedulerLease,adaptiveSnapshot,readPendingEvaluations});
 }
 async sweep(options={}){
  try{return await this.withSchedulerLease(()=>this.runSweep(options));}
  catch{return {status:"BLOCKED",reason:"SCHEDULER_LEASE_UNAVAILABLE"};}
 }
 async runSweep({maxDispatches=10,maxInFlight=10,hostIdentity}={}){
  let snapshot,cursor;
  try{cursor=await this.readCursor();snapshot=await this.readSnapshot();}
  catch{return {status:"BLOCKED",reason:"SCHEDULER_STATE_UNAVAILABLE"};}
  // The durable response composition must use this same exclusive lease
  // and queue reader. A backlog read failure is not an empty backlog.
  let pendingEvaluations=[];
  if(this.readPendingEvaluations!==null){
   try{pendingEvaluations=await this.readPendingEvaluations();}
   catch{return {status:"BLOCKED",reason:"EVALUATION_QUEUE_UNAVAILABLE"};}
   if(!Array.isArray(pendingEvaluations))
    return {status:"BLOCKED",reason:"INVALID_EVALUATION_BACKLOG"};
  }
  const decision=this.adaptiveSnapshot
   ?await this.adaptiveSnapshot.inspect({maxDispatches,maxInFlight,pendingEvaluations})
   :planNonblockingDispatch({...snapshot,cursor,maxDispatches,maxInFlight,pendingEvaluations});
  if(this.adaptiveSnapshot&&decision.ready===true){
   // Revalidate membership independently of priority order. The guard's
   // full ten-slot plan enumerates all eligible candidates, not just the
   // ordinary round-robin prefix. Apply the requested capacity separately.
   if(!Number.isSafeInteger(maxDispatches)||maxDispatches<1||maxDispatches>10||
      !Number.isSafeInteger(maxInFlight)||maxInFlight<1||maxInFlight>10)
    return {status:"BLOCKED",reason:"INVALID_DISPATCH_LIMITS"};
   const guard=planNonblockingDispatch({...snapshot,cursor,maxDispatches:10,maxInFlight:10,pendingEvaluations});
   if(!guard.ready)return {status:"BLOCKED",reason:guard.reason};
   const eligible=new Map(guard.dispatch.map(x=>[x.workspaceId,x.sessionId]));
   const limit=Math.min(maxDispatches,Math.max(0,maxInFlight-guard.inFlight),eligible.size);
   if(!Array.isArray(decision.dispatch)||decision.dispatch.length>limit)
    return {status:"BLOCKED",reason:"ADAPTIVE_SNAPSHOT_STALE"};
   for(const x of decision.dispatch){
    if(!x||!eligible.has(x.workspaceId)||eligible.get(x.workspaceId)!==x.sessionId)
     return {status:"BLOCKED",reason:"ADAPTIVE_SNAPSHOT_STALE"};
    eligible.delete(x.workspaceId); // A candidate can occur only once per sweep.
   }
  }
  if(!decision.ready)return {status:"BLOCKED",reason:decision.reason};
  const outcomes=[];
  for(const target of decision.dispatch){
   let plan;
   try{plan=await this.makePlan(target);}
   catch{outcomes.push({...target,status:"NOT_SENT",reason:"PROMPT_PLAN_UNAVAILABLE"});continue;}
   if(plan?.workspaceId!==target.workspaceId||plan?.sessionId!==target.sessionId){
    outcomes.push({...target,status:"NOT_SENT",reason:"PROMPT_IDENTITY_MISMATCH"});continue;
   }
   let result;
   try{result=await this.dispatchGate.send(plan,{hostIdentity,maxConcurrent:maxInFlight});}
   catch{result={status:"RECONCILE_REQUIRED",reason:"DISPATCH_OUTCOME_UNKNOWN"};}
   // An absent or unknown receipt cannot be treated as a clean denial.
   if(!["SENT","NOT_SENT","RECONCILE_REQUIRED"].includes(result?.status))
    result={status:"RECONCILE_REQUIRED",reason:"DISPATCH_OUTCOME_UNKNOWN"};
   outcomes.push({...target,status:result.status,reason:result.reason});
   // Advance after SENT or uncertain delivery to avoid immediate re-targeting;
   // durable outbox must still prevent duplicate sends on restart.
   if(result?.status==="SENT"||result?.status==="RECONCILE_REQUIRED"){
    try{await this.saveCursor({expectedCursor:cursor,nextCursor:cursor+1});cursor++;}
    catch{return {status:"RECONCILE_REQUIRED",reason:"CURSOR_PERSISTENCE_UNKNOWN",outcomes};}
   }
  }
  return {status:"SWEEP_COMPLETE",outcomes,cursor,observations:decision.observe};
 }
}
