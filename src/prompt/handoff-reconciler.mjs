import {classifyHandoffRecovery} from "./handoff-recovery.mjs";
const ID=/^[A-Za-z0-9:_-]{1,128}$/;
const validId=value=>typeof value==="string"&&ID.test(value);
// Explicit, host-authenticated reconciliation; never creates, deletes or resends a chat.
export class HandoffReconciler {
 constructor({registry,ledger,outbox,lookupSession,verifySession}={}){
  if(!registry||typeof registry.read!=="function"||typeof registry.switchSession!=="function"||
     !ledger||typeof ledger.read!=="function"||typeof ledger.activate!=="function"||
     typeof outbox?.pending!=="function"||typeof lookupSession!=="function"||typeof verifySession!=="function")
   throw new Error("TRUSTED_HANDOFF_RECONCILER_REQUIRED");
  Object.assign(this,{registry,ledger,outbox,lookupSession,verifySession});
 }
 async reconcile(workspaceId){
  if(!validId(workspaceId))return {status:"BLOCKED",reason:"INVALID_WORKSPACE_ID"};
  let registry,ledger;
  try{[registry,ledger]=await Promise.all([this.registry.read(),this.ledger.read()]);}
  catch{return {status:"RECONCILE_REQUIRED",reason:"HANDOFF_STATE_UNAVAILABLE"};}
  if(!Array.isArray(registry?.workspaces)||!Number.isSafeInteger(registry.version)||registry.version<0)
   return {status:"BLOCKED",reason:"INVALID_HANDOFF_RECOVERY"};
  const selected=registry.workspaces.filter(w=>w?.workspaceId===workspaceId);
  const workspace=selected.length===1?selected[0]:null;
  if(!workspace||workspace.status!=="PAUSED")return {status:"BLOCKED",reason:"WORKSPACE_NOT_PAUSED"};
  const state=classifyHandoffRecovery({workspace,entries:ledger?.entries});
  if(state.status==="READY"||state.status==="BLOCKED")return state;
  const entry=ledger.entries.find(e=>e.handoffId===state.handoffId&&e.workspaceId===workspaceId);
  if(!entry)
   return {status:"BLOCKED",reason:"INVALID_HANDOFF_RECORD"};
  let newSessionId=state.newSessionId;
  if(state.status==="RECONCILE_REQUIRED"){
   let found;
   try{found=await this.lookupSession({workspaceId,handoffId:entry.handoffId,oldSessionId:entry.oldSessionId});}
   catch{return {status:"RECONCILE_REQUIRED",reason:"HOST_LOOKUP_UNAVAILABLE"};}
   if(!found||found.found!==true||!validId(found.sessionId))
    return {status:"RECONCILE_REQUIRED",reason:"NEW_SESSION_NOT_CONFIRMED"};
   newSessionId=found.sessionId;
  }
  if(newSessionId===entry.oldSessionId)return {status:"BLOCKED",reason:"SESSION_NOT_ROTATED"};
  let proof;
  try{proof=await this.verifySession({workspaceId,handoffId:entry.handoffId,
   sessionId:newSessionId,capsuleHash:entry.capsuleHash,contextRevision:entry.contextRevision});}
  catch{return {status:"RECONCILE_REQUIRED",reason:"HOST_VERIFICATION_UNAVAILABLE"};}
  if(proof?.trusted!==true||proof.workspaceId!==workspaceId||
     proof.sessionId!==newSessionId||proof.handoffId!==entry.handoffId||
     proof.capsuleHash!==entry.capsuleHash||proof.contextRevision!==entry.contextRevision||
     proof.contextAccepted!==true)
   return {status:"BLOCKED",reason:"HOST_PROOF_MISMATCH"};
  if(state.status==="RECONCILE_REQUIRED"){
   let switched;
   try{
    const pending=await this.outbox.pending(workspaceId);
    if(!Array.isArray(pending)||pending.length)
     return {status:"RECONCILE_REQUIRED",reason:"PENDING_PROMPT_REQUIRES_RECONCILIATION"};
    switched=await this.registry.switchSession({expectedVersion:registry.version,workspaceId,
     oldSessionId:entry.oldSessionId,newSessionId,contextRevision:entry.contextRevision});
   }
   catch{return {status:"RECONCILE_REQUIRED",reason:"REGISTRY_SWITCH_UNCERTAIN"};}
   if(switched?.ok!==true)return {status:"RECONCILE_REQUIRED",reason:"STALE_REGISTRY"};
  }
  // A previously switched registry can change while the host verifies it.
  // Re-read before either activation path; never treat an old proof as a
  // current PAUSED binding or silently resolve a newly pending prompt.
  try{
   const pending=await this.outbox.pending(workspaceId);
   if(!Array.isArray(pending)||pending.length)
    return {status:"RECONCILE_REQUIRED",reason:"PENDING_PROMPT_REQUIRES_RECONCILIATION"};
   const current=await this.registry.read();
   const selected=current.workspaces.filter(w=>w?.workspaceId===workspaceId);
   const w=selected.length===1?selected[0]:null;
   const latest=classifyHandoffRecovery({workspace:w,entries:ledger.entries});
   if(w?.status!=="PAUSED"||latest.status!=="LEDGER_ACTIVATION_PENDING"||
      latest.handoffId!==entry.handoffId||latest.newSessionId!==newSessionId)
    return {status:"RECONCILE_REQUIRED",reason:"HANDOFF_BINDING_CHANGED"};
  }catch{return {status:"RECONCILE_REQUIRED",reason:"HANDOFF_STATE_UNAVAILABLE"};}
  try{
   const activated=await this.ledger.activate({handoffId:entry.handoffId,workspaceId,newSessionId,verified:true});
   if(activated?.activated!==true)return {status:"RECONCILE_REQUIRED",reason:"LEDGER_ACTIVATION_UNCERTAIN"};
  }
  catch{return {status:"RECONCILE_REQUIRED",reason:"LEDGER_ACTIVATION_UNCERTAIN"};}
  return {status:"HANDOFF_COMPLETE_PAUSED",workspaceId,newSessionId,
   oldSessionId:entry.oldSessionId,oldSessionDisposition:"RETAIN_ARCHIVED"};
 }
}
