// Read-only, deterministic preflight. No browser launch, credentials, AI calls or GitHub writes.
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {dirname,resolve} from "node:path";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const checks=[
 ["repository",["test:repository","test:permission","test:chat-goal-bridge","test:chat-goal-oauth","test:chat-goal-host-intent","test:goal-contract-guardian","test:workspace-goal-native","test:chat-plugin-native-preflight-source","test:script-entrypoints","test:chat-fixture","test:browser-extension-fixture","test:chat-send-candidate","test:chat-companion","test:helium-companion","test:desktop-source",
  "test:existing-chat-transport-gate","test:prompt-recovery-policy",
  "test:chat-bookmark-source","test:operator-continuation","test:fixture-mcp-bridge","test:native-window-fixture","test:native-fixture-source","test:fixture-extension-integrity","test:github-progress-scope","test:github-head-race","test:github-goal-review","test:github-goal-mcp","test:goal-review-scope-hardening","test:goal-review-reconciliation","test:structured-worker-feedback","test:trusted-goal-review","test:goal-review-real-storage","test:verified-goal-runtime","test:scoped-goal-evidence","test:verified-goal-runtime-github","test:native-goal-turn-receipt-source","test:codex-terminal-events","test:codex-terminal-wiring-source","test:goal-run-terminal-events","test:goal-run-process-transport","test:goal-run-scope-fingerprint","test:goal-run-pause","test:native-goal-pause-source","test:gateway-stage-verify"]],
 ["gateway",["test:gateway","test:protocol","test:desktop-browser-state","test:browser-action-outbox","test:prompt-outbox","test:prompt-supervisor","test:conversation-reply","test:prompt-budget-context","test:ten-workspace-outbox","test:mcp-client-setup","test:goal-admission","test:mcp-stdio-handshake","test:universal-agent-contract","test:universal-agent-runtime","test:universal-agent-adapters","test:universal-agent-file-backed","test:workspace-isolation","test:workspace-registry","test:workspace-browser","test:trusted-runtime","test:code-mode","test:code-mode-usage"]],
 // Retained scheduler/response seams have their own synthetic coverage.
 // They do not prove live chat transport or installed runtime behavior.
 ["scheduler",["test:workspace-health-scheduler","test:trusted-health-snapshot",
  "test:nonblocking-dispatch-planner","test:nonblocking-dispatch-coordinator",
  "test:adaptive-event-supervisor","test:trusted-adaptive-snapshot","test:adaptive-dispatch-integration",
  "test:scheduler-file-lease","test:durable-scheduler-cursor",
  "test:response-lifecycle","test:durable-evaluation-queue","test:durable-response-bridge",
  "test:durable-response-runtime","test:durable-progress-review","test:progress-response-integration"]],
 ["desktop",["test:work-admission","test:browser-address","test:browser-shortcuts","test:webview-status","test:view-coordinator","test:embedded-view-bridge","test:viewer-queue"]]
];
// A focused source-regression lane for normal development. Full validation
// stays unchanged and mandatory before any native acceptance claim.
// Do not infer an installed Windows PASS from this Node-only subset.
const targeted=process.argv.length===3 && process.argv[2]==="--targeted";
if(process.argv.length>2 && !targeted)
 throw Error("PREFLIGHT_MODE_INVALID");
const selectedChecks=targeted?[
 ["source",["test:repository","test:script-entrypoints","test:chat-companion",
  "test:goal-contract-guardian","test:workspace-goal-native",
  "test:prompt-supervisor","test:conversation-reply","test:prompt-budget-context",
  "test:operator-continuation","test:code-mode","test:code-mode-usage",
  "test:verified-goal-runtime",
  "test:mcp-stdio-handshake","test:gateway-stage-verify"]]
]:checks;
let failures=0;
function run(label,command,args,cwd=root){
 const result=spawnSync(command,args,{cwd,stdio:"inherit",shell:process.platform==="win32"});
 if(result.error){console.error(`[BLOCKED] ${label}: ${result.error.message}`);failures++;return;}
 if(result.status!==0){console.error(`[FAIL] ${label}: exit ${result.status??"unknown"}`);failures++;return;}
 console.log(`[PASS] ${label}`);
}
// Stop on the first failed owner, without running unrelated checks/builds.
for(const [scope,scripts] of selectedChecks){
 for(const script of scripts){
  run(`${scope}:${script}`,"npm",["run",script],scope==="desktop"?resolve(root,"apps/desktop"):root);
  if(failures)break;
 }
 if(failures)break;
}
if(!targeted&&failures===0){
 run("desktop:build","npm",["run","build"],resolve(root,"apps/desktop"));
 if(failures===0){
  const cargo=spawnSync("cargo",["--version"],{cwd:root,encoding:"utf8",shell:process.platform==="win32"});
  if(cargo.error||cargo.status!==0){
   console.error("[BLOCKED] Rust toolchain not available; native preflight incomplete");
   failures++;
  }else{
   for(const [label,args] of [
    ["rust:fmt",["fmt","--manifest-path","apps/desktop/src-tauri/Cargo.toml","--","--check"]],
    ["rust:check",["check","--manifest-path","apps/desktop/src-tauri/Cargo.toml"]],
    ["rust:test",["test","--manifest-path","apps/desktop/src-tauri/Cargo.toml"]]
   ]){
    run(label,"cargo",args);
    if(failures)break;
   }
  }
 }
}
// The focused lane is explicitly NOT an installed/native readiness verdict.
console.log(`${targeted?"Targeted Node source checks":"Local-test preflight"}: ${failures===0?"PASS":"BLOCKED/FAIL"} (${failures} issues). ${targeted?"Rust, Svelte and installed runtime NOT TESTED by this lane.":"Native runtime and Helium connectivity require separate manual verification."}`);
process.exitCode=failures?1:0;
