import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {readFileSync} from "node:fs";
import {parse} from "acorn";
import {collectGatewayImports} from "../scripts/gateway-import-graph.mjs";
import {CapabilityRouter} from "../src/gateway/capability-router.mjs";
import {listCapabilities,searchCapabilities} from "../src/gateway/capability-registry.mjs";

// Deferred modules must remain discoverable by the existing production packager.
const gatewaySource=readFileSync(new URL("../src/gateway/mcp-gateway.mjs",import.meta.url),"utf8");
const gatewayAst=parse(gatewaySource,{ecmaVersion:"latest",sourceType:"module"});
const eagerImports=gatewayAst.body.filter(node=>node.type==="ImportDeclaration").map(node=>node.source.value);
const packagedImports=collectGatewayImports(gatewaySource);
for(const path of ["../transport/desktop-codex-runtime.mjs","../transport/goal-codex-runner.mjs"]){
 assert.ok(!eagerImports.includes(path),"Codex module must not load at gateway startup: "+path);
 assert.ok(packagedImports.includes(path),"Codex module must remain in staged resource closure: "+path);
}

const gateway=new CapabilityRouter();
assert.equal(listCapabilities().length,8);
assert.equal(gateway.describe("chat_goal.progress_review").structuredContent.readiness,"DISABLED");
assert.equal((await gateway.invoke("chat_goal.progress_review",{workspaceId:"workspace-01"})).code,"CAPABILITY_DISABLED");
assert.equal(gateway.status().structuredContent.dispatch,"DISABLED");
assert.equal(gateway.search("supervisor").structuredContent.results.length,2);
assert.equal(gateway.describe("supervisor.evaluate").structuredContent.readiness,"AVAILABLE");
assert.equal(gateway.status().structuredContent.backends.browser,"DISABLED");
for (const name of ["lightpanda.open","lightpanda.snapshot","lightpanda.review","lightpanda.close","browser.open","browser.snapshot","browser.close"]) {
 assert.equal(gateway.describe(name).code,"UNKNOWN_CAPABILITY");
 assert.equal((await gateway.invoke(name,{})).code,"UNKNOWN_CAPABILITY");
}
assert.equal(gateway.search("lightpanda").structuredContent.results.length,0);
assert.equal(gateway.describe("unknown").code,"UNKNOWN_CAPABILITY");
assert.equal((await gateway.invoke("browser.open",{url:"https://example.com"})).code,"UNKNOWN_CAPABILITY");
assert.equal((await gateway.invoke("supervisor.status")).status,"OK");
assert.equal((await gateway.invoke("supervisor.evaluate",{input:{}})).status,"OK");
assert.equal((await gateway.invoke("supervisor.status",{unexpected:true})).code,"INVALID_ARGUMENTS");
assert.equal(searchCapabilities("browser",{enabled:new Set(["gateway"])}).length,0);
const standalone=spawnSync(process.execPath,[
 fileURLToPath(new URL("../src/gateway/mcp-gateway.mjs",import.meta.url))
],{input:[
 JSON.stringify({jsonrpc:"2.0",id:1,method:"lazyprompting/codex",params:{action:"dispatch"}}),
 JSON.stringify({jsonrpc:"2.0",id:2,method:"lazyprompting/chatPluginIntent",
  params:{action:"reserve",dataDir:"/tmp",payload:{workspaceId:"workspace-01"}}}),
 JSON.stringify({jsonrpc:"2.0",id:3,method:"lazyprompting/codex",params:{action:"goalRun"}}),
 JSON.stringify({jsonrpc:"2.0",id:4,method:"initialize",params:{protocolVersion:"2025-03-26",capabilities:{},clientInfo:{name:"test",version:"1"}}}),
 JSON.stringify({jsonrpc:"2.0",id:5,method:"tools/list"}),
 JSON.stringify({jsonrpc:"2.0",id:6,method:"ping"}),
 ...["supervisor_status","supervisor_evaluate","checkpoint_read","browser_open","bind_probe"].map((name,i)=>
  JSON.stringify({jsonrpc:"2.0",id:7+i,method:"tools/call",params:{name,arguments:{}}})),
].join("\n")+"\n",
 encoding:"utf8",timeout:5000,env:{...process.env,LAZY_NATIVE_BOOTSTRAP:"",LAZY_BROWSER_ORIGINS:"https://example.com"}});
assert.equal(standalone.status,0,standalone.stderr);
const replies=standalone.stdout.trim().split("\n").map(line=>JSON.parse(line));
assert.equal(replies.length,11);
for(const reply of replies.slice(0,3))assert.equal(reply.error.code,-32601);
assert.equal(replies[3].result.protocolVersion,"2025-03-26");
assert.deepEqual(replies[4].result.tools.map(tool=>tool.name),
 ["status","search_capabilities","describe_capability","invoke_capability"]);
assert.deepEqual(replies[5].result,{});
for(const reply of replies.slice(6))assert.equal(reply.error.code,-32602);

console.log("Gateway contract passed, including standalone private RPC denial");
