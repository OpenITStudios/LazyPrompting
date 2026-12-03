import {getCapability,searchCapabilities,listCapabilities} from "./capability-registry.mjs";
import {evaluateContinuation} from "../supervisor/decision-engine.mjs";
import {RemoteBrowser} from "../browser/remote-browser.mjs";
import {validateInput} from "./input-validation.mjs";
import {codeModeCatalog,executeCodeMode} from "./code-mode-runtime.mjs";

const ok=(data)=>({status:"OK",structuredContent:data});
const fail=(code)=>({status:"ERROR",code});
// The canonical CheckpointStore remains the only state owner. This helper
// projects fixed recovery indicators; no goal IDs, paths, or task contents.
export function projectCheckpointSummary(recovery){
 const states=new Set(["UNINITIALIZED","READY","DISPATCH_PENDING","WAITING",
   "RECONCILE_REQUIRED","PAUSED","STOPPED","DONE"]);
 if (!recovery || typeof recovery!=="object" || !states.has(recovery.state))
   throw Error("CODE_MODE_CHECKPOINT_INVALID");
 const item=recovery.checkpoint;
 if (recovery.state==="UNINITIALIZED") {
  if (item!==null) throw Error("CODE_MODE_CHECKPOINT_INVALID");
  return {source:"CANONICAL_CHECKPOINT_SUMMARY",state:"UNINITIALIZED",
   version:null,pendingTask:false,requiresReconciliation:false,
   nextPromptAllowed:false};
 }
 const phase=item?.phase;
 if (!states.has(phase) || phase==="UNINITIALIZED" ||
     !Number.isSafeInteger(item.version) || item.version<0 ||
     !["DISPATCH_PENDING","WAITING","RECONCILE_REQUIRED"].includes(phase) &&
        recovery.state!==phase ||
     ["DISPATCH_PENDING","WAITING","RECONCILE_REQUIRED"].includes(phase) &&
        recovery.state!=="RECONCILE_REQUIRED")
   throw Error("CODE_MODE_CHECKPOINT_INVALID");
 return {source:"CANONICAL_CHECKPOINT_SUMMARY",state:recovery.state,
   version:item.version,pendingTask:typeof item.pendingTaskId==="string"&&
     item.pendingTaskId.length>0,
   requiresReconciliation:recovery.state==="RECONCILE_REQUIRED",
   nextPromptAllowed:false};
}
export class CapabilityRouter {
 constructor({checkpointStore=null,browserOrigins=[],fixtureBridge=null,goalReview=null}={}){
  this.store=checkpointStore;
  // Fixture provider is supplied only by a trusted test host, never by env flags.
  this.fixtureBridge=fixtureBridge;
  // Native-host-only, read-only review provider. Never enabled by MCP arguments.
  this.goalReview=goalReview;
  this.closePromise=null;
  this.closed=false;
  this.browser=browserOrigins.length?new RemoteBrowser({allowedOrigins:browserOrigins}):null;
  this.enabled=new Set(["gateway","supervisor","codemode",...(checkpointStore?["checkpoint"]:[]),...(this.browser?["browser"]:[]),...(fixtureBridge?["fixture"]:[]),...(typeof goalReview?.inspect==="function"?["goalreview"]:[])]);
 }
 status(){return ok({gateway:"READY",mode:"READ_ONLY",capabilityCount:listCapabilities().filter(c=>this.enabled.has(c.backend)).length,backends:{supervisor:"READY",checkpoint:this.store?"CONFIGURED":"UNAVAILABLE",browser:this.browser?"CONFIGURED_NOT_STARTED":"DISABLED",fixture:this.enabled.has("fixture")?"TEST_HOST_ONLY":"DISABLED",goalReview:this.enabled.has("goalreview")?"HOST_INJECTED_READ_ONLY":"DISABLED",agent:"NOT_CONNECTED"},dispatch:this.enabled.has("fixture")?"FIXTURE_ONLY":"DISABLED",codeMode:"CONFINED_READ_ONLY"});}
 search(query,limit=4){return ok({results:searchCapabilities(query,{limit,enabled:this.enabled})});}
 describe(name){
  const c=getCapability(name);
  if(!c)return fail("UNKNOWN_CAPABILITY");
  return ok({name:c.name,tier:c.tier,description:c.description,inputSchema:c.inputSchema,effect:c.effect,readiness:this.enabled.has(c.backend)?"AVAILABLE":"DISABLED"});
 }
 // Only the private native-host RPC passes an already approved, per-lease
 // goal projection. The public Code Mode capability never accepts that data.
 async checkpointSummary(){
  if(this.closed)return fail("GATEWAY_CLOSED");
  if(!this.store)return fail("CAPABILITY_DISABLED");
  try{return ok(projectCheckpointSummary(await this.store.recovery()));}
  catch{return fail("CODE_MODE_CHECKPOINT_INVALID");}
 }
 async executeNativeCode(code, goal=null, browser=null, agent=null, receipt=null, repository=null,
  nativeCatalog=null, nativeEffect=null, handoffWorkspaceId=null,
  nativeHandoffStatus=null,nativeEffectPolicy=null,nativeWorkspaceGoal=null){
  if(this.closed)return fail("GATEWAY_CLOSED");
  return executeCodeMode(code,{
   invoke:(tool,parameters)=>this.invoke(tool,parameters),
   search:(query,limit)=>this.search(query,limit),
   describe:(capability)=>this.describe(capability),
   nativeGoal:goal,
   nativeBrowser:browser,
   nativeAgent:agent,
   nativeReceipt:receipt,
   nativeRepository:repository,
   nativeCatalog,
   checkpoint:()=>this.checkpointSummary(),
   nativeEffect,handoffWorkspaceId,nativeHandoffStatus,nativeEffectPolicy,
   nativeWorkspaceGoal
  });
 }
 async invoke(name,args={}){
  const c=getCapability(name);
  if(!c)return fail("UNKNOWN_CAPABILITY");
  if(!this.enabled.has(c.backend))return fail("CAPABILITY_DISABLED");
  if(!args||typeof args!=="object"||Array.isArray(args))return fail("INVALID_ARGUMENTS");
  if(!validateInput(c.inputSchema,args))return fail("INVALID_ARGUMENTS");
  try{
   if(c.backend==="codemode"){
    if(this.closed)return fail("GATEWAY_CLOSED");
    if(name==="code_mode.catalog")return ok(codeModeCatalog());
    if(name==="code_mode.execute")return executeCodeMode(args.code,{
     invoke:(tool,parameters)=>this.invoke(tool,parameters),
     search:(query,limit)=>this.search(query,limit),
     describe:(capability)=>this.describe(capability),
     checkpoint:()=>this.checkpointSummary()
    });
    return fail("UNREGISTERED_CAPABILITY");
   }
   if(c.backend==="goalreview"){
    if(this.closed)return fail("GATEWAY_CLOSED");
    return ok(await this.goalReview.inspect(args));
   }
   if(c.backend==="fixture"){
    if(this.closed)return fail("GATEWAY_CLOSED");
    if(name==="workspace_chat.fixture_submit")return await this.fixtureBridge.submit(args);
    if(name==="workspace_chat.fixture_status")return this.fixtureBridge.status(args);
    return fail("UNREGISTERED_CAPABILITY");
   }
   switch(name){
    case "supervisor.status":return this.status();
    case "supervisor.evaluate":return ok(evaluateContinuation(args.input));
    case "checkpoint.read":return ok(await this.store.recovery());
    case "browser.open":{
      if(typeof args.url!=="string")return fail("INVALID_ARGUMENTS");
      // Validate before launching a browser or creating any network-capable process.
      await this.browser.validate(args.url);
      if(!this.browser.page)await this.browser.start();
      return ok(await this.browser.navigate(args.url));
    }
    case "browser.snapshot":return ok(await this.browser.snapshot());
    case "browser.close":await this.browser.close();return ok({closed:true});
    default:return fail("UNREGISTERED_CAPABILITY");
   }
  }catch(e){return fail(String(e?.message??"EXECUTION_FAILED").slice(0,160));}
 }
 async close(){
  if(this.closePromise)return this.closePromise;
  this.closed=true;
  this.closePromise=(async()=>{
   try{await this.browser?.close()}finally{this.fixtureBridge?.close?.()}
  })();
  return this.closePromise;
 }
}
