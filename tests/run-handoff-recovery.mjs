import assert from "node:assert/strict";
import {classifyHandoffRecovery} from "../src/prompt/handoff-recovery.mjs";
import {HandoffLedger} from "../src/prompt/handoff-ledger.mjs";
import {mkdtemp,rm,writeFile,readFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
const e={workspaceId:"ws1",handoffId:"h1",oldSessionId:"chat1",contextRevision:2,
 capsuleHash:"a".repeat(64),status:"RESERVED",oldSessionDisposition:"RETAIN_ARCHIVED"};
assert.equal(classifyHandoffRecovery({workspace:{workspaceId:"ws1",sessionId:"chat1",contextRevision:2},entries:[e]}).status,"RECONCILE_REQUIRED");
assert.equal(classifyHandoffRecovery({workspace:{workspaceId:"ws1",sessionId:"chat2",contextRevision:3,previousSessions:["chat1"]},entries:[e]}).status,"LEDGER_ACTIVATION_PENDING");
assert.equal(classifyHandoffRecovery({workspace:{workspaceId:"ws1",sessionId:"chat3",contextRevision:7},entries:[e]}).status,"BLOCKED");
const workspace={workspaceId:"ws1",sessionId:"chat1",contextRevision:2};
const activated={...e,status:"ACTIVATED",newSessionId:"chat2"};
assert.equal(classifyHandoffRecovery({workspace,entries:[activated]}).status,"READY");
const malformed=[[null],Array(1),[{...e,workspaceId:["ws1"]}],
 [{...e,capsuleHash:null}],[{...e,handoffId:""}],[{...e,contextRevision:"2"}],
 [{...activated,newSessionId:undefined}],[{...activated,newSessionId:"chat1"}],
 [{...e,status:"UNKNOWN"}],[e,{...e,handoffId:"h2"}],[e,{...activated,workspaceId:"ws2"}]];
for(const entries of malformed)
 assert.equal(classifyHandoffRecovery({workspace,entries}).status,"BLOCKED");
assert.equal(classifyHandoffRecovery({workspace:{...workspace,sessionId:"chat3",
 contextRevision:3,previousSessions:["chat1","chat2"]},entries:[e]}).status,"BLOCKED");
const root=await mkdtemp(join(tmpdir(),"lp-handoff-recovery-"));
try{
 const path=join(root,"ledger.json"),ledger=new HandoffLedger(path);
 assert.deepEqual((await ledger.read()).entries,[]);
 for(const entries of malformed){
  const stored=JSON.stringify({schemaVersion:1,entries});
  await writeFile(path,stored);
  await assert.rejects(()=>ledger.read(),/CORRUPT_HANDOFF_LEDGER/);
  await assert.rejects(()=>ledger.reserve({workspaceId:"ws1",oldSessionId:"chat1",
   contextRevision:2,capsuleHash:e.capsuleHash}),/CORRUPT_HANDOFF_LEDGER/);
  assert.equal(await readFile(path,"utf8"),stored);
 }
 await writeFile(path,JSON.stringify({schemaVersion:1,entries:[]}));
 const reserved=await ledger.reserve({workspaceId:"ws1",oldSessionId:"chat1",
  contextRevision:2,capsuleHash:e.capsuleHash});
 assert.equal(reserved.reserved,true);
 assert.equal((await ledger.activate({workspaceId:"ws1",handoffId:reserved.handoffId,
  newSessionId:"chat2",verified:true})).activated,true);
 assert.equal((await ledger.read()).entries[0].newSessionId,"chat2");
}finally{await rm(root,{recursive:true,force:true});}
console.log("Handoff restart recovery assertions authored, NOT_EXECUTED");
