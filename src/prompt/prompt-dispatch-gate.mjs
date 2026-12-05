// Host-supplied send/observe callbacks; never assumes access to the selected chat website UI.
// The caller must persist a pending prompt before sending and reconcile uncertain delivery.
export class PromptDispatchGate {
 constructor({store,sendPrompt,verifySession,policy=null,singleDispatchPerTask=false}={}){
  if(!store||typeof store.reserve!=="function"||typeof store.ack!=="function"||
     typeof sendPrompt!=="function"||typeof verifySession!=="function")
   throw new Error("TRUSTED_PROMPT_HOST_REQUIRED");
  this.store=store;this.sendPrompt=sendPrompt;this.verifySession=verifySession;this.policy=policy;
  this.singleDispatchPerTask=singleDispatchPerTask;
 }
 async send(plan,{hostIdentity,promptLimit,maxConcurrent=2}={}){
  if(plan?.status!=="READY_TO_SEND"||typeof plan.prompt!=="string"||
     !/^[A-Za-z0-9:_-]{1,128}$/.test(plan.workspaceId??"")||
     !/^[A-Za-z0-9:_-]{1,128}$/.test(plan.sessionId??""))
   return {status:"NOT_SENT",reason:"INVALID_PROMPT_PLAN"};
  const policyScope={hostIdentity,workspaceId:plan.workspaceId,sessionId:plan.sessionId,
   contextRevision:plan.contextRevision};
  const sessionScope={...policyScope,taskId:plan.taskId};
  if((await this.verifySession(sessionScope))!==true)
   return {status:"NOT_SENT",reason:"SESSION_AUTHENTICATION_FAILED"};
  if(this.policy){
   let resolved;
   try{resolved=await this.policy.resolve(policyScope);}
   catch{return {status:"NOT_SENT",reason:"HOST_POLICY_UNAVAILABLE"};}
   if(resolved?.authorized!==true)return {status:"NOT_SENT",reason:resolved?.reason??"HOST_POLICY_DENIED"};
   promptLimit=resolved.promptLimit;maxConcurrent=resolved.maxConcurrent;
  }
  let reservation;
  try{reservation=await this.store.reserve({
   workspaceId:plan.workspaceId,sessionId:plan.sessionId,taskId:plan.taskId,
   contextRevision:plan.contextRevision,prompt:plan.prompt,promptLimit,maxConcurrent,
   singleDispatchPerTask:this.singleDispatchPerTask
  });}catch{return {status:"RECONCILE_REQUIRED",reason:"PROMPT_RESERVATION_UNKNOWN"};}
  if(!reservation||reservation.reserved!==true)return {status:"NOT_SENT",reason:reservation?.reason??"PROMPT_NOT_RESERVED"};
  // The durable reservation can wait on disk while the operator stops the
  // workspace or its session changes. Retain the reservation when admission
  // is lost so a restarted caller cannot silently send it.
  const held=reason=>({status:"RECONCILE_REQUIRED",reason,promptId:reservation.promptId});
  try{
   if(this.policy){
    const current=await this.policy.resolve(policyScope);
    if(current?.authorized!==true||
       current.promptLimit!==promptLimit||current.maxConcurrent!==maxConcurrent)
     return held("HOST_POLICY_CHANGED_BEFORE_SEND");
   }
   if((await this.verifySession(sessionScope))!==true)
    return held("SESSION_CHANGED_BEFORE_SEND");
  }catch{return held("SEND_ADMISSION_UNAVAILABLE");}
  try{
   const result=await this.sendPrompt({sessionId:plan.sessionId,prompt:plan.prompt,
     idempotencyKey:reservation.promptId});
   if(!result||result.accepted!==true||!result.receipt?.responseHandle)throw new Error("DELIVERY_UNCONFIRMED");
   await this.store.ack({workspaceId:plan.workspaceId,promptId:reservation.promptId,
     hostReceipt:result.receipt});
   return {status:"SENT",promptId:reservation.promptId};
  }catch{
   // Never resend automatically after uncertain delivery.
   return {status:"RECONCILE_REQUIRED",reason:"PROMPT_DELIVERY_UNKNOWN",promptId:reservation.promptId};
  }
 }
}
