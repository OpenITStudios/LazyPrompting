import {requireChatTransport} from "./chat-session-capabilities.mjs";
// Trusted callback interface only. No built-in live chat website access.
const ID=/^[A-Za-z0-9:_-]{1,128}$/;
const validId=value=>typeof value==="string"&&ID.test(value);
const validPrompt=value=>typeof value==="string"&&!!value.trim()&&Buffer.byteLength(value,"utf8")<=12000;
export class ChatSessionHost {
 constructor({manifest,attestation,callbacks}={}){
  requireChatTransport({manifest,hostAttestation:attestation});
  for(const name of ["createSession","sendPrompt","observeResponse","lookupSession","verifySession","lookupDelivery"])
   if(typeof callbacks?.[name]!=="function")throw new Error("MISSING_TRUSTED_CALLBACK:"+name);
  this.callbacks=callbacks;
 }
 async createSession({workspaceId,oldSessionId,handoffId,capsule,bootstrapPrompt}={}){
  if(![workspaceId,oldSessionId,handoffId].every(validId)||
     !capsule||capsule.workspaceId!==workspaceId||capsule.sessionId!==oldSessionId||
     (bootstrapPrompt!==undefined&&!validPrompt(bootstrapPrompt)))
   throw new Error("INVALID_SESSION_CREATE_SCOPE");
  return this.callbacks.createSession({workspaceId,oldSessionId,handoffId,capsule,
   ...(bootstrapPrompt!==undefined?{bootstrapPrompt}:{})});
 }
 async sendPrompt({sessionId,prompt,idempotencyKey}={}){
  if(!validId(sessionId)||!validId(idempotencyKey)||!validPrompt(prompt))
   throw new Error("INVALID_CHAT_PROMPT");
  return this.callbacks.sendPrompt({sessionId,prompt,idempotencyKey});
 }
 async observeResponse({sessionId,responseHandle}={}){
  if(!validId(sessionId)||!validId(responseHandle))
   throw new Error("INVALID_RESPONSE_SCOPE");
  return this.callbacks.observeResponse({sessionId,responseHandle});
 }
 async lookupSession({workspaceId,handoffId,oldSessionId}={}){
  if(![workspaceId,handoffId,oldSessionId].every(validId))
   throw new Error("INVALID_SESSION_LOOKUP");
  return this.callbacks.lookupSession({workspaceId,handoffId,oldSessionId});
 }
 async lookupDelivery({sessionId,idempotencyKey,hostIdentity}={}){
  if(!validId(sessionId)||!validId(idempotencyKey))
   throw new Error("INVALID_DELIVERY_LOOKUP_SCOPE");
  return this.callbacks.lookupDelivery({sessionId,idempotencyKey,hostIdentity});
 }
 async verifySession(args={}){
  if(!validId(args.sessionId)||!validId(args.workspaceId))
   throw new Error("INVALID_SESSION_VERIFICATION");
  return this.callbacks.verifySession(args);
 }
}
