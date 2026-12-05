import {classifySessionHealth} from "./session-health.mjs";
const ID=/^[A-Za-z0-9:_-]{1,128}$/;
// Deterministic, side-effect-free routing. Never sends prompts or creates sessions.
export function scheduleWorkspaceHealth({workspaces=[],signals=[],pending=[],maxActive=2,cursor=0}={}){
 const fail=reason=>({ready:false,reason,actions:[]});
 if(!Array.isArray(workspaces)||workspaces.length>10||!Array.isArray(signals)||
    !Array.isArray(pending)||!Number.isSafeInteger(maxActive)||maxActive<1||maxActive>10||!Number.isSafeInteger(cursor)||cursor<0)
  return fail("INVALID_SCHEDULER_INPUT");
 const ids=new Set(),sessions=new Set();
 for(const w of workspaces){
  if(!ID.test(w?.workspaceId??"")||!ID.test(w?.sessionId??"")||
     ids.has(w.workspaceId)||sessions.has(w.sessionId)||
     !["READY","PAUSED","BLOCKED","STOPPED"].includes(w.status))
   return fail("WORKSPACE_IDENTITY_CONFLICT");
  ids.add(w.workspaceId);sessions.add(w.sessionId);
 }
 const bySignal=new Map();
 for(const s of signals){
  if(!ids.has(s?.workspaceId)||!ID.test(s?.sessionId??"")||bySignal.has(s.workspaceId))
   return fail("CROSS_WORKSPACE_OR_DUPLICATE_SIGNAL");
  bySignal.set(s.workspaceId,s);
 }
 const busy=new Set();
 for(const p of pending){
  if(!ids.has(p?.workspaceId))return fail("CROSS_WORKSPACE_OR_DUPLICATE_SIGNAL");
  if(p.state!=="RESPONSE_VERIFIED")busy.add(p.workspaceId);
 }
 const actions=[],candidates=[];
 for(const w of workspaces){
  const signal=bySignal.get(w.workspaceId);
  const health=classifySessionHealth({workspaceId:w.workspaceId,sessionId:w.sessionId,hostSignal:signal});
  let action=health.action,reason=health.reason;
  if(w.status==="STOPPED"||w.status==="BLOCKED"){action="PAUSE";reason="WORKSPACE_INACTIVE";}
  else if(w.status==="PAUSED"&&action!=="PREPARE_HANDOFF"){action="PAUSE";reason="WORKSPACE_PAUSED";}
  if(busy.has(w.workspaceId)&&["PLAN_NEXT","PREPARE_HANDOFF"].includes(action)){
   action="RECONCILE";reason="PENDING_PROMPT_EXISTS";
  }
  const entry={workspaceId:w.workspaceId,sessionId:w.sessionId,health:health.state,action,reason};
  actions.push(entry);
  if(action==="PLAN_NEXT")candidates.push(entry);
 }
 // Active slots apply only to PLAN_NEXT. Keep original action order and
 // mark only the unselected portion of the circular candidate order.
 const activeSlots=Math.min(maxActive,candidates.length);
 const start=candidates.length?cursor%candidates.length:0;
 for(let i=activeSlots;i<candidates.length;i++){
  const a=candidates[(start+i)%candidates.length];
  a.action="WAIT";a.reason="ACTIVE_WORKSPACE_LIMIT";
 }
 return {ready:true,actions,activeSlots,nextCursor:candidates.length?(cursor+activeSlots)%candidates.length:0};
}
