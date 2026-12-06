import assert from "node:assert/strict";
import {mkdtemp,mkdir,rm,readFile,readdir,stat} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DurableSchedulerCursor} from "../src/prompt/durable-scheduler-cursor.mjs";
import {writeStateFile} from "../src/runtime/publish-state-file.mjs";
const dir=await mkdtemp(join(tmpdir(),"lazy-cursor-"));
try{
 const cursor=new DurableSchedulerCursor(join(dir,"cursor.json"));
 assert.equal(await cursor.read(),0);
 assert.equal(await cursor.save({expectedCursor:0,nextCursor:1}),1);
 assert.equal(await cursor.read(),1);
 await assert.rejects(cursor.save({expectedCursor:0,nextCursor:1}),/STALE_SCHEDULER_CURSOR/);
 const path=join(dir,"cursor.json");
 assert.equal(await readFile(path,"utf8"),'{"schemaVersion":1,"cursor":1}\n');
 assert.equal((await readdir(dir)).some(name=>name.endsWith(".tmp")),false);
 // A failed publication must not remove an existing destination or
 // leave an owned temporary file behind. No retry or lock recovery.
 const blocked=join(dir,"blocked");
 await mkdir(blocked);
 await assert.rejects(writeStateFile(blocked,'{"state":"test"}\n'));
 assert.equal((await stat(blocked)).isDirectory(),true);
 assert.equal((await readdir(dir)).some(name=>name.endsWith(".tmp")),false);
 assert.equal(await cursor.read(),1);
}finally{await rm(dir,{recursive:true,force:true});}
console.log("Durable cursor source scenarios authored, NOT_EXECUTED");
