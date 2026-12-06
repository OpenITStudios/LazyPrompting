import assert from "node:assert/strict";
import {assessChatTransport} from "../src/transport/chat-session-capabilities.mjs";
import {ChatSessionHost} from "../src/transport/chat-session-host.mjs";
const capabilities=Object.fromEntries(["createSession","sendPrompt","observeResponse","lookupSession","verifySession","lookupDelivery"].map(x=>[x,true]));
const manifest={kind:"SUPPORTED_CHAT_SESSION_HOST",providerId:"host1",integrationId:"adapter1",
 approved:true,documented:true,unattendedUseApproved:true,supportsExistingConsumerChats:true,capabilities};
const attestation={trusted:true,providerId:"host1",integrationId:"adapter1",sessionBindingVerified:true,existingChatBindingVerified:true};
assert.equal(assessChatTransport({manifest,hostAttestation:attestation}).ready,true);
assert.equal(assessChatTransport({manifest:{...manifest,usesWebScraping:true},hostAttestation:attestation}).ready,false);
assert.equal(assessChatTransport({manifest:{...manifest,capabilities:{...capabilities,lookupSession:false}},hostAttestation:attestation}).ready,false);
const calls=[];
const callbacks=Object.fromEntries(Object.keys(capabilities).map(k=>[k,async args=>{
 calls.push({name:k,args});return {ok:true};
}]));
const host=new ChatSessionHost({manifest,attestation,callbacks});
assert.deepEqual(await host.sendPrompt({sessionId:"chat1",prompt:"Continue",idempotencyKey:"p1"}),{ok:true});
await assert.rejects(()=>host.sendPrompt({sessionId:"bad id",prompt:"Continue",idempotencyKey:"p1"}),/INVALID_CHAT_PROMPT/);
// The transport contract must reject coerced IDs and match the outbox's
// UTF-8 prompt limit before invoking any host callback.
const create={workspaceId:"workspace-01",oldSessionId:"chat1",handoffId:"h1",
 capsule:{workspaceId:"workspace-01",sessionId:"chat1"}};
const operations=[
 ["createSession",create,["workspaceId","oldSessionId","handoffId"],/INVALID_SESSION_CREATE_SCOPE/],
 ["sendPrompt",{sessionId:"chat1",prompt:"Continue",idempotencyKey:"p1"},["sessionId","idempotencyKey"],/INVALID_CHAT_PROMPT/],
 ["observeResponse",{sessionId:"chat1",responseHandle:"r1"},["sessionId","responseHandle"],/INVALID_RESPONSE_SCOPE/],
 ["lookupSession",create,["workspaceId","oldSessionId","handoffId"],/INVALID_SESSION_LOOKUP/],
 ["lookupDelivery",{sessionId:"chat1",idempotencyKey:"p1",hostIdentity:"host1"},["sessionId","idempotencyKey"],/INVALID_DELIVERY_LOOKUP_SCOPE/],
 ["verifySession",{sessionId:"chat1",workspaceId:"workspace-01"},["sessionId","workspaceId"],/INVALID_SESSION_VERIFICATION/],
];
for(const [method,args,fields,error] of operations){
 const count=calls.length;
 for(const field of fields){
  for(const value of [1,true,["chat1"],{toString:()=>"chat1"},null,"bad id"]){
   await assert.rejects(()=>host[method]({...args,[field]:value}),error);
  }
 }
 assert.equal(calls.length,count);
 assert.deepEqual(await host[method](args),{ok:true});
 assert.equal(calls.length,count+1);
}
for(const prompt of ["","   ","a".repeat(12001),"é".repeat(6001)]){
 const count=calls.length;
 await assert.rejects(()=>host.sendPrompt({sessionId:"chat1",prompt,idempotencyKey:"p1"}),/INVALID_CHAT_PROMPT/);
 await assert.rejects(()=>host.createSession({...create,bootstrapPrompt:prompt}),/INVALID_SESSION_CREATE_SCOPE/);
 assert.equal(calls.length,count);
}
for(const prompt of ["a".repeat(12000),"é".repeat(6000)]){
 await host.sendPrompt({sessionId:"chat1",prompt,idempotencyKey:"p1"});
 assert.equal(calls.at(-1).args.prompt,prompt);
 await host.createSession({...create,bootstrapPrompt:prompt});
 assert.equal(calls.at(-1).args.bootstrapPrompt,prompt);
}
console.log("Chat session host contract passed");
