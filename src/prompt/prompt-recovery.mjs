// Read-only restart classification. Never resend an uncertain prompt.
const ID=/^[A-Za-z0-9:_-]{1,128}$/;
const validId=value=>typeof value==="string"&&ID.test(value);
export function classifyPromptRecovery({workspaceId,sessionId,items}={}){
 if(!validId(workspaceId)||!validId(sessionId)||!Array.isArray(items))
  return {status:"BLOCKED",reason:"INVALID_RECOVERY_INPUT"};
 const relevant=[];
 for(const item of items){
  // Unknown workspace ownership must not disappear from recovery through filtering.
  if(!item||typeof item!=="object"||Array.isArray(item)||!validId(item.workspaceId))
   return {status:"BLOCKED",reason:"INVALID_RECOVERY_INPUT"};
  if(item.workspaceId!==workspaceId)continue;
  if(item.state==="RESPONSE_VERIFIED"){
   // Match the durable outbox's completed-receipt identity requirements.
   // A valid completed row from an older session is historical, not pending.
   if(!validId(item.sessionId)||!validId(item.promptId)||
      !validId(item.responseHandle)||!validId(item.responseId))
    return {status:"BLOCKED",reason:"INVALID_COMPLETED_RECEIPT"};
  }else relevant.push(item);
 }
 if(relevant.some(x=>x.sessionId!==sessionId))
  return {status:"BLOCKED",reason:"CROSS_SESSION_PENDING_PROMPT"};
 if(relevant.length>1)return {status:"BLOCKED",reason:"AMBIGUOUS_PENDING_PROMPTS"};
 if(!relevant.length)return {status:"READY",reason:"NO_PENDING_PROMPT"};
 const item=relevant[0];
 if(!validId(item.promptId))return {status:"BLOCKED",reason:"INVALID_PENDING_ID"};
 if(item.state==="ACKNOWLEDGED"&&validId(item.responseHandle))
  return {status:"OBSERVE_ONLY",reason:"WAIT_FOR_EXISTING_RESPONSE",promptId:item.promptId};
 if(item.state==="RESERVED"||item.state==="RECONCILE_REQUIRED")
  return {status:"RECONCILE_REQUIRED",reason:"DELIVERY_OUTCOME_UNKNOWN",promptId:item.promptId};
 return {status:"BLOCKED",reason:"UNKNOWN_PENDING_STATE"};
}
