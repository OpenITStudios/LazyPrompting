import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const [baseArg, monitorArg, outputArg] = process.argv.slice(2);
if (!baseArg || !monitorArg || !outputArg) {
  throw new Error('Usage: node scripts/stage-extension-monitoring.mjs <1.9.70 folder> <Extension Only folder> <new output folder>');
}
const base = resolve(baseArg);
const monitor = resolve(monitorArg);
const output = resolve(outputArg);
const manifest = JSON.parse(await readFile(join(base, 'manifest.json'), 'utf8'));
const scripts = manifest.content_scripts?.find(entry => entry.js?.includes('content-script.js'))?.js;
if (manifest.name !== 'LazyPrompting Extension' || manifest.version !== '1.9.70' ||
    !['auto-retry.js', 'rollover.js', 'automation.js'].every(script => scripts?.includes(script))) {
  throw new Error('Expected the complete LazyPrompting 1.9.70 automation package.');
}

const files = ['companion/limit-notice.js', 'companion/status-resolver.js'];
const modules = await Promise.all(files.map(file => readFile(join(monitor, file), 'utf8')));
const readScript = async file => (await readFile(join(base, file), 'utf8')).replaceAll('\r\n', '\n');
function patch(source, original, updated) {
  if (source.split(original).length !== 2) throw new Error(`Unexpected extension layout at ${original}`);
  return source.replace(original, () => updated);
}
let content = await readScript('content-script.js');
const replace = (original, updated) => { content = patch(content, original, updated); };

replace('  let recoveryIssue = "";', `  let recoveryIssue = "";
  let pageNotice = null;
  let noticeDirty = true;
  const noticeSelector = '[role="alert"], [role="alertdialog"], [data-sonner-toast]';
  const touchesNotice = node => node.nodeType === Node.ELEMENT_NODE &&
    Boolean(node.closest(noticeSelector) || node.querySelector(noticeSelector));`);

replace('    const label = limitLabels[level] ?? "";', `    const advisory = globalThis.__lpCompanionStatusResolver.resolve({
      meterLimit: limitHit, responseError: Boolean(recoveryIssue), notice: pageNotice,
      tokens: currentMetrics?.total,
    });
    const advisoryOnly = level === 'normal' && advisory.id !== 'none';
    const displayLevel = advisoryOnly ? (advisory.id === 'error' ? 'issue' : 'soon') : level;
    const label = advisoryOnly ? advisory.label : limitLabels[level] ?? '';
    limitBadge.title = advisory.title;`);
replace('    if (limitBadge.dataset.level !== level) {\n      limitText.textContent = label;\n      limitBadge.replaceChildren(...(level ? [limitIcons[level], limitText] : [limitText]));\n    }\n    limitBadge.dataset.level = level;', `    if (limitBadge.dataset.level !== displayLevel || limitText.textContent !== label) {
      limitText.textContent = label;
      limitBadge.replaceChildren(limitIcons[displayLevel], limitText);
      limitBadge.dataset.level = displayLevel;
    }`);
replace('    statusTooltip.caption.textContent = recoveryIssue || "This tab · error responses detected, including repeat failures.";',
  '    statusTooltip.caption.textContent = recoveryIssue || advisory.title || "This tab · error responses detected, including repeat failures.";');
replace('    conversationId = id;\n    blankConversation = blank;', `    conversationId = id;
    blankConversation = blank;
    pageNotice = null;
    noticeDirty = true;
    scheduleMount();`);
replace("        if (meter.contains(target) || target.closest?.('#cgum-queue-root')) continue;", `        if (meter.contains(target) || target.closest?.('#cgum-queue-root')) continue;
        if (!noticeDirty && (target.closest?.(noticeSelector) ||
            [...addedNodes, ...removedNodes].some(touchesNotice))) {
          noticeDirty = true;
          relevant = true;
        }`);
replace('      framePending = false;\n      mount();', `      framePending = false;
      mount();
      if (!noticeDirty) return;
      noticeDirty = false;
      const nextNotice = globalThis.__lpCompanionLimit.observe(document)?.status ?? null;
      if (nextNotice !== pageNotice) {
        pageNotice = nextNotice;
        render();
      }`);
replace('  window.addEventListener("pageshow", event => {\n    scheduleMount();',
  '  window.addEventListener("pageshow", event => {\n    noticeDirty = true;\n    scheduleMount();');

let retry = await readScript('auto-retry.js');
retry = patch(retry, '      if (now >= pending.deadline) return;',
  '      if (now < pending.next || now >= pending.deadline) return;');
retry = patch(retry, "  document.addEventListener('click', event => {\n    if (!event.target.closest?.(stopSelector)) return;", `  document.addEventListener('click', event => {
    const pending = session;
    const clicked = event.target.closest?.('button');
    if (event.isTrusted && pending && clicked && clicked === retryAction(pending.prompt)) {
      // The native manual Retry already handles this failure. Move the next automatic attempt.
      const now = Date.now();
      pending.next = now + (now - pending.started < 60000 ? 15000 : 30000);
      scheduleAttempt();
    }
    if (!event.target.closest?.(stopSelector)) return;`);

const entry = scripts.indexOf('content-script.js');
scripts.splice(entry, 0, ...files);
manifest.version = '1.9.71';

await mkdir(output);
await cp(base, output, { recursive: true });
await mkdir(join(output, 'companion'), { recursive: true });
await Promise.all(files.map((file, index) => writeFile(join(output, file), modules[index])));
await writeFile(join(output, 'content-script.js'), content);
await writeFile(join(output, 'auto-retry.js'), retry);
await writeFile(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`LazyPrompting ${manifest.version} staged at ${output}`);
