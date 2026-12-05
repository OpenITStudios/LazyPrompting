import assert from "node:assert/strict";
import {mkdtemp,rm,readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {WorkspaceRegistry} from "../src/runtime/workspace-registry.mjs";
const dir=await mkdtemp(join(tmpdir(),"lazy-workspaces-"));
try{
 const store=new WorkspaceRegistry(join(dir,"registry.json"));
 const w={workspaceId:"ws1",sessionId:"chat1",taskIds:["t1"],status:"READY",
  repository:"OpenITStudios/LazyPrompting",branch:"Local",headSha:"a".repeat(40),contextRevision:1};
 assert.equal((await store.register(0,w)).ok,true);
 assert.equal((await store.register(0,{...w,workspaceId:"ws2",sessionId:"chat2"})).reason,"STALE_REGISTRY_VERSION");
 await assert.rejects(()=>store.register(1,{...w,workspaceId:"ws2"}),/WORKSPACE_IDENTITY_CONFLICT/);
 assert.equal((await store.setStatus(1,"ws1","PAUSED")).ok,true);
 assert.equal((await store.read()).workspaces[0].status,"PAUSED");

 const publicRepo="OpenITStudios/AnotherPublicRepo", publicBranch="Local";
 const headSha="b".repeat(40);
 const admission={trusted:true,source:"NATIVE_HOST",operation:"REGISTER_PUBLIC_SOURCE",
  workspaceId:"workspace-02",sessionId:"chat2",repository:publicRepo,branch:publicBranch};
 const readHead=async()=>({repository:publicRepo,branch:publicBranch,
  headSha,proof:"SOURCE_HEAD_VERIFIED"});
 const callback=async()=>admission;
 const registration=await store.registerVerifiedPublicSource({expectedVersion:2,
  workspaceId:"workspace-02",sessionId:"chat2",repository:publicRepo,
  branch:publicBranch,authorize:callback,readHead});
 assert.equal(registration.ok,true);
 const saved=await store.read();
 assert.equal(saved.workspaces[1].repository,publicRepo);
 assert.equal(saved.workspaces[1].headSha,headSha);
 assert.equal(saved.workspaces[1].status,"PAUSED");
 assert.equal(saved.workspaces[1].contextRevision,0);
 assert.equal((await store.registerVerifiedPublicSource({expectedVersion:3,
  workspaceId:"workspace-03",sessionId:"chat3",
  repository:"OpenITStudios/ThirdRepo",branch:"Local",readHead,
  authorize:async()=>({...admission,workspaceId:"workspace-03",sessionId:"chat3",
    repository:"OpenITStudios/ThirdRepo"})})).reason,"PUBLIC_SOURCE_HEAD_UNVERIFIED");
 await assert.rejects(()=>store.registerVerifiedPublicSource({expectedVersion:3,
  workspaceId:"workspace-03",sessionId:"chat3",
  repository:publicRepo,branch:publicBranch,readHead,
  authorize:async()=>({...admission,workspaceId:"workspace-03",sessionId:"chat3"})}),
  /PUBLIC_SOURCE_WORKSPACE_CONFLICT/);
 assert.equal((await store.read()).version,3);
 await assert.rejects(()=>store.registerVerifiedPublicSource({expectedVersion:3,
  workspaceId:"workspace-04",sessionId:"chat4",repository:"Bad Repo",branch:"Local",
  readHead,authorize:callback}),/INVALID_PUBLIC_SOURCE_BINDING/);
 const denied=await store.registerVerifiedPublicSource({expectedVersion:3,
  workspaceId:"workspace-05",sessionId:"chat5",repository:"OpenITStudios/FourthRepo",
  branch:"Local",readHead,authorize:async()=>({trusted:true})});
 assert.equal(denied.reason,"NATIVE_SOURCE_BINDING_AUTH_REQUIRED");

 const readBinding=await store.readSourceBinding({workspaceId:"workspace-02",sessionId:"chat2"});
 assert.equal(readBinding.status,"SOURCE_BOUND");
 assert.equal(readBinding.headSha,headSha);
 assert.equal(readBinding.repository,publicRepo);
 assert.equal(readBinding.workspaceStatus,"PAUSED");
 assert.equal(readBinding.nextPromptAllowed,false);
 assert.equal(readBinding.qa,"NOT_EXECUTED");
 assert.equal((await store.readSourceBinding({workspaceId:"workspace-02",sessionId:"wrong"})).status,"BLOCKED");
 assert.equal((await store.readSourceBinding({workspaceId:"workspace-11",sessionId:"chat2"})).status,"BLOCKED");
 const duplicate={...w,workspaceId:"other",sessionId:"other-chat",
  repository:"openitstudios/lazyprompting"};
 await assert.rejects(()=>store.register(3,duplicate),/WORKSPACE_IDENTITY_CONFLICT/);
 assert.equal((await store.read()).version,3);

 // The same collection invariants apply to reads and proposed transitions.
 const registryPath=join(dir,"registry.json");
 const baseline=await readFile(registryPath,"utf8");
 const canonical=JSON.parse(baseline);
 const invalidCollections=[
  ws=>{ws[1].workspaceId=ws[0].workspaceId;},
  ws=>{ws[1].sessionId=ws[0].sessionId;},
  ws=>{ws[1].repository=ws[0].repository.toUpperCase();},
  ws=>{ws[1].taskIds=[ws[0].taskIds[0]];},
  ws=>{ws[0].taskIds.push(ws[0].taskIds[0]);},
  ws=>{ws[1].status="UNKNOWN";},
  ws=>{while(ws.length<11)ws.push({...ws[0],workspaceId:"w"+ws.length,
   sessionId:"s"+ws.length,repository:"owner/repo"+ws.length,taskIds:[]});}
 ];
 for(const corrupt of invalidCollections){
  await assert.rejects(()=>store.mutate(3,next=>{
   corrupt(next.workspaces);next.version++;return next;
  }),/INVALID_REGISTRY_TRANSITION/);
  assert.equal(await readFile(registryPath,"utf8"),baseline);
  const invalid=structuredClone(canonical);
  corrupt(invalid.workspaces);
  await writeFile(registryPath,JSON.stringify(invalid));
  await assert.rejects(()=>store.read(),/CORRUPT_WORKSPACE_REGISTRY/);
  await writeFile(registryPath,baseline);
 }
 // A hole in a proposed task array must never become a persisted null.
 await assert.rejects(()=>store.mutate(3,next=>{
  next.workspaces[0].taskIds.length++;
  next.version++;return next;
 }),/INVALID_REGISTRY_TRANSITION/);
 assert.equal(await readFile(registryPath,"utf8"),baseline);
 // Multiple local Codex workspaces have no repository identity to collide.
 const localRegistry=new WorkspaceRegistry(join(dir,"local.json"));
 for(let i=0;i<10;i++){
  assert.equal((await localRegistry.register(i,{
   kind:"localCodex",workspaceId:"local-"+i,sessionId:"session-"+i,
   cwd:dir,taskIds:["task-"+i],status:"READY",contextRevision:0
  })).ok,true);
 }
 assert.equal((await localRegistry.read()).workspaces.length,10);
}finally{await rm(dir,{recursive:true,force:true});}
console.log("Workspace registry assertions authored, NOT_EXECUTED");
