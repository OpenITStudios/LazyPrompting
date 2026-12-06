// Host-supplied send/observe callbacks; never assumes access to the selected chat website UI.
// The caller must persist a pending prompt before sending and reconcile uncertain delivery.
const ID=/^[A-Za-z0-9:_-]{1,128}$/;
const validId=value=>typeof value==="string"&&ID.test(value);
const validConcurrency=value=>Number.isSafeInteger(value)&&value>=1&&value<=10;
export class PromptDispatchGate {
 constructor({store,sendPrompt,verifySession,policy=null,singleDispatchPerTask=false}={}){
  if(!store||typeof store.reserve!=="function"||typeof store.ack!=="function"||
     typeof sendPrompt!=="function"||typeof verifySession!=="function")
   throw new Error("TRUSTED_PROMPT_HOST_REQUIRED");
  this.store=store;this.sendPrompt=sendPrompt;this.verifySession=verifySession;this.policy=policy;
  this.singleDispatchPerTask=singleDispatchPerTask;
 }
 async send(plan,{hostIdentity,promptLimit,maxConcurrent=2}={}){
  if(plan?.status!=="READY_TO_SEND")
   return {status:"NOT_SENT",reason:"INVALID_PROMPT_PLAN"};
  // Capture the exact reservation/send inputs before awaiting the host.
  const {workspaceId,sessionId,taskId,contextRevision,prompt}=plan;
  if(![workspaceId,sessionId,taskId].every(validId)||
     !Number.isSafeInteger(contextRevision)||contextRevision<0||
     typeof prompt!=="string"||!prompt.trim()||Buffer.byteLength(prompt,"utf8")>12000)
   return {status:"NOT_SENT",reason:"INVALID_PROMPT_PLAN"};
  if(!validConcurrency(maxConcurrent))
   return {status:"NOT_SENT",reason:"INVALID_DISPATCH_LIMIT"};
  const policyScope={hostIdentity,workspaceId,sessionId,contextRevision};
  const sessionScope={...policyScope,taskId};
  try{
   if((await this.verifySession(sessionScope))!==true)
    return {status:"NOT_SENT",reason:"SESSION_AUTHENTICATION_FAILED"};
  }catch{return {status:"NOT_SENT",reason:"SESSION_AUTHENTICATION_UNAVAILABLE"};}
  let policyMaxConcurrent;
  if(this.policy){
   let resolved;
   try{resolved=await this.policy.resolve(policyScope);}
   catch{return {status:"NOT_SENT",reason:"HOST_POLICY_UNAVAILABLE"};}
   if(resolved?.authorized!==true)return {status:"NOT_SENT",reason:resolved?.reason??"HOST_POLICY_DENIED"};
   if(!validConcurrency(resolved.maxConcurrent)||
      !Number.isSafeInteger(resolved.promptLimit)||resolved.promptLimit<1||resolved.promptLimit>1000)
    return {status:"NOT_SENT",reason:"INVALID_HOST_BUDGET"};
   promptLimit=resolved.promptLimit;
   policyMaxConcurrent=resolved.maxConcurrent;
   // The host budget may narrow, never expand, the requested sweep limit.
   maxConcurrent=Math.min(maxConcurrent,policyMaxConcurrent);
  }
  let reservation;
  try{reservation=await this.store.reserve({
   workspaceId,sessionId,taskId,contextRevision,prompt,promptLimit,maxConcurrent,
   singleDispatchPerTask:this.singleDispatchPerTask
  });}catch{return {status:"RECONCILE_REQUIRED",reason:"PROMPT_RESERVATION_UNKNOWN"};}
  if(reservation?.reserved===false)return {status:"NOT_SENT",reason:reservation.reason??"PROMPT_NOT_RESERVED"};
  if(reservation?.reserved!==true||!validId(reservation.promptId))
   return {status:"RECONCILE_REQUIRED",reason:"PROMPT_RESERVATION_UNKNOWN"};
  const promptId=reservation.promptId;
  // The durable reservation can wait on disk while the operator stops the
  // workspace or its session changes. Retain the reservation when admission
  // is lost so a restarted caller cannot silently send it.
  const held=reason=>({status:"RECONCILE_REQUIRED",reason,promptId});
  try{
   if(this.policy){
    const current=await this.policy.resolve(policyScope);
    if(current?.authorized!==true||
       current.promptLimit!==promptLimit||current.maxConcurrent!==policyMaxConcurrent)
     return held("HOST_POLICY_CHANGED_BEFORE_SEND");
   }
   if((await this.verifySession(sessionScope))!==true)
    return held("SESSION_CHANGED_BEFORE_SEND");
  }catch{return held("SEND_ADMISSION_UNAVAILABLE");}
  try{
   const result=await this.sendPrompt({sessionId,prompt,idempotencyKey:promptId});
   if(result?.accepted!==true||!validId(result.receipt?.responseHandle))
    return held("PROMPT_DELIVERY_UNKNOWN");
   const responseHandle=result.receipt.responseHandle;
   // A receipt may arrive after the workspace was stopped or rebound.
   // Recheck authority, not the old budget: the send has already happened.
   // Preserve the reservation for authoritative delivery reconciliation.
   if(this.policy){
    let current;
    try{current=await this.policy.resolve(policyScope);}
    catch{return held("ACK_ADMISSION_UNAVAILABLE");}
    if(current?.authorized!==true)return held("HOST_POLICY_DENIED_AFTER_SEND");
   }
   // A late receipt from a revoked session must not settle a reservation.
   if((await this.verifySession(sessionScope))!==true)
    return held("SESSION_CHANGED_AFTER_SEND");
   const ack=await this.store.ack({workspaceId,promptId,expectedSessionId:sessionId,
     hostReceipt:{responseHandle}});
   if(ack?.acknowledged!==true)return held("ACK_PERSISTENCE_UNKNOWN");
   return {status:"SENT",promptId};
  }catch{
   // Never resend automatically after uncertain delivery.
   return held("PROMPT_DELIVERY_UNKNOWN");
  }
 }
}
