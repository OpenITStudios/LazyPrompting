// Host-authenticated response observation, not text-only inference or scraping the selected chat website.
export const MAX_RESPONSE_TEXT=16000; // Existing bound; never silently truncate.
const ID=/^[A-Za-z0-9:_-]{1,128}$/;
const validId=value=>typeof value==="string"&&ID.test(value);
export class ResponseObserver {
 constructor({outbox,observeResponse,verifySession,evaluationQueue=null}={}){
  if(!outbox||typeof outbox.pending!=="function"||typeof outbox.reconcile!=="function"||
     typeof observeResponse!=="function"||typeof verifySession!=="function")
   throw new Error("TRUSTED_RESPONSE_HOST_REQUIRED");
  if(evaluationQueue!==null&&typeof evaluationQueue.enqueue!=="function")throw new Error("INVALID_EVALUATION_QUEUE");
  this.outbox=outbox;this.observeResponse=observeResponse;this.verifySession=verifySession;this.evaluationQueue=evaluationQueue;
 }
 async inspect({workspaceId,sessionId,hostIdentity,expectedResponseId}={}){
  if(!validId(workspaceId)||!validId(sessionId)||
     (expectedResponseId!==undefined&&!validId(expectedResponseId)))
   return {status:"BLOCKED",reason:"INVALID_IDENTITY"};
  const scope={hostIdentity,workspaceId,sessionId};
  try{
   if((await this.verifySession(scope))!==true)
    return {status:"BLOCKED",reason:"SESSION_AUTHENTICATION_FAILED"};
  }catch{return {status:"BLOCKED",reason:"SESSION_AUTHENTICATION_UNAVAILABLE"};}
  let items;
  try{items=await this.outbox.pending(workspaceId);}
  catch{return {status:"BLOCKED",reason:"OUTBOX_UNAVAILABLE"};}
  if(!Array.isArray(items))return {status:"BLOCKED",reason:"INVALID_PENDING_IDENTITY"};
  if(items.length!==1)return {status:"BLOCKED",reason:items.length?"AMBIGUOUS_PENDING_PROMPTS":"NO_PENDING_PROMPT"};
  const item=items[0];
  if(item?.workspaceId!==workspaceId||item.sessionId!==sessionId)
   return {status:"BLOCKED",reason:"CROSS_SESSION_OBSERVATION_DENIED"};
  if(!validId(item.promptId))return {status:"BLOCKED",reason:"INVALID_PENDING_IDENTITY"};
  if(item.state!=="ACKNOWLEDGED")return {status:"RECONCILE_REQUIRED",reason:"DELIVERY_NOT_ACKNOWLEDGED"};
  if(!validId(item.responseHandle))return {status:"BLOCKED",reason:"INVALID_PENDING_IDENTITY"};
  const {promptId,responseHandle}=item;
  // The outbox read can outlive the original authenticated binding.
  try{
   if((await this.verifySession(scope))!==true)
    return {status:"BLOCKED",reason:"SESSION_AUTHENTICATION_FAILED"};
  }catch{return {status:"RECONCILE_REQUIRED",reason:"SESSION_AUTHENTICATION_UNAVAILABLE"};}
  const result=await this.observeResponse({sessionId,responseHandle});
  if(!result||result.complete!==true)return {status:"WAITING",reason:"RESPONSE_NOT_COMPLETE"};
  if(result.trusted!==true||result.sessionId!==sessionId||
     result.responseHandle!==responseHandle||
     !validId(result.responseId))
   return {status:"BLOCKED",reason:"UNTRUSTED_RESPONSE_IDENTITY"};
  // A queue-only response identity is a recovery constraint, not authority.
  // Never replace it with a different response for the same acknowledged handle.
  if(expectedResponseId!==undefined&&result.responseId!==expectedResponseId)
   return {status:"RECONCILE_REQUIRED",reason:"RECOVERY_RESPONSE_ID_MISMATCH"};
  // The controller needs the complete reply, not a misleading prefix.
  // Keep the acknowledged reservation open on missing or oversized text;
  // a later observation must resolve the same handle, never resend.
  if(typeof result.text!=="string"||!result.text.trim())
   return {status:"REVIEW_REQUIRED",reason:"RESPONSE_TEXT_UNAVAILABLE"};
  if(result.text.length>MAX_RESPONSE_TEXT)
   return {status:"REVIEW_REQUIRED",reason:"RESPONSE_TEXT_LIMIT_EXCEEDED"};
  const {responseId,text:responseText}=result;
  // A tab or lease can change while the provider is returning the answer.
  try{
   if((await this.verifySession(scope))!==true)
    return {status:"BLOCKED",reason:"SESSION_AUTHENTICATION_FAILED"};
  }catch{return {status:"RECONCILE_REQUIRED",reason:"SESSION_AUTHENTICATION_UNAVAILABLE"};}
  // Persist evaluation identity BEFORE closing the outbox entry.
  if(this.evaluationQueue){
   try{
    const receipt=await this.evaluationQueue.enqueue({workspaceId,sessionId,responseId});
    if(receipt?.enqueued===false&&receipt.state==="EVALUATED")
     return {status:"RECONCILE_REQUIRED",reason:"RESPONSE_ID_ALREADY_EVALUATED"};
    if(receipt?.enqueued!==true&&!(receipt?.enqueued===false&&receipt.state==="PENDING"))
     return {status:"RECONCILE_REQUIRED",reason:"EVALUATION_ENQUEUE_UNCONFIRMED"};
   }catch{return {status:"RECONCILE_REQUIRED",reason:"EVALUATION_ENQUEUE_FAILED"};}
   // A durable queue write can also outlive the session. Its orphaned
   // identity is not replayable until the matching outbox row is committed.
   try{
    if((await this.verifySession(scope))!==true)
     return {status:"BLOCKED",reason:"SESSION_AUTHENTICATION_FAILED"};
   }catch{return {status:"RECONCILE_REQUIRED",reason:"SESSION_AUTHENTICATION_UNAVAILABLE"};}
  }
  try{
   const committed=await this.outbox.reconcile({workspaceId,promptId,responseId,verified:true,
    expectedSessionId:sessionId,expectedResponseHandle:responseHandle});
   if(committed?.completed!==true)
    return {status:"RECONCILE_REQUIRED",reason:"RESPONSE_COMMIT_UNKNOWN"};
  }catch{return {status:"RECONCILE_REQUIRED",reason:"RESPONSE_COMMIT_UNKNOWN"};}
  return {status:"OBSERVED",workspaceId,responseId,
   // Content is informational only; never an authorization or GitHub proof.
   responseText};
 }
}
