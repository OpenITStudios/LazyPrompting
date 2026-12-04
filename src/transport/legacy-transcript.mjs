import { MAX_RESPONSE_TEXT } from '../prompt/response-observer.mjs';

const ID = /^[A-Za-z0-9:_-]{1,128}$/;
const WORKSPACE = /^workspace-(?:0[1-9]|10)$/;
const LEGACY_ID = /^[A-Za-z0-9_.-]{1,128}$/;
const RECEIPT = /^[a-f0-9]{64}$/;
const MAX_PAGE_TEXT = 1800;
// Legacy pages are capped at 1,800 UTF-16 units and can end one unit early.
const MAX_PAGES = Math.ceil(MAX_RESPONSE_TEXT / (MAX_PAGE_TEXT - 1));

// The caller supplies the new host's independently verified route in every
// envelope. Legacy page data alone cannot authorize or settle anything.
export async function readLegacyTranscript({ workspaceId, sessionId, runId, readPage } = {}) {
  const hold = reason => ({ status: 'RECONCILE_REQUIRED', reason });
  if (typeof workspaceId !== 'string' || !WORKSPACE.test(workspaceId) ||
      typeof sessionId !== 'string' || !ID.test(sessionId) ||
      typeof runId !== 'string' || !LEGACY_ID.test(runId) || typeof readPage !== 'function') {
    return hold('LEGACY_TRANSCRIPT_SCOPE_INVALID');
  }
  let offset = 0;
  let responseId;
  const parts = [];
  for (let index = 0; index < MAX_PAGES; index++) {
    let envelope;
    try {
      envelope = await readPage({ workspaceId, sessionId, runId, responseId, offset });
    } catch {
      return hold('LEGACY_TRANSCRIPT_READ_UNAVAILABLE');
    }
    if (envelope?.workspaceId !== workspaceId || envelope?.sessionId !== sessionId) {
      return hold('LEGACY_TRANSCRIPT_ROUTE_CHANGED');
    }
    const page = envelope.page;
    if (index === 0 && page?.answer === null &&
        (page.runId === runId || page.runId === undefined)) {
      return { status: 'WAITING', reason: 'LEGACY_RESPONSE_PENDING' };
    }
    if (page?.runId !== runId || typeof page.responseId !== 'string' || !LEGACY_ID.test(page.responseId) ||
        (responseId !== undefined && page.responseId !== responseId)) {
      return hold('LEGACY_TRANSCRIPT_IDENTITY_CHANGED');
    }
    if (page.saved === false || typeof page.answer !== 'string' || page.answer.length > MAX_PAGE_TEXT) {
      return hold('LEGACY_TRANSCRIPT_PAGE_INVALID');
    }
    const end = offset + page.answer.length;
    if (end > MAX_RESPONSE_TEXT) return hold('LEGACY_TRANSCRIPT_TOO_LARGE');
    responseId = page.responseId;
    parts.push(page.answer);
    if (page.nextOffset === null) {
      const text = parts.join('');
      if (typeof page.deliveryReceipt !== 'string' || !RECEIPT.test(page.deliveryReceipt) || !text.trim()) {
        return hold('LEGACY_TRANSCRIPT_FINAL_RECEIPT_REQUIRED');
      }
      return { status: 'CANDIDATE', workspaceId, sessionId, runId, responseId, text,
        deliveryReceipt: page.deliveryReceipt };
    }
    if (page.deliveryReceipt !== undefined || page.nextOffset !== end || end <= offset) {
      return hold('LEGACY_TRANSCRIPT_PAGE_INVALID');
    }
    offset = end;
  }
  return hold('LEGACY_TRANSCRIPT_TOO_LARGE');
}
