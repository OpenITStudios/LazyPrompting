import {planNonblockingDispatch} from "./nonblocking-dispatch-planner.mjs";
const ID=/^[A-Za-z0-9:_-]{1,128}$/;
// Host-authenticated events are hints for priority, never substitutes for current session/outbox checks.
export function planAdaptiveEventSweep({workspaces=[],signals=[],pending=[],pendingEvaluations=[],events=[],progress=[],cursor=0,maxDispatches=2,maxInFlight=2}={}){
 const fail=reason=>({ready:false,reason,dispatch:[]});
 if(!Number.isSafeInteger(maxDispatches)||maxDispatches<1||maxDispatches>10||
    !Number.isSafeInteger(maxInFlight)||maxInFlight<1||maxInFlight>10||
    !Array.isArray(events)||events.length>100||!Array.isArray(progress)||progress.length>10)
  return fail("INVALID_EVENT_INPUT");
 if(!Array.isArray(workspaces)||workspaces.length>10)return fail("INVALID_SCHEDULER_INPUT");
 const identities=new Map();
 for(const w of workspaces){
  if(!w||typeof w!=="object"||Array.isArray(w))return fail("WORKSPACE_IDENTITY_CONFLICT");
  if(identities.has(w.workspaceId))return fail("UNVERIFIED_EVENT_IDENTITY");
  identities.set(w.workspaceId,w.sessionId);
 }
 const priority=new Set();
 for(const e of events){
  if(!ID.test(e?.workspaceId??"")||e.sessionId!==identities.get(e.workspaceId)||
     e.trusted!==true||
     !["RESPONSE_COMPLETED","SESSION_READY","CONTEXT_EXHAUSTED","APPROVAL_REQUIRED"].includes(e.type))
   return fail("UNVERIFIED_EVENT_IDENTITY");
  if(e.type==="RESPONSE_COMPLETED"||e.type==="SESSION_READY")priority.add(e.workspaceId);
 }
 const base=planNonblockingDispatch({workspaces,signals,pending,pendingEvaluations,cursor,maxDispatches:10,maxInFlight:10});
 if(!base.ready)return base;
 const progressById=new Map();
 for(const p of progress){
  if(!identities.has(p?.workspaceId)||progressById.has(p.workspaceId)||
     !Number.isSafeInteger(p.noProgressCycles)||p.noProgressCycles<0||
     p.verified!==true)return fail("UNVERIFIED_PROGRESS");
  progressById.set(p.workspaceId,p);
 }
 const preferred=[],normal=[],review=[];
 for(const x of base.dispatch){
  if((progressById.get(x.workspaceId)?.noProgressCycles??0)>=3)
   review.push({...x,reason:"PROGRESS_STALLED_REVIEW_REQUIRED"});
  else if(priority.has(x.workspaceId))preferred.push(x);
  else normal.push(x);
 }
 const limit=Math.min(maxDispatches,Math.max(0,maxInFlight-base.inFlight));
 const dispatch=preferred.slice(0,limit);
 for(const x of normal){
  if(dispatch.length>=limit)break;
  dispatch.push(x);
 }
 return {ready:true,dispatch,review,
  observe:base.observe,inFlight:base.inFlight,eventsConsidered:events.length,
  // Actual cursor advancement remains receipt-driven in dispatch coordinator.
  nextCursor:cursor};
}
