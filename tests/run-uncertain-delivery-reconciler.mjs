import assert from "node:assert/strict";
import {UncertainDeliveryReconciler} from "../src/prompt/uncertain-delivery-reconciler.mjs";
let state="RESERVED",lookups=0,acks=0;
const outbox={pending:async()=>[{workspaceId:"w",sessionId:"s",promptId:"p",state,
 ...(state==="ACKNOWLEDGED"?{responseHandle:"h"}:{})}],
 ack:async()=>{acks++;state="ACKNOWLEDGED";return {acknowledged:true};}};
const make=lookupDelivery=>new UncertainDeliveryReconciler({outbox,verifySession:async()=>true,lookupDelivery});
const unknown=await make(async()=>({trusted:true,sessionId:"s",idempotencyKey:"p",status:"NOT_FOUND"})).inspect({workspaceId:"w",sessionId:"s"});
assert.equal(unknown.status,"RECONCILE_REQUIRED");assert.equal(acks,0);
let sessionAuthorized=true;
const revoked=await new UncertainDeliveryReconciler({
 outbox,verifySession:async()=>sessionAuthorized,
 lookupDelivery:async()=>{
  sessionAuthorized=false;
  return {trusted:true,sessionId:"s",idempotencyKey:"p",status:"ACCEPTED",responseHandle:"h"};
 }
}).inspect({workspaceId:"w",sessionId:"s"});
assert.equal(revoked.reason,"SESSION_UNVERIFIED");
assert.equal(acks,0);
const accepted=await make(async()=>{lookups++;return {trusted:true,sessionId:"s",idempotencyKey:"p",status:"ACCEPTED",responseHandle:"h"};}).inspect({workspaceId:"w",sessionId:"s"});
assert.equal(accepted.status,"ACKNOWLEDGED");assert.equal(acks,1);assert.equal(lookups,1);

const scope={workspaceId:"w",sessionId:"s"};
const ackRow={...scope,promptId:"p",state:"ACKNOWLEDGED",responseHandle:"h"};
const reservedRow={...scope,promptId:"p",state:"RESERVED"};
let unexpectedLookup=0,unexpectedAck=0;
const fixture=(pending,verifySession=async()=>true,lookupDelivery=async()=>{
 unexpectedLookup++;throw Error("unexpected lookup");
})=>new UncertainDeliveryReconciler({
 outbox:{pending,ack:async()=>{unexpectedAck++;}},
 verifySession,lookupDelivery
});
for(const row of [ackRow,reservedRow]){
 let authorized=true;
 const denied=await fixture(async()=>{authorized=false;return [row];},
  async()=>authorized).inspect(scope);
 assert.equal(denied.reason,"SESSION_UNVERIFIED");
}
for(const rows of [null,[null],[{...ackRow,workspaceId:"other"}],
 [{...ackRow,promptId:["p"]}],[{...ackRow,responseHandle:["h"]}],
 [{...reservedRow,promptId:""}]]){
 const denied=await fixture(async()=>rows).inspect(scope);
 assert.equal(denied.status,"BLOCKED");
}
for(const invalid of [{workspaceId:["w"],sessionId:"s"},{workspaceId:"w",sessionId:1}]){
 const denied=await fixture(async()=>{throw Error("unexpected read");}).inspect(invalid);
 assert.equal(denied.reason,"INVALID_IDENTITY");
}
assert.equal((await fixture(async()=>[ackRow]).inspect(scope)).status,"ACKNOWLEDGED");
const invalidHandle=await fixture(async()=>[reservedRow],async()=>true,
 async()=>({trusted:true,sessionId:"s",idempotencyKey:"p",status:"ACCEPTED",responseHandle:["h"]})).inspect(scope);
assert.equal(invalidHandle.status,"RECONCILE_REQUIRED");
assert.equal(unexpectedLookup,0);assert.equal(unexpectedAck,0);
const unknownAck=await new UncertainDeliveryReconciler({
 outbox:{pending:async()=>[reservedRow],ack:async()=>undefined},
 verifySession:async()=>true,
 lookupDelivery:async()=>({trusted:true,sessionId:"s",idempotencyKey:"p",status:"ACCEPTED",responseHandle:"h"})
}).inspect(scope);
assert.equal(unknownAck.reason,"ACK_PERSISTENCE_UNKNOWN");
console.log("Uncertain delivery reconciliation passed with an injected host.");
