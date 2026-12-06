import {scheduleWorkspaceHealth} from "./workspace-health-scheduler.mjs";
const ID=/^[A-Za-z0-9:_-]{1,128}$/;
const validId=v=>typeof v==="string"&&ID.test(v);
// Plans one bounded dispatch sweep. A sent prompt stays pending until terminal response.
// maxDispatches is per sweep; maxInFlight is across chats, not per-chat.
export function planNonblockingDispatch({workspaces=[],signals=[],pending=[],pendingEvaluations=[],cursor=0,maxDispatches=10,maxInFlight=10}={}){
 const fail=reason=>({ready:false,reason,dispatch:[]});
 if(!Number.isSafeInteger(maxDispatches)||maxDispatches<1||maxDispatches>10||
    !Number.isSafeInteger(maxInFlight)||maxInFlight<1||maxInFlight>10||
    !Array.isArray(pending))return fail("INVALID_DISPATCH_LIMITS");
 // Pending evaluation is distinct from in-flight delivery. It holds only
 // its workspace, including a pending identity from an older session.
 if(!Array.isArray(pendingEvaluations)||pendingEvaluations.length>1000)
  return fail("INVALID_EVALUATION_BACKLOG");
 const evaluationHeld=new Map();
 for(const row of pendingEvaluations){
  if(!validId(row?.workspaceId)||!validId(row.sessionId)||!validId(row.responseId)||row.state!=="PENDING")
   return fail("INVALID_EVALUATION_BACKLOG");
  const ids=evaluationHeld.get(row.workspaceId)??new Set();
  if(ids.has(row.responseId))return fail("INVALID_EVALUATION_BACKLOG");
  ids.add(row.responseId);evaluationHeld.set(row.workspaceId,ids);
 }
 const base=scheduleWorkspaceHealth({workspaces,signals,pending,cursor,maxActive:10});
 if(!base.ready)return fail(base.reason);
 const inFlight=new Set();
 for(const x of pending)if(x.state!=="RESPONSE_VERIFIED")inFlight.add(x.workspaceId);
 const available=Math.max(0,maxInFlight-inFlight.size);
 const actions=base.actions.map(a=>evaluationHeld.has(a.workspaceId)&&
  ["PLAN_NEXT","PREPARE_HANDOFF"].includes(a.action)
  ?{...a,action:"WAIT",reason:"PENDING_EVALUATION_EXISTS"}:a);
 const candidates=actions.filter(a=>a.action==="PLAN_NEXT");
 const selected=[];
 const count=Math.min(available,maxDispatches,candidates.length);
 const start=candidates.length?cursor%candidates.length:0;
 for(let i=0;i<count;i++)selected.push(candidates[(start+i)%candidates.length]);
 const chosen=new Set(selected.map(a=>a.workspaceId));
 return {ready:true,dispatch:selected.map(a=>({workspaceId:a.workspaceId,sessionId:a.sessionId})),
  observe:base.actions.filter(a=>a.action==="OBSERVE_ONLY"||a.action==="RECONCILE"),
  actions:actions.map(a=>chosen.has(a.workspaceId)?{...a,action:"DISPATCH_CANDIDATE"}:
   a.action==="PLAN_NEXT"?{...a,action:"WAIT",reason:"DISPATCH_OR_INFLIGHT_LIMIT"}:a),
  inFlight:inFlight.size,nextCursor:candidates.length?(cursor+selected.length)%candidates.length:0};
}
