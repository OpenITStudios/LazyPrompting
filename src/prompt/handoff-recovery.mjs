// Conservative restart reconciliation. Never creates a second chat or deletes old sessions.
const ID=/^[A-Za-z0-9:_-]{1,128}$/;
const validId=value=>typeof value==="string"&&ID.test(value);
const validRevision=value=>Number.isSafeInteger(value)&&value>=0;
// Shared by the durable ledger and pure restart classifier. No disk access.
export function handoffEntriesProblem(entries){
 if(!Array.isArray(entries)||entries.length>1000)return "INVALID_HANDOFF_RECOVERY";
 const ids=new Set(),pending=new Set(),activatedSessions=new Map();
 for(const e of entries){
  if(!e||typeof e!=="object"||Array.isArray(e)||
     !validId(e.workspaceId)||!validId(e.handoffId)||!validId(e.oldSessionId)||
     !validRevision(e.contextRevision)||typeof e.capsuleHash!=="string"||
     !/^[a-f0-9]{64}$/.test(e.capsuleHash)||
     (e.oldSessionDisposition!==undefined&&e.oldSessionDisposition!=="RETAIN_ARCHIVED")||
     ids.has(e.handoffId))return "INVALID_HANDOFF_RECORD";
  ids.add(e.handoffId);
  if(e.status==="RESERVED"){
   if(e.newSessionId!==undefined)return "INVALID_HANDOFF_RECORD";
   if(pending.has(e.workspaceId))return "MULTIPLE_PENDING_HANDOFFS";
   pending.add(e.workspaceId);
  }else if(e.status==="ACTIVATED"){
   if(!validId(e.newSessionId)||e.newSessionId===e.oldSessionId||
      (activatedSessions.has(e.newSessionId)&&activatedSessions.get(e.newSessionId)!==e.workspaceId))
    return "INVALID_HANDOFF_RECORD";
   activatedSessions.set(e.newSessionId,e.workspaceId);
  }else return "UNKNOWN_HANDOFF_STAGE";
 }
 return null;
}
export function classifyHandoffRecovery({workspace,entries}={}){
 const deny=(status,reason)=>({status,reason});
 if(!workspace||!validId(workspace.workspaceId)||!validId(workspace.sessionId)||
    !validRevision(workspace.contextRevision))
  return deny("BLOCKED","INVALID_HANDOFF_RECOVERY");
 const problem=handoffEntriesProblem(entries);
 if(problem)return deny("BLOCKED",problem);
 const entry=entries.find(e=>e.workspaceId===workspace.workspaceId&&e.status==="RESERVED");
 if(!entry)return deny("READY","NO_PENDING_HANDOFF");
 if(workspace.sessionId===entry.oldSessionId&&workspace.contextRevision===entry.contextRevision)
  return {status:"RECONCILE_REQUIRED",reason:"NEW_SESSION_CREATION_UNKNOWN",handoffId:entry.handoffId};
 if(workspace.sessionId!==entry.oldSessionId&&workspace.contextRevision===entry.contextRevision+1&&
    Array.isArray(workspace.previousSessions)&&workspace.previousSessions.length>0&&
    workspace.previousSessions[workspace.previousSessions.length-1]===entry.oldSessionId)
  return {status:"LEDGER_ACTIVATION_PENDING",reason:"REGISTRY_SWITCH_ALREADY_COMMITTED",
   handoffId:entry.handoffId,newSessionId:workspace.sessionId};
 return deny("BLOCKED","HANDOFF_STATE_DIVERGED");
}
