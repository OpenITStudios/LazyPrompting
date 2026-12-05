// Display-only lifecycle projection. UI signals, client drafts and public
// GitHub observations do not certify a goal, chat delivery or QA.
const WS=/^workspace-(0[1-9]|10)$/;
/** @param {{workspaceId?: string, hasDraft?: boolean, chatHint?: string, savedChatUrl?: boolean, hasPublicSource?: boolean}} options */
export function projectGoalLifecycle({workspaceId,hasDraft=false,chatHint="UNKNOWN",
 savedChatUrl=false,hasPublicSource=false}={}){
 const state=(stage,nextAction)=>Object.freeze({workspaceId,stage,nextAction,
  source:"UI_DISPLAY_ONLY",goalApproval:"NOT_ATTESTED",
  chatIdentity:savedChatUrl===true?"URL_BOOKMARK_ONLY":"NOT_ATTESTED",
  sourceEvidence:hasPublicSource===true?"PUBLIC_GITHUB_UNVERIFIED":"NOT_VERIFIED",
  deliveryVerified:false,resultVerified:false,qa:"NOT_EXECUTED",
  nextPromptAllowed:false});
 if(!WS.test(workspaceId??""))return state("INVALID_WORKSPACE",
  "Select a valid workspace before reviewing a goal.");
 if(chatHint==="POSSIBLY_COMPLETED"||chatHint==="ERROR")
  return state("EVIDENCE_REVIEW_REQUIRED",
   "Inspect the chat, then independently verify source and QA before continuing.");
 if(chatHint==="GENERATING"||chatHint==="WAITING")
  return state("CHAT_UI_STATUS_UNVERIFIED",
   "Inspect the existing persistent chat; no authenticated delivery or result receipt exists.");
 if(hasDraft===true)return state("MANUAL_DRAFT_REVIEW_REQUIRED",
  "Review the client draft and verify its scope before manually submitting it in the chat.");
 return state("GOAL_BINDING_UNVERIFIED",
  "Inspect existing native goal scope and approval before requesting more work.");
}


// Native Codex v1 status is global to the app, not assigned to one chat
// workspace. It is never a chat turn receipt or independent QA.
const RUN=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.[a-f0-9]{32}$/i;
const CODEX_V1_TASK_STATES=new Set(["QUEUED","RUNNING","REVIEWED","VERIFIED",
 "BLOCKED","STOPPED","PAUSED","RECONCILE_REQUIRED","UNKNOWN"]);
const CODEX_V1_CHECKS=new Set(["NOT_RECORDED","RECORDED_PASS","RECORDED_FAIL"]);
const CODEX_V1_STATES=new Set(["AWAITING_SCOPE_REVIEW","REVIEW_INTERRUPTED",
 "SCOPE_REVIEWED","STARTING","RUNNING","PAUSE_REQUESTED","PAUSED",
 "NEEDS_ATTENTION","REVIEW_COMPLETE","CODING_COMPLETE","STOPPED",
 "DECLINED","RECONCILE_REQUIRED"]);
export function acceptNativeCodexGoals(raw){
 if(!raw||raw.source!=="NATIVE_CODEX_V1_STATUS"||
    raw.qa!=="NOT_VERIFIED"||raw.nextPromptAllowed!==false||
    typeof raw.truncated!=="boolean"||!Array.isArray(raw.runs)||
    raw.runs.length>10)return null;
 const seen=new Set();
 const runs=[];
 for(const x of raw.runs){
  if(!x||!RUN.test(x.runId??"")||seen.has(x.runId)||
    !["READ_ONLY","WORKTREE_WRITE"].includes(x.mode)||
    !CODEX_V1_STATES.has(x.state)||
    !Number.isSafeInteger(x.checkpointRevision)||x.checkpointRevision<0||
    !Number.isSafeInteger(x.taskCount)||x.taskCount<1||x.taskCount>8||
    !Array.isArray(x.tasks)||x.tasks.length>x.taskCount||
    x.source!=="NATIVE_CODEX_V1_RUN_STATUS"||
    x.qa!=="NOT_VERIFIED"||x.chatTurnVerified!==false||
    x.nextPromptAllowed!==false)return null;
  const tasks=[];
  for(const [index,task] of x.tasks.entries()){
   if(!task||task.id!==`task-${index+1}`||
      !CODEX_V1_TASK_STATES.has(task.state)||
      !CODEX_V1_CHECKS.has(task.recordedCheck)||
      !Number.isSafeInteger(task.recordedChecks)||task.recordedChecks<0||task.recordedChecks>2||
      (task.lastExitCode!==null&&!Number.isSafeInteger(task.lastExitCode))||
      (task.recordedChecks===0&&task.lastExitCode!==null)||
      (task.recordedChecks>0&&task.lastExitCode===null))return null;
   tasks.push({id:task.id,state:task.state,
    recordedCheck:task.recordedCheck,recordedChecks:task.recordedChecks,
    lastExitCode:task.lastExitCode});
  }
  seen.add(x.runId);
  runs.push({runId:x.runId,mode:x.mode,state:x.state,
   checkpointRevision:x.checkpointRevision,taskCount:x.taskCount,tasks});
 }
 return {runs,truncated:raw.truncated};
}
