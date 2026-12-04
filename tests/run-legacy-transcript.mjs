import assert from 'node:assert/strict';
import { readLegacyTranscript } from '../src/transport/legacy-transcript.mjs';

const expected = { workspaceId: 'workspace-01', sessionId: 'chat-01', runId: 'run.01' };
const receipt = 'a'.repeat(64);
const page = { runId: expected.runId, responseId: 'answer.01', answer: 'Selesai.',
  nextOffset: null, deliveryReceipt: receipt };
const read = (changes = {}, route = expected) => readLegacyTranscript({
  ...expected, readPage: async () => ({ ...route, page: { ...page, ...changes } }),
});
assert.equal((await read()).status, 'CANDIDATE');
assert.equal((await read({ answer: null })).status, 'WAITING');
assert.equal((await read({ runId: 'old-run' })).reason, 'LEGACY_TRANSCRIPT_IDENTITY_CHANGED');
assert.equal((await read({}, { ...expected, sessionId: 'old-chat' })).reason, 'LEGACY_TRANSCRIPT_ROUTE_CHANGED');
assert.equal((await read({ deliveryReceipt: undefined })).reason, 'LEGACY_TRANSCRIPT_FINAL_RECEIPT_REQUIRED');
assert.equal((await read({ nextOffset: 1, deliveryReceipt: undefined })).reason, 'LEGACY_TRANSCRIPT_PAGE_INVALID');
assert.equal((await read({ saved: false })).reason, 'LEGACY_TRANSCRIPT_PAGE_INVALID');
assert.equal((await readLegacyTranscript({ ...expected, readPage: async () => { throw Error('Disconnected'); } })).reason,
  'LEGACY_TRANSCRIPT_READ_UNAVAILABLE');

const switches = await readLegacyTranscript({ ...expected, readPage: async ({ offset, responseId }) => {
  if (offset === 0) return { ...expected, page: { ...page, nextOffset: page.answer.length, deliveryReceipt: undefined } };
  assert.equal(responseId, page.responseId);
  return { ...expected, page: { ...page, responseId: 'wrong-answer' } };
} });
assert.equal(switches.reason, 'LEGACY_TRANSCRIPT_IDENTITY_CHANGED');

async function fakeRun(slot, text) {
  const scope = { workspaceId: 'workspace-' + String(slot).padStart(2, '0'), sessionId: 'chat-' + slot,
    runId: 'run-' + slot };
  const id = 'answer-' + slot;
  let pages = 0;
  const result = await readLegacyTranscript({ ...scope, readPage: async ({ responseId, offset }) => {
    pages++;
    assert.equal(responseId, offset === 0 ? undefined : id);
    let end = Math.min(offset + 1800, text.length);
    if (text.charCodeAt(end) >= 0xdc00 && text.charCodeAt(end) <= 0xdfff) end--;
    return { ...scope, page: { runId: scope.runId, responseId: id, answer: text.slice(offset, end),
      nextOffset: end < text.length ? end : null, ...(end === text.length ? { deliveryReceipt: receipt } : {}) } };
  } });
  return { scope, result, pages };
}

await Promise.all(Array.from({ length: 10 }, (_, index) => index + 1).map(async slot => {
  const text = 'x'.repeat(1799) + '🙂' + ' Balasan workspace ' + slot;
  const { scope, result, pages } = await fakeRun(slot, text);
  assert.deepEqual(result, { status: 'CANDIDATE', ...scope, responseId: 'answer-' + slot, text,
    deliveryReceipt: receipt });
  assert.equal(pages, 2);
}));
assert.equal((await fakeRun(1, 'x'.repeat(16000))).result.status, 'CANDIDATE');
assert.equal((await fakeRun(1, 'x'.repeat(16001))).result.reason, 'LEGACY_TRANSCRIPT_TOO_LARGE');
console.log('Legacy transcript shape verified for ten isolated synthetic workspaces');
