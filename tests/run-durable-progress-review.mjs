import assert from "node:assert/strict";
import {mkdtemp,rm,readFile,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DurableProgressReview} from "../src/prompt/durable-progress-review.mjs";
const dir=await mkdtemp(join(tmpdir(),"lazy-progress-"));
try{
 const store=new DurableProgressReview(join(dir,"progress.json"));
 for(let i=1;i<=3;i++)assert.equal((await store.record({workspaceId:"w",sessionId:"s",responseId:"r"+i,verified:true,progressMade:false})).noProgressCycles,i);
 assert.equal((await store.record({workspaceId:"w",sessionId:"s",responseId:"r3",verified:true,progressMade:false})).duplicate,true);
 assert.equal((await store.snapshot())[0].noProgressCycles,3);
 const saturated=await readFile(join(dir,"progress.json"),"utf8");
 await assert.rejects(store.record({workspaceId:"w",sessionId:"s",responseId:"r3",verified:true,progressMade:true}),/PROGRESS_REPLAY_CONFLICT/);
 assert.equal(await readFile(join(dir,"progress.json"),"utf8"),saturated);
 await assert.rejects(store.record({workspaceId:"w",sessionId:"s",responseId:"r4",verified:false,progressMade:true}));
 assert.equal((await store.record({workspaceId:"w",sessionId:"s",responseId:"r4",verified:true,progressMade:true})).noProgressCycles,0);
 const reset=await readFile(join(dir,"progress.json"),"utf8");
 assert.equal((await store.record({workspaceId:"w",sessionId:"s",responseId:"r4",verified:true,progressMade:true})).duplicate,true);
 await assert.rejects(store.record({workspaceId:"w",sessionId:"s",responseId:"r4",verified:true,progressMade:false}),/PROGRESS_REPLAY_CONFLICT/);
 assert.equal(await readFile(join(dir,"progress.json"),"utf8"),reset);
 await assert.rejects(store.record({workspaceId:["w"],sessionId:"s",responseId:"r5",verified:true,progressMade:false}),/UNVERIFIED_PROGRESS_EVENT/);
 const path=join(dir,"progress.json"),original=await readFile(path,"utf8"),row=JSON.parse(original).items[0];
 for(const items of [[null],[{...row,workspaceId:["w"]}],[row,{...row,sessionId:"other"}]]){
  await writeFile(path,JSON.stringify({schemaVersion:1,items}));
  await assert.rejects(store.snapshot(),/CORRUPT_PROGRESS_REVIEW/);
 }
 await writeFile(path,original);
}finally{await rm(dir,{recursive:true,force:true});}
console.log("Durable progress review scenarios authored, NOT_EXECUTED");
