// Observe all acknowledged pending chats independently of dispatch order.
// Completion is host-authenticated; evaluation of response text is advisory only.
import {MAX_RESPONSE_TEXT} from "./response-observer.mjs";
const ID=/^[A-Za-z0-9:_-]{1,128}$/;
const validId=value=>typeof value==="string"&&ID.test(value);
export class ResponseLifecycle {
 constructor({outbox,observer,evaluate,evaluationQueue=null,verifySession=null}={}){
  if(!outbox||typeof outbox.read!=="function"||
     !observer||typeof observer.inspect!=="function"||
     typeof evaluate!=="function"||
     (verifySession!==null&&typeof verifySession!=="function")||
     (evaluationQueue!==null&&
     (typeof evaluationQueue.pending!=="function"||typeof evaluationQueue.complete!=="function"||
      typeof verifySession!=="function")))
   throw Error("RESPONSE_LIFECYCLE_DEPENDENCIES_REQUIRED");
  Object.assign(this,{outbox,observer,evaluate,evaluationQueue,verifySession});
 }
 async inspect({workspaces=[],hostIdentity}={}){
  if(!Array.isArray(workspaces)||workspaces.length>10)return {status:"BLOCKED",reason:"INVALID_WORKSPACES"};
  const selected=new Map();
  for(const w of workspaces){
   if(!validId(w?.workspaceId)||!validId(w.sessionId)||selected.has(w.workspaceId))
    return {status:"BLOCKED",reason:"INVALID_WORKSPACES"};
   selected.set(w.workspaceId,w.sessionId);
  }
  let items;
  try{items=(await this.outbox.read()).items;}
  catch{return {status:"BLOCKED",reason:"OUTBOX_UNAVAILABLE"};}
  if(!Array.isArray(items)||Array.from(items).some(row=>!validId(row?.workspaceId)||
     !["SESSION_PENDING","RESERVED","ACKNOWLEDGED","RECONCILE_REQUIRED","RESPONSE_VERIFIED"].includes(row.state)||
     (row.state!=="SESSION_PENDING"&&!validId(row.sessionId))||
     (row.state==="RESPONSE_VERIFIED"&&!validId(row.responseId))))
   return {status:"BLOCKED",reason:"INVALID_OUTBOX_SNAPSHOT"};
  const results=[];
  const evaluateOne=async(input,recovered=false)=>{
   const {workspaceId,sessionId,responseId}=input;
   const scope={workspaceId,sessionId,hostIdentity};
   const hold=(status,reason)=>({workspaceId,responseId,status,reason});
   const current=async()=>this.verifySession===null||(await this.verifySession(scope))===true;
   let evaluation;
   try{
    if(!await current())return hold("EVALUATION_REQUIRED","SESSION_AUTHENTICATION_FAILED");
    evaluation=await this.evaluate(input,hostIdentity);
   }catch{return hold("EVALUATION_REQUIRED","EVALUATION_OR_SESSION_UNAVAILABLE");}
   if(this.evaluationQueue){
    // An absent result is not a completed evaluation. Preserve the durable
    // identity so the trusted evaluator can recover it on a later inspection.
    if(evaluation===undefined||evaluation===null)
     return hold("EVALUATION_REQUIRED","EVALUATION_RESULT_UNAVAILABLE");
    try{
     if(!await current())return hold("EVALUATION_COMMIT_REQUIRED","SESSION_AUTHENTICATION_FAILED");
     const receipt=await this.evaluationQueue.complete({workspaceId,sessionId,responseId,verified:true});
     if(receipt?.completed!==true)return hold("EVALUATION_COMMIT_REQUIRED","EVALUATION_COMMIT_UNKNOWN");
    }catch{return hold("EVALUATION_COMMIT_REQUIRED","EVALUATION_COMMIT_UNKNOWN");}
   }
   return {workspaceId,status:"EVALUATED",responseId,evaluation,...(recovered?{recovered:true}:{})};
  };
  // Recover committed pending evaluations in outbox reservation order.
  // A failed older evaluation must not be overtaken by a newer response.
  const heldWorkspaces=new Set();
  const expectedResponses=new Map();
  if(this.evaluationQueue){
   let backlog;
   try{backlog=await this.evaluationQueue.pending();}
   catch{return {status:"RECONCILE_REQUIRED",reason:"EVALUATION_QUEUE_UNAVAILABLE",results};}
   const seen=new Map();
   if(!Array.isArray(backlog)||backlog.length>1000)
    return {status:"RECONCILE_REQUIRED",reason:"INVALID_EVALUATION_BACKLOG",results};
   for(const item of backlog){
    if(!validId(item?.workspaceId)||!validId(item.sessionId)||!validId(item.responseId)||item.state!=="PENDING")
     return {status:"RECONCILE_REQUIRED",reason:"INVALID_EVALUATION_BACKLOG",results};
    const ids=seen.get(item.workspaceId)??new Set();
    if(ids.has(item.responseId))return {status:"RECONCILE_REQUIRED",reason:"INVALID_EVALUATION_BACKLOG",results};
    ids.add(item.responseId);seen.set(item.workspaceId,ids);
   }
   for(const [workspaceId,sessionId] of selected){
    const pending=backlog.filter(item=>item.workspaceId===workspaceId);
    const ordered=[];
    const unmatched=[];
    if(pending.some(item=>item.sessionId!==sessionId))heldWorkspaces.add(workspaceId);
    for(const item of pending){
     const matches=[];
     for(let index=0;index<items.length;index++){
      const row=items[index];
      if(row.state==="RESPONSE_VERIFIED"&&row.workspaceId===workspaceId&&row.responseId===item.responseId)
       matches.push(index);
     }
     if(matches.length===1&&items[matches[0]].sessionId===sessionId)
      ordered.push({item,index:matches[0]});
     else if(matches.length===0)unmatched.push(item.responseId);
     else heldWorkspaces.add(workspaceId);
    }
    // A single queue-only identity can be the enqueue-before-commit
    // recovery case. It may be recovered by observing the existing ACK,
    // never by replaying an uncommitted response or sending another prompt.
    const active=items.filter(row=>row.workspaceId===workspaceId&&row.state!=="RESPONSE_VERIFIED");
    if(unmatched.length>0&&(unmatched.length!==1||active.length!==1||
       active[0].sessionId!==sessionId||active[0].state!=="ACKNOWLEDGED"))
     heldWorkspaces.add(workspaceId);
    if(heldWorkspaces.has(workspaceId)){
     results.push({workspaceId,status:"RECONCILE_REQUIRED",reason:"AMBIGUOUS_EVALUATION_HISTORY"});
     continue;
    }
    if(unmatched.length===1)expectedResponses.set(workspaceId,unmatched[0]);
    ordered.sort((a,b)=>a.index-b.index);
    for(const {item} of ordered){
     const outcome=await evaluateOne({workspaceId,sessionId,
      responseId:item.responseId,text:null,recovery:true},true);
     results.push(outcome);
     if(outcome.status!=="EVALUATED"){
      heldWorkspaces.add(workspaceId);
      break;
     }
    }
   }
  }
  for(const [workspaceId,sessionId] of selected){
   if(heldWorkspaces.has(workspaceId))continue;
   const active=items.filter(x=>x.workspaceId===workspaceId&&x.state!=="RESPONSE_VERIFIED");
   if(active.length!==1||active[0].sessionId!==sessionId||active[0].state!=="ACKNOWLEDGED")continue;
   let observed;
   const expectedResponseId=expectedResponses.get(workspaceId);
   try{observed=await this.observer.inspect({workspaceId,sessionId,hostIdentity,
    ...(expectedResponseId===undefined?{}:{expectedResponseId})});}
   catch{observed={status:"RECONCILE_REQUIRED",reason:"OBSERVATION_OUTCOME_UNKNOWN"};}
   if(observed?.status!=="OBSERVED"){results.push({workspaceId,status:observed?.status??"BLOCKED",reason:observed?.reason});continue;}
   if(observed.workspaceId!==workspaceId||!validId(observed.responseId)||
      (expectedResponseId!==undefined&&observed.responseId!==expectedResponseId)||
      typeof observed.responseText!=="string"||!observed.responseText.trim()||
      observed.responseText.length>MAX_RESPONSE_TEXT){
    results.push({workspaceId,status:"RECONCILE_REQUIRED",reason:"INVALID_OBSERVATION_RECEIPT"});continue;
   }
   results.push(await evaluateOne({workspaceId,sessionId,responseId:observed.responseId,text:observed.responseText}));
  }
  return {status:"INSPECTION_COMPLETE",results};
 }
}
