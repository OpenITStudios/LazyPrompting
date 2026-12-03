/* Single production Helium manifest contract, authored not run. */
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {heliumManifest} from "../scripts/package-helium-companion.mjs";
const read=async path=>readFile(new URL("../"+path,import.meta.url),"utf8");
const canonical="apps/desktop/browser-extension/chatgpt-composer/";
const source=JSON.parse(await read(canonical+"manifest.json"));
const helium=heliumManifest(source);
assert.deepEqual(helium,source);
for(const mutate of [
 m=>m.name="Other extension",
 m=>m.content_scripts[0].matches.push("http://127.0.0.1/*"),
 m=>m.content_scripts[0].js.push("../content-script.js"),
 m=>m.content_scripts[0].js.push(m.content_scripts[0].js[0]),
 m=>m.content_scripts[0].all_frames=true,
 m=>m.externally_connectable={matches:["https://chatgpt.com/*"]}
]){
 const candidate=structuredClone(source);mutate(candidate);
 assert.throws(()=>heliumManifest(candidate),/HELIUM_CANONICAL_MANIFEST_REQUIRED/);
}
assert.equal(helium.name,"LazyPrompting Companion");
assert.deepEqual(helium.permissions,[]);
assert.deepEqual(helium.host_permissions,["https://chatgpt.com/*"]);
assert.equal(helium.action,undefined);
assert.equal(helium.options_page,undefined);
assert.equal(helium.background,undefined);
assert.deepEqual(helium.content_scripts[0].js,[
 "companion/core.js",
 "companion/history-visibility.js",
 "companion/limit-notice.js",
 "companion/usage-meter-signal.js",
 "companion/new-chat.js",
 "companion/status-resolver.js",
 "companion/toolbar.js"
]);
assert.deepEqual(helium.content_scripts[0].css,["companion/toolbar.css"]);
for(const asset of [...helium.content_scripts[0].js,...helium.content_scripts[0].css]){
 const body=await read(canonical+asset);
 assert.ok(body.length>50,"missing shared file "+asset);
}
const packageSource=await read("scripts/package-helium-companion.mjs");
assert.ok(packageSource.includes("return input;"));
assert.ok(packageSource.includes("manifest.content_scripts[0].js"));
assert.ok(!packageSource.includes("compact-controller.js"));
assert.ok(!packageSource.includes("standalone-meter.js"));
const toolbar=await read(canonical+"companion/toolbar.js");
const visible=await read(canonical+"companion/history-visibility.js");
assert.ok(toolbar.includes('button("",newChat,"New Chat")'));
assert.ok(toolbar.includes("appIcon()"));
assert.ok(toolbar.includes("chatMetric,statusSpacer,status,newButton"));
assert.ok(toolbar.includes('C.mutationKind(records)'));
assert.ok((await read(canonical+"companion/new-chat.js")).includes('resultFor:()=>null'));

assert.ok(toolbar.includes("const chatId=current;"));
assert.ok(toolbar.includes("R.begin(chatId)"));
assert.ok(toolbar.includes("!event?.isTrusted"));
const rollover=await read(canonical+"companion/new-chat.js");
assert.ok(rollover.includes('globalThis.location.assign("https://chatgpt.com/")'));
for(const forbidden of ["delete-conversation-confirm-button","delete-chat-menu-item",
 "DELETE_ATTEMPTED","requestDelete(","sessionStorage","chrome.storage","backend-api"])
 assert.ok(!rollover.includes(forbidden),"Helium New Chat cannot perform "+forbidden);
assert.ok(toolbar.includes("Previous chat stays"));
const toolbarCss=await read(canonical+"companion/toolbar.css");
assert.ok(toolbarCss.includes(".lp-new-chat"));
assert.ok(toolbarCss.includes(".lp-metric"));
assert.ok(toolbarCss.includes(".lp-brand svg"));
assert.ok(!toolbarCss.includes(".lp-settings-icon"));

const statusSource=await read(canonical+"companion/status-resolver.js");
assert.ok(statusSource.includes('status("possible-usage","Possible limit"'));
assert.ok(!statusSource.includes("meterLimit"));
assert.ok(toolbar.includes("__lpCompanionContext"));
assert.ok(!toolbarCss.includes("chatgpt-usage-overlay"));
assert.ok(statusSource.includes('status("error","Error","error"'));
assert.ok(toolbar.includes("P.resolve({"));
assert.ok(toolbar.includes("bar.dataset.statusKind=chosen.id"));
assert.ok(!toolbar.includes("window.postMessage("));
assert.ok(toolbar.includes("control.click()"));
const notice=await read(canonical+"companion/limit-notice.js");
assert.ok(notice.includes("observeLatestError,isGenerating,retryControl"));
assert.ok(!visible.includes("Show earlier messages"));
assert.ok(!toolbar.includes("Bookmark"));
console.log("Helium packages one canonical Companion (source-only assertion).");

