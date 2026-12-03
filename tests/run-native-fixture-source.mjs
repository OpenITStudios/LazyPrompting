import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const native='apps/desktop/src-tauri/src/';
const read=p=>readFileSync(resolve(root,p),'utf8');
const main=read(native+'main.rs');
const catalog=read(native+'mcp_capabilities.rs');
const facade=read(native+'mcp_stdio_host.rs');
const pipe=read(native+'browser_mcp_pipe.rs');
// Verify retirement without deleting the independent offline regression fixture.
assert.equal(existsSync(resolve(root,native+'chat_fixture_native.rs')),false);
for(const source of [main,catalog,facade,pipe]){
 assert.ok(!source.includes('chat_fixture_native::'));
 assert.ok(!source.includes('FixtureChatState'));
 assert.ok(!source.includes('include_str!("chat_fixture_send.js")'));
}
assert.ok(!main.includes('mod chat_fixture_native;'));
for(const name of ['workspace_chat.fixture_send','workspace_chat.fixture_status']){
 assert.ok(!catalog.includes(name));
}
assert.ok(!facade.includes('strip_prefix("workspace_chat.fixture_")'));
assert.match(pipe,/else if value\.get\("fixtureAction"\)\.is_some\(\) \{\s*Err\("HELIUM_LEGACY_FIXTURE_UNAVAILABLE"\.into\(\)\)/);
const manifest=JSON.parse(read('apps/desktop/browser-extension/manifest.json'));
assert.deepEqual(manifest.host_permissions,['http://127.0.0.1/*']);
assert.deepEqual(manifest.content_scripts[0].matches,['http://127.0.0.1/*']);
assert.ok(existsSync(resolve(root,native+'chat_fixture_send.js')));
const embedded=read(native+'embedded_webview.rs');
assert.ok(!embedded.includes('verify_fixture_extension_assets'));
assert.ok(!embedded.includes('workspace_profile_leaf'));
assert.ok(!embedded.includes('"fixture-debug"'));
assert.ok(embedded.includes('.join("browser-01")'));
assert.ok(embedded.includes('if operator_composer_enabled {'));
assert.ok(embedded.indexOf('reject_retired_fixture_config()?;') < embedded.indexOf('.join("browser-01")'));
assert.match(embedded,/fn reject_retired_fixture_config\(\)[\s\S]*?LAZY_FIXTURE_BRIDGE_ENABLE[\s\S]*?LAZY_FIXTURE_EXTENSION_DIR[\s\S]*?HELIUM_LEGACY_FIXTURE_UNAVAILABLE/);
console.log('Native fixture retirement source assertions complete (not a Rust or browser runtime test).');
