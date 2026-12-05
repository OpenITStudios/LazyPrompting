import assert from "node:assert/strict";
import {mkdtemp,rm,readFile,writeFile,utimes,stat} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DurableEvaluationQueue} from "../src/prompt/durable-evaluation-queue.mjs";
const dir=await mkdtemp(join(tmpdir(),"lazy-evaluation-"));
try{const q=new DurableEvaluationQueue(join(dir,"queue.json"));
 assert.equal((await q.enqueue({workspaceId:"w1",sessionId:"s1",responseId:"r1"})).enqueued,true);
 const path=join(dir,"queue.json");
 const original=await readFile(path,"utf8");
 await utimes(path,new Date("2001-01-01T00:00:00Z"),new Date("2001-01-01T00:00:00Z"));
 const stamp=(await stat(path)).mtimeMs;
 assert.deepEqual(await q.enqueue({workspaceId:"w1",sessionId:"s1",responseId:"r1"}),
  {enqueued:false,state:"PENDING"});
 assert.equal((await stat(path)).mtimeMs,stamp);
 assert.equal(await readFile(path,"utf8"),original);
 await assert.rejects(q.enqueue({workspaceId:"w1",sessionId:"s2",responseId:"r1"}),/EVALUATION_SESSION_MISMATCH/);
 assert.equal(await readFile(path,"utf8"),original);
 assert.equal((await q.pending()).length,1);
 await assert.rejects(q.complete({workspaceId:"w1",sessionId:"s1",responseId:"r1",verified:false}));
 await q.complete({workspaceId:"w1",sessionId:"s1",responseId:"r1",verified:true});
 assert.equal((await q.pending()).length,0);
 const completed=await readFile(path,"utf8");
 await utimes(path,new Date("2001-01-02T00:00:00Z"),new Date("2001-01-02T00:00:00Z"));
 const doneStamp=(await stat(path)).mtimeMs;
 assert.deepEqual(await q.complete({workspaceId:"w1",sessionId:"s1",responseId:"r1",verified:true}),{completed:true});
 assert.deepEqual(await q.enqueue({workspaceId:"w1",sessionId:"s1",responseId:"r1"}),{enqueued:false,state:"EVALUATED"});
 assert.equal((await stat(path)).mtimeMs,doneStamp);
 assert.equal(await readFile(path,"utf8"),completed);
 for(const invalid of [null,{workspaceId:"w1",sessionId:1,responseId:"r1",state:"PENDING"}]){
  await writeFile(path,JSON.stringify({schemaVersion:1,items:[invalid]}));
  await assert.rejects(q.read(),/CORRUPT_EVALUATION_QUEUE/);
 }
 const duplicate=JSON.parse(completed);
 duplicate.items.push({...duplicate.items[0],sessionId:"s2"});
 await writeFile(path,JSON.stringify(duplicate));
 await assert.rejects(q.read(),/CORRUPT_EVALUATION_QUEUE/);
 await writeFile(path,completed);
 assert.equal((await q.pending()).length,0);
}finally{await rm(dir,{recursive:true,force:true});}
console.log("Durable evaluation queue scenarios authored, NOT_EXECUTED");
