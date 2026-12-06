// Explicit, main-window-only recovery bookmark. No chat service content, cookies,
// session extraction, automated sends, approvals or verified response receipts.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, OpenOptions},
    io::{Read, Write},
    os::windows::ffi::OsStrExt,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{Manager, Url};
use windows_sys::Win32::Storage::FileSystem::{
    MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
};

static LOCK: Mutex<()> = Mutex::new(());

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Bookmark {
    schema_version: u8,
    workspace_id: String,
    chat_url: String,
    // Retain confirmed-full chat digests across an explicit new-chat bookmark.
    // These are local operator reports, never authenticated chat service status.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    full_chat_digests: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    estimated_tokens: Option<u32>,
    // Only an explicit operator rollover can replace this bound chat.
    #[serde(default)]
    rollover_prepared: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    cleanup_candidate: Option<CleanupCandidate>,
}

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CleanupCandidate {
    previous_chat_url: String,
    replacement_chat_url: String,
    // OS-reviewed old/new pair, not authenticated GitHub or chat service proof.
    #[serde(default)]
    reviewed_for_manual_delete: bool,
}

fn chat_url(url: &Url) -> Option<String> {
    if url.scheme() != "https"
        || url.host_str() != Some("chatgpt.com")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return None;
    }
    let parts: Vec<_> = url.path().split('/').collect();
    if parts.len() != 3 || parts[0] != "" || parts[1] != "c" {
        return None;
    }
    let id = parts[2];
    if id.len() != 36
        || !id.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
    {
        return None;
    }
    Some(url.as_str().to_owned())
}

// An exact saved ordinary conversation and a current browser URL must
// agree before a one-shot operator send. URL matching is not evidence
// of account authentication, delivery or a chat response.
fn bound_chat_url_at(root: &Path, workspace: &str, actual: &Url) -> Result<String, String> {
    let observed = chat_url(actual).ok_or_else(|| "OPERATOR_EXISTING_CHAT_REQUIRED".to_owned())?;
    let saved =
        read_at(root, workspace)?.ok_or_else(|| "OPERATOR_SAVE_CHAT_BOOKMARK_FIRST".to_owned())?;
    if saved != observed {
        return Err("OPERATOR_CHAT_BOOKMARK_MISMATCH".into());
    }
    Ok(saved)
}

pub(crate) fn verify_operator_chat_target(
    app: &tauri::AppHandle,
    workspace: &str,
    actual: &Url,
) -> Result<String, String> {
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "BOOKMARK_DATA_DIR_UNAVAILABLE")?
        .join("chat-bookmarks");
    let _lock = LOCK.lock().map_err(|_| "BOOKMARK_BUSY")?;
    bound_chat_url_at(&root, workspace, actual)
}

// Source-only URL scope guard. An actual saved ordinary chat URL
// must match the live WebView AND the digest in the native reservation.
// This does not prove account sign-in or any chat service final answer.
fn plugin_digest_matches(saved_url: &str, expected: &str) -> bool {
    if expected.len() != 64
        || !expected
            .bytes()
            .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
    {
        return false;
    }
    let Ok(parsed) = Url::parse(saved_url) else {
        return false;
    };
    chat_url(&parsed).as_deref() == Some(saved_url)
        && format!("{:x}", Sha256::digest(saved_url.as_bytes())) == expected
}

// Only native-owned, already-saved ordinary chat URLs qualify.
// This returns a digest, never conversation content, cookies or account proof.
pub(crate) fn plugin_chat_digest(
    app: &tauri::AppHandle,
    workspace: &str,
) -> Result<String, String> {
    let label = crate::embedded_webview::label_for(workspace)?;
    let view = app.get_webview(&label).ok_or("CHAT_PLUGIN_BROWSER_CLOSED")?;
    let actual = view.url().map_err(|_| "CHAT_PLUGIN_URL_UNAVAILABLE")?;
    let saved = verify_operator_chat_target(app, workspace, &actual)?;
    Ok(format!("{:x}", Sha256::digest(saved.as_bytes())))
}

pub(crate) fn verify_plugin_chat_target(
    app: &tauri::AppHandle,
    workspace: &str,
    expected_digest: &str,
) -> Result<(), String> {
    let label = crate::embedded_webview::label_for(workspace)?;
    let view = app.get_webview(&label).ok_or("CHAT_PLUGIN_BROWSER_CLOSED")?;
    let actual = view.url().map_err(|_| "CHAT_PLUGIN_URL_UNAVAILABLE")?;
    let saved = verify_operator_chat_target(app, workspace, &actual)?;
    if !plugin_digest_matches(&saved, expected_digest) {
        return Err("CHAT_PLUGIN_CHAT_SCOPE_MISMATCH".into());
    }
    Ok(())
}

fn path_at(root: &Path, id: &str) -> Result<PathBuf, String> {
    crate::workspace_id::validate(id)?;
    Ok(root.join(format!("{id}.json")))
}

// This is an operator-configured advisory, NOT a documented chat service thread limit.
// User-reported planning thresholds, not official chat service context or quota limits.
const CHAT_LONG_ADVISORY_TOKENS: u32 = 3_200_000;
const CHAT_ROLLOVER_DUE_TOKENS: u32 = 3_600_000;
const CHAT_ESTIMATE_CAP_TOKENS: u32 = 4_000_000;
const CHAT_ESTIMATE_MAX: u32 = 100_000_000;
const MAX_FULL_CHAT_DIGESTS: usize = 24;

// Private local bookmark metadata, not a conversation or API reader.
fn chat_digest(url: &str) -> String {
    format!("{:x}", Sha256::digest(url.as_bytes()))
}

fn read_record_at(root: &Path, id: &str) -> Result<Option<Bookmark>, String> {
    let path = path_at(root, id)?;
    match fs::symlink_metadata(&path) {
        Ok(meta) if !meta.file_type().is_file() || meta.file_type().is_symlink() => {
            return Err("BOOKMARK_UNSAFE_FILE".into())
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("BOOKMARK_READ_FAILED".into()),
        _ => {}
    }
    let mut bytes = Vec::new();
    fs::File::open(path).map_err(|_| "BOOKMARK_READ_FAILED")?
        .take(4_097).read_to_end(&mut bytes).map_err(|_| "BOOKMARK_READ_FAILED")?;
    if bytes.len() > 4_096 {
        return Err("BOOKMARK_INVALID".into());
    }
    let record: Bookmark = serde_json::from_slice(&bytes).map_err(|_| "BOOKMARK_INVALID")?;
    if record.schema_version != 1
        || record.workspace_id != id
        || Url::parse(&record.chat_url).ok().and_then(|u| chat_url(&u))
            .as_deref() != Some(record.chat_url.as_str())
        || record.full_chat_digests.len() > MAX_FULL_CHAT_DIGESTS
        || record.full_chat_digests.iter().any(|value| {
            value.len() != 64 || !value.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        })
        || record.full_chat_digests.iter().collect::<std::collections::HashSet<_>>().len()
            != record.full_chat_digests.len()
        || record.estimated_tokens.is_some_and(|n| n > CHAT_ESTIMATE_MAX)
        || (record.rollover_prepared && record.cleanup_candidate.is_some())
        || record.cleanup_candidate.as_ref().is_some_and(|candidate| {
            candidate.replacement_chat_url != record.chat_url
                || candidate.previous_chat_url == record.chat_url
                || Url::parse(&candidate.previous_chat_url).ok()
                    .and_then(|u| chat_url(&u))
                    .as_deref() != Some(candidate.previous_chat_url.as_str())
        })
    {
        return Err("BOOKMARK_INVALID".into());
    }
    Ok(Some(record))
}

fn read_at(root: &Path, id: &str) -> Result<Option<String>, String> {
    Ok(read_record_at(root, id)?.map(|record| record.chat_url))
}

// Resolve an authenticated Helium route's URL digest against the canonical
// saved bookmarks only. This is a read-only candidate, not a binding,
// lease, account proof or outbox reconciliation. Never create a bookmark.
fn candidate_workspace_at(root: &Path, digest: &str) -> Result<Option<String>, String> {
    if digest.len() != 64 || !digest.bytes().all(|b|
        b.is_ascii_digit() || matches!(b, b'a'..=b'f')) {
        return Err("HELIUM_INVALID_CHAT_DIGEST".into());
    }
    let mut candidate = None;
    for n in 1..=10 {
        let id = format!("workspace-{n:02}");
        if read_at(root, &id)?.is_some_and(|saved| plugin_digest_matches(&saved, digest)) {
            if candidate.is_some() { return Err("HELIUM_AMBIGUOUS_BOOKMARK".into()); }
            candidate = Some(id);
        }
    }
    Ok(candidate)
}

pub(crate) fn helium_workspace_candidate(root: &Path, digest: &str)
    -> Result<Option<String>, String> {
    // Never wait behind a bookmark mutation in the metadata receive task.
    let _lock = LOCK.try_lock().map_err(|_| "BOOKMARK_BUSY")?;
    candidate_workspace_at(root, digest)
}

// Resolve one host-selected existing bookmark; no URL leaves the native
// owner. Reuse the same uniqueness check as authenticated attach.
pub(crate) fn helium_workspace_digest(root: &Path, workspace: &str) -> Result<String, String> {
    let _lock = LOCK.try_lock().map_err(|_| "BOOKMARK_BUSY")?;
    let saved = read_at(root, workspace)?.ok_or("HELIUM_BOOKMARK_REQUIRED")?;
    let digest = chat_digest(&saved);
    if candidate_workspace_at(root, &digest)?.as_deref() != Some(workspace) {
        return Err("HELIUM_BOOKMARK_MISMATCH".into());
    }
    Ok(digest)
}

fn rollover_status_at(root: &Path, id: &str, actual: &Url) -> Result<Value, String> {
    let Some(record) = read_record_at(root, id)? else {
        return Ok(rollover_status_json(id, "UNBOUND", None, false, false));
    };
    if chat_url(actual).as_deref() != Some(record.chat_url.as_str()) {
        return Ok(rollover_status_json(id, "UNBOUND", None, false, false));
    }
    Ok(rollover_record_status(id, &record))
}

fn rollover_record_status(id: &str, record: &Bookmark) -> Value {
    let status = if record.full_chat_digests.contains(&chat_digest(&record.chat_url)) {
        "FULL_CONFIRMED"
    } else if record.estimated_tokens.is_some_and(|n| n >= CHAT_ESTIMATE_CAP_TOKENS) {
        "ESTIMATE_CAP_HOLD"
    } else if record.estimated_tokens.is_some_and(|n| n >= CHAT_ROLLOVER_DUE_TOKENS) {
        "ROLLOVER_DUE"
    } else if record.estimated_tokens.is_some_and(|n| n >= CHAT_LONG_ADVISORY_TOKENS) {
        "LONG_CHAT_ADVISORY"
    } else { "ACTIVE" };
    rollover_status_json(id, status, record.estimated_tokens,
        record.rollover_prepared, record.cleanup_candidate.is_some())
}
fn rollover_status_json(
    id: &str, status: &str, estimated_tokens: Option<u32>,
    rollover_prepared: bool, cleanup_pending: bool,
) -> Value {
    json!({"source":"NATIVE_OPERATOR_CHAT_ROLLOVER",
        "workspaceId":id,"state":status,"estimatedTokens":estimated_tokens,
        "estimateSource": if estimated_tokens.is_some() { "OPERATOR_REPORTED" } else { "NONE" },
        "rolloverPrepared":rollover_prepared,
        "cleanupState": if cleanup_pending { "PENDING_REVIEW" } else { "NONE" },
        "chatTurnVerified":false,"nextPromptAllowed":false,
        "sendBlocked":status=="FULL_CONFIRMED"||status=="ESTIMATE_CAP_HOLD"||rollover_prepared})
}

fn ensure_send_allowed_at(root: &Path, id: &str, actual: &Url) -> Result<String, String> {
    let bound = bound_chat_url_at(root, id, actual)?;
    let record = read_record_at(root, id)?.ok_or("OPERATOR_SAVE_CHAT_BOOKMARK_FIRST")?;
    if record.full_chat_digests.contains(&chat_digest(&bound)) {
        return Err("OPERATOR_CHAT_FULL_CONFIRMED".into());
    }
    if record.estimated_tokens.is_some_and(|n| n >= CHAT_ESTIMATE_CAP_TOKENS) {
        return Err("OPERATOR_CHAT_ESTIMATE_CAP_HOLD".into());
    }
    if record.rollover_prepared {
        return Err("OPERATOR_ROLLOVER_PREPARED".into());
    }
    Ok(bound)
}

// Read-only saved bookmark projection for MCP; never query an embedded
// browser or treat a saved URL as current browser/account evidence.
fn saved_rollover_status(root: &Path, workspace: &str) -> Result<Value, String> {
    let record = read_record_at(root, workspace)?;
    let mut report = match record.as_ref() {
        Some(record) => rollover_record_status(workspace, record),
        None => rollover_status_json(workspace, "UNBOUND", None, false, false),
    };
    report["source"] = json!("NATIVE_BOOKMARK_OPERATOR_REPORT");
    report["chatIdentity"] = json!(if record.is_some() {"SAVED_BOOKMARK_ONLY"} else {"UNBOUND"});
    report["sendBlocked"] = json!(true);
    report["sourceVerified"] = json!(false);
    report["resultVerified"] = json!(false);
    report["qa"] = json!("NOT_EXECUTED");
    Ok(report)
}

pub(crate) fn rollover_status_for_mcp(
    app: &tauri::AppHandle,
    workspace: &str,
) -> Result<Value, String> {
    let root = app.path().app_local_data_dir()
        .map_err(|_| "BOOKMARK_DATA_DIR_UNAVAILABLE")?
        .join("chat-bookmarks");
    let _lock = LOCK.lock().map_err(|_| "BOOKMARK_BUSY")?;
    saved_rollover_status(&root, workspace)
}

// Validate before reserving. Read-only status/recovery operations continue
// to use verify_operator_chat_target so that a full chat can be reconciled.
pub(crate) fn verify_operator_send_target(
    app: &tauri::AppHandle,
    workspace: &str,
    actual: &Url,
) -> Result<String, String> {
    let root = app.path().app_local_data_dir()
        .map_err(|_| "BOOKMARK_DATA_DIR_UNAVAILABLE")?.join("chat-bookmarks");
    let _lock = LOCK.lock().map_err(|_| "BOOKMARK_BUSY")?;
    ensure_send_allowed_at(&root, workspace, actual)
}

// Serialize the final native UI action with Mark Full. Another click cannot
// confirm a chat full between this last check and the queued eval.
pub(crate) fn queue_operator_send_if_active(
    app: &tauri::AppHandle,
    workspace: &str,
    actual: &Url,
    enqueue: impl FnOnce() -> Result<(), String>,
) -> Result<(), String> {
    let root = app.path().app_local_data_dir()
        .map_err(|_| "BOOKMARK_DATA_DIR_UNAVAILABLE")?.join("chat-bookmarks");
    let _lock = LOCK.lock().map_err(|_| "BOOKMARK_BUSY")?;
    ensure_send_allowed_at(&root, workspace, actual)?;
    enqueue()
}

fn to_wide(path: &Path) -> Vec<u16> {
    path.as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect()
}

fn write_record_at(root: &Path, id: &str, value: &Bookmark) -> Result<(), String> {
    fs::create_dir_all(root).map_err(|_| "BOOKMARK_WRITE_FAILED")?;
    let path = path_at(root, id)?;
    if let Ok(meta) = fs::symlink_metadata(&path) {
        if !meta.file_type().is_file() || meta.file_type().is_symlink() {
            return Err("BOOKMARK_UNSAFE_FILE".into());
        }
    }
    let mut nonce = [0u8; 16];
    getrandom::getrandom(&mut nonce).map_err(|_| "BOOKMARK_ENTROPY_UNAVAILABLE")?;
    let tag: String = nonce.iter().map(|b| format!("{b:02x}")).collect();
    let temp = root.join(format!(".{id}.{tag}.tmp"));
    let data = serde_json::to_vec(value).map_err(|_| "BOOKMARK_INVALID")?;
    if data.len() > 4_096 {
        return Err("BOOKMARK_INVALID".into());
    }
    let result = (|| {
        let mut writer = OpenOptions::new().write(true).create_new(true)
            .open(&temp).map_err(|_| "BOOKMARK_WRITE_FAILED")?;
        writer.write_all(&data).map_err(|_| "BOOKMARK_WRITE_FAILED")?;
        writer.sync_all().map_err(|_| "BOOKMARK_WRITE_FAILED")?;
        drop(writer);
        let from = to_wide(&temp);
        let to = to_wide(&path);
        if unsafe {
            MoveFileExW(from.as_ptr(), to.as_ptr(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)
        } == 0 {
            return Err("BOOKMARK_PUBLISH_FAILED".into());
        }
        Ok(())
    })();
    let _ = fs::remove_file(temp);
    result
}

fn save_at(root: &Path, id: &str, url: &str) -> Result<(), String> {
    let parsed = Url::parse(url).map_err(|_| "BOOKMARK_INVALID_URL")?;
    if chat_url(&parsed).as_deref() != Some(url) {
        return Err("BOOKMARK_INVALID_URL".into());
    }
    for n in 1..=10 {
        let other = format!("workspace-{n:02}");
        if other != id && read_at(root, &other)?.as_deref() == Some(url) {
            return Err("BOOKMARK_ALREADY_BOUND".into());
        }
    }
    let old = read_record_at(root, id)?;
    let same = old.as_ref().is_some_and(|record| record.chat_url == url);
    let cleanup_candidate = if same {
        old.as_ref().and_then(|record| record.cleanup_candidate.clone())
    } else {
        // Another URL is not allowed to overwrite unresolved cleanup context.
        if old.as_ref().is_some_and(|record| record.cleanup_candidate.is_some()) {
            return Err("BOOKMARK_PREVIOUS_CLEANUP_PENDING".into());
        }
        if old.as_ref().is_some_and(|record| !record.rollover_prepared) {
            return Err("BOOKMARK_ROLLOVER_NOT_PREPARED".into());
        }
        old.as_ref().map(|record| CleanupCandidate {
            previous_chat_url: record.chat_url.clone(),
            replacement_chat_url: url.to_owned(),
            reviewed_for_manual_delete: false,
        })
    };
    let value = Bookmark {
        schema_version: 1,
        workspace_id: id.to_owned(),
        chat_url: url.to_owned(),
        full_chat_digests: old.as_ref().map(|record| record.full_chat_digests.clone())
            .unwrap_or_default(),
        estimated_tokens: if same {
            old.as_ref().and_then(|record| record.estimated_tokens)
        } else { None },
        rollover_prepared: same && old.as_ref().is_some_and(|record| record.rollover_prepared),
        cleanup_candidate,
    };
    write_record_at(root, id, &value)
}

// Caller holds the canonical bookmark lock. A manually supplied URL may
// initialize a bookmark, never replace an existing conversation or its holds.
// A same-URL repeat is a no-op, including after an uncertain acknowledgement.
fn save_initial_operator_bookmark_at(root: &Path, id: &str, url: &str) -> Result<bool, String> {
    crate::workspace_id::validate(id)?;
    let parsed = Url::parse(url).map_err(|_| "BOOKMARK_INVALID_URL")?;
    if chat_url(&parsed).as_deref() != Some(url) {
        return Err("BOOKMARK_INVALID_URL".into());
    }
    if let Some(current) = read_record_at(root, id)? {
        if current.chat_url == url {
            return Ok(false);
        }
        return Err("BOOKMARK_OPERATOR_INITIAL_ONLY".into());
    }
    save_at(root, id, url)?;
    Ok(true)
}

fn update_rollover_at(
    root: &Path, id: &str, actual: &Url, action: &str, estimate: Option<u32>,
) -> Result<Value, String> {
    let saved = bound_chat_url_at(root, id, actual)?;
    let mut record = read_record_at(root, id)?
        .ok_or("OPERATOR_SAVE_CHAT_BOOKMARK_FIRST")?;
    match action {
        "RECORD_ESTIMATE" => {
            let count = estimate.ok_or("CHAT_ESTIMATE_REQUIRED")?;
            if count > CHAT_ESTIMATE_MAX { return Err("CHAT_ESTIMATE_INVALID".into()); }
            record.estimated_tokens = if count == 0 { None } else { Some(count) };
            // Persist the pre-limit hold in the native record. A correction
            // below 4M plus explicit cancellation is required to resume.
            if count >= CHAT_ESTIMATE_CAP_TOKENS { record.rollover_prepared = true; }
        }
        "PREPARE_ROLLOVER" => {
            if estimate.is_some() || record.cleanup_candidate.is_some() {
                return Err("CHAT_ROLLOVER_PREPARE_INVALID".into());
            }
            record.rollover_prepared = true;
        }
        "CANCEL_ROLLOVER" => {
            if estimate.is_some() || record.cleanup_candidate.is_some() ||
                record.full_chat_digests.contains(&chat_digest(&saved)) ||
                record.estimated_tokens.is_some_and(|n| n >= CHAT_ESTIMATE_CAP_TOKENS) {
                return Err("CHAT_ROLLOVER_CANCEL_INVALID".into());
            }
            record.rollover_prepared = false;
        }
        "CONFIRM_FULL" => {
            if estimate.is_some() { return Err("CHAT_FULL_UNEXPECTED_ESTIMATE".into()); }
            let digest = chat_digest(&saved);
            if !record.full_chat_digests.contains(&digest) {
                if record.full_chat_digests.len() >= MAX_FULL_CHAT_DIGESTS {
                    return Err("CHAT_FULL_HISTORY_CAPACITY".into());
                }
                record.full_chat_digests.push(digest);
            }
            // Mark Full already expresses the need for a new chat.
            record.rollover_prepared = true;
        }
        _ => return Err("CHAT_ROLLOVER_ACTION_INVALID".into()),
    }
    write_record_at(root, id, &record)?;
    rollover_status_at(root, id, actual)
}

// The saved active Chat B must match the visible native main WebView URL.
// This local reference is a review target, not a chat service deletion command.
fn cleanup_candidate_at(root: &Path, id: &str, actual: &Url) -> Result<CleanupCandidate, String> {
    bound_chat_url_at(root, id, actual)?;
    let record = read_record_at(root, id)?.ok_or("CHAT_CLEANUP_BOOKMARK_MISSING")?;
    let candidate = record.cleanup_candidate.ok_or("CHAT_CLEANUP_NOT_PENDING")?;
    if candidate.replacement_chat_url != record.chat_url
        || candidate.previous_chat_url == record.chat_url {
        return Err("CHAT_CLEANUP_TARGET_MISMATCH".into());
    }
    Ok(candidate)
}

// Historical approvals are read-only. Never mint a new deletion review.
fn previously_reviewed_cleanup_at(
    root: &Path, id: &str, actual: &Url,
) -> Result<CleanupCandidate, String> {
    let candidate = cleanup_candidate_at(root, id, actual)?;
    if !candidate.reviewed_for_manual_delete {
        return Err("CHAT_CLEANUP_REVIEW_RETIRED".into());
    }
    Ok(candidate)
}

// Local bookkeeping ONLY. Never asserts remote chat service deletion.
fn settle_cleanup_at(
    root: &Path, id: &str, actual: &Url, previous_url: &str, action: &str,
) -> Result<Value, String> {
    if !matches!(action, "REPORTED_DELETED" | "KEEP") {
        return Err("CHAT_CLEANUP_ACTION_INVALID".into());
    }
    let candidate = cleanup_candidate_at(root, id, actual)?;
    if candidate.previous_chat_url != previous_url {
        return Err("CHAT_CLEANUP_STALE_TARGET".into());
    }
    if action=="REPORTED_DELETED" && !candidate.reviewed_for_manual_delete {
        return Err("CHAT_CLEANUP_REVIEW_REQUIRED".into());
    }
    let mut record = read_record_at(root, id)?.ok_or("CHAT_CLEANUP_BOOKMARK_MISSING")?;
    record.cleanup_candidate = None;
    write_record_at(root, id, &record)?;
    Ok(json!({"source":"NATIVE_OPERATOR_CLEANUP","workspaceId":id,
        "status":if action=="REPORTED_DELETED" {"OPERATOR_REPORTED_DELETED"} else {"OPERATOR_KEPT_CHAT"},
        "serverDeletionVerified":false,"nextPromptAllowed":false,"chatTurnVerified":false}))
}

// Caller holds the canonical bookmark lock. The callback checks the
// existing recovery owners; it is not an atomic cross-store admission.
fn delete_at(
    root: &Path, id: &str, preflight: impl FnOnce() -> Result<(), String>,
) -> Result<(), String> {
    let Some(record) = read_record_at(root, id)? else { return Ok(()); };
    if record.cleanup_candidate.is_some() {
        return Err("BOOKMARK_PREVIOUS_CLEANUP_PENDING".into());
    }
    // Do not turn Forget + Save into a bypass of a prepared rollover,
    // an estimate cap, or any retained confirmed-full conversation.
    if record.rollover_prepared
        || record.estimated_tokens.is_some_and(|n| n >= CHAT_ESTIMATE_CAP_TOKENS)
        || !record.full_chat_digests.is_empty()
    {
        return Err("BOOKMARK_ROLLOVER_HISTORY_PROTECTED".into());
    }
    preflight()?;
    let path = path_at(root, id)?;
    match fs::symlink_metadata(&path) {
        Ok(meta) if meta.file_type().is_file() && !meta.file_type().is_symlink() => {
            fs::remove_file(path).map_err(|_| "BOOKMARK_DELETE_FAILED".into())
        }
        Ok(_) => Err("BOOKMARK_UNSAFE_FILE".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err("BOOKMARK_DELETE_FAILED".into()),
    }
}

fn main_only(webview: &tauri::Webview) -> Result<PathBuf, String> {
    if webview.label() != "main" {
        return Err("BOOKMARK_MAIN_WINDOW_REQUIRED".into());
    }
    Ok(webview
        .app_handle()
        .path()
        .app_local_data_dir()
        .map_err(|_| "BOOKMARK_DATA_DIR_UNAVAILABLE")?
        .join("chat-bookmarks"))
}

#[tauri::command]
pub async fn chat_bookmark_status(
    webview: tauri::Webview,
    workspace_id: String,
) -> Result<Value, String> {
    let root = main_only(&webview)?;
    crate::workspace_id::validate(&workspace_id)?;
    let id = workspace_id.clone();
    let available = tauri::async_runtime::spawn_blocking(move || {
        let _lock = LOCK.lock().map_err(|_| "BOOKMARK_BUSY")?;
        Ok::<bool, String>(read_at(&root, &id)?.is_some())
    })
    .await
    .map_err(|_| "BOOKMARK_READ_FAILED")??;
    Ok(json!({"workspaceId":workspace_id,"available":available,
        "sessionVerified":false,"source":"LOCAL_URL_BOOKMARK_ONLY"}))
}

#[tauri::command]
pub async fn save_chat_bookmark(
    webview: tauri::Webview,
    workspace_id: String,
    operator_url: Option<String>,
) -> Result<Value, String> {
    let root = main_only(&webview)?;
    crate::workspace_id::validate(&workspace_id)?;
    if let Some(url) = operator_url {
        // Explicit local URL registration. Never read a Helium tab or infer
        // that the operator owns a provider session from a pasted address.
        if url.len() > 256 {
            return Err("BOOKMARK_INVALID_URL".into());
        }
        let parsed = Url::parse(&url).map_err(|_| "BOOKMARK_INVALID_URL")?;
        if chat_url(&parsed).as_deref() != Some(url.as_str()) {
            return Err("BOOKMARK_INVALID_URL".into());
        }
        let app = webview.app_handle().clone();
        let owner = crate::goal_runs::approval_owner(&app)?;
        let id = workspace_id.clone();
        let reviewed_url = url.clone();
        let reviewed_root = root.clone();
        let approved = tauri::async_runtime::spawn_blocking(move || {
            // Do not hold the bookmark lock across an OS confirmation.
            {
                let _lock = LOCK.lock().map_err(|_| "BOOKMARK_BUSY")?;
                if read_record_at(&reviewed_root, &id)?.is_some_and(|record| record.chat_url != reviewed_url) {
                    return Err("BOOKMARK_OPERATOR_INITIAL_ONLY".to_owned());
                }
            }
            let message = format!(
                "Save this existing ordinary chat link for {id}?\n\n{reviewed_url}\n\nLocal bookmark only. No navigation, session verification or send is authorized."
            );
            crate::operator_confirmation::confirm(owner,
                "LazyPrompting | Register initial chat bookmark", &message).map_err(str::to_owned)
        }).await.map_err(|_| "BOOKMARK_REVIEW_WORKER_FAILED")??;
        if !approved {
            return Ok(json!({"status":"DECLINED","workspaceId":workspace_id,
                "sessionVerified":false,"source":"OPERATOR_REPORTED_URL_ONLY","nextPromptAllowed":false}));
        }
        // Same read-only recovery gate as Helium binding. It does not open a
        // browser or authorize execution. Recheck after the operator dialog.
        crate::workspace_goal_native::helium_binding_preflight(&app, &workspace_id).await?;
        let id = workspace_id.clone();
        let created = tauri::async_runtime::spawn_blocking(move || {
            let _lock = LOCK.lock().map_err(|_| "BOOKMARK_BUSY")?;
            // A new draft may arrive after preflight. Never wait on the inbox
            // while holding the bookmark lock (existing try_lock discipline).
            if app.state::<crate::chat_manual_handoff::PendingManualHandoffs>()
                .cleanup_has_pending(&id)? {
                return Err("CHAT_CLEANUP_MANUAL_DRAFT_PENDING".to_owned());
            }
            save_initial_operator_bookmark_at(&root, &id, &url)
        }).await.map_err(|_| "BOOKMARK_WRITE_FAILED")??;
        return Ok(json!({"status":if created {"BOOKMARK_SAVED"} else {"BOOKMARK_ALREADY_SAVED"},
            "workspaceId":workspace_id,"sessionVerified":false,
            "source":"OPERATOR_REPORTED_URL_ONLY","nextPromptAllowed":false}));
    }
    let label = crate::embedded_webview::label_for(&workspace_id)?;
    let view = webview
        .app_handle()
        .get_webview(&label)
        .ok_or("BOOKMARK_BROWSER_CLOSED")?;
    let observed = view.url().map_err(|_| "BOOKMARK_URL_UNKNOWN")?;
    let url = chat_url(&observed).ok_or("BOOKMARK_REQUIRES_ORDINARY_CHAT_URL")?;
    let id = workspace_id.clone();
    let app = webview.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        // Do not strand an unreviewed Chat A send when switching the saved
        // workspace to Chat B. Reuse the original complete PromptOutbox owner.
        // Serialize canonical pending-effect check and local URL replacement
        // with native Mark Full / queued Send once bookmark admission.
        let _lock = LOCK.lock().map_err(|_| "BOOKMARK_BUSY")?;
        let switching=match read_record_at(&root,&id)? {
            Some(current) if current.chat_url!=url => {
                // Reject an ordinary bookmark switch immediately. No slow
                // gateway/outbox probe for an unprepared rollover.
                if current.cleanup_candidate.is_some() {
                    return Err("BOOKMARK_PREVIOUS_CLEANUP_PENDING".into());
                }
                if !current.rollover_prepared {
                    return Err("BOOKMARK_ROLLOVER_NOT_PREPARED".into());
                }
                true
            }
            _ => false,
        };
        if switching { cleanup_effects_clear(&app,&id)?; }
        // The page may navigate while outbox/draft preflight is running.
        // Refuse to bind a URL that no longer matches the protected view.
        let live=app.get_webview(&label)
            .ok_or("BOOKMARK_BROWSER_CLOSED")?
            .url().map_err(|_|"BOOKMARK_URL_UNKNOWN")?;
        if chat_url(&live).as_deref()!=Some(url.as_str()) {
            return Err("BOOKMARK_PAGE_CHANGED".into());
        }
        save_at(&root, &id, &url)
    })
    .await
    .map_err(|_| "BOOKMARK_WRITE_FAILED")??;
    Ok(json!({"status":"BOOKMARK_SAVED","workspaceId":workspace_id,
        "sessionVerified":false,"source":"NATIVE_WEBVIEW_URL_ONLY"}))
}

// Caller holds the bookmark lock. This is a local recovery snapshot,
// not a current browser URL, authenticated session, or effect admission.
fn saved_restore_link_at(root: &Path, id: &str) -> Result<Value, String> {
    crate::workspace_id::validate(id)?;
    let url = read_at(root, id)?.ok_or_else(|| "BOOKMARK_NOT_FOUND".to_owned())?;
    if candidate_workspace_at(root, &chat_digest(&url))?.as_deref() != Some(id) {
        return Err("HELIUM_BOOKMARK_MISMATCH".into());
    }
    Ok(json!({"status":"SAVED_LINK_ONLY","workspaceId":id,
        "source":"LOCAL_URL_BOOKMARK_ONLY","chatUrl":url,
        "sessionVerified":false,"nextPromptAllowed":false}))
}

#[tauri::command]
pub async fn restore_chat_bookmark(
    webview: tauri::Webview,
    workspace_id: String,
    saved_only: Option<bool>,
) -> Result<Value, String> {
    let root = main_only(&webview)?;
    crate::workspace_id::validate(&workspace_id)?;
    if saved_only == Some(true) {
        // Explicit main-window recovery request. Even a held workspace
        // may inspect its saved link; no bind, send or hold is changed.
        return tauri::async_runtime::spawn_blocking(move || {
            let _lock = LOCK.lock().map_err(|_| "BOOKMARK_BUSY")?;
            saved_restore_link_at(&root, &workspace_id)
        }).await.map_err(|_| "BOOKMARK_READ_FAILED")?;
    }
    let label = crate::embedded_webview::label_for(&workspace_id)?;
    let id = workspace_id.clone();
    let url = tauri::async_runtime::spawn_blocking(move || {
        let _lock = LOCK.lock().map_err(|_| "BOOKMARK_BUSY")?;
        read_at(&root, &id)?.ok_or_else(|| "BOOKMARK_NOT_FOUND".to_owned())
    })
    .await
    .map_err(|_| "BOOKMARK_READ_FAILED")??;
    let app = webview.app_handle();
    if let Some(view) = app.get_webview(&label) {
        let current = view.url().map_err(|_| "BOOKMARK_URL_UNKNOWN")?;
        if current.as_str() == url {
            return Ok(
                json!({"status":"ALREADY_DISPLAYED","workspaceId":workspace_id,"sessionVerified":false}),
            );
        }
        // A button click never silently replaces another active conversation.
        if !matches!(current.as_str(), "about:blank" | "https://chatgpt.com/") {
            return Err("BOOKMARK_ACTIVE_PAGE_PROTECTED".into());
        }
    }
    crate::embedded_webview::control_browser(app, &workspace_id, "open", Some(&url))?;
    Ok(
        json!({"status":"NAVIGATION_REQUESTED","workspaceId":workspace_id,
        "sessionVerified":false,"source":"LOCAL_URL_BOOKMARK_ONLY"}),
    )
}

#[tauri::command]
pub async fn forget_chat_bookmark(
    webview: tauri::Webview,
    workspace_id: String,
) -> Result<Value, String> {
    let root = main_only(&webview)?;
    crate::workspace_id::validate(&workspace_id)?;
    let id = workspace_id.clone();
    let app = webview.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = LOCK.lock().map_err(|_| "BOOKMARK_BUSY")?;
        delete_at(&root, &id, || {
            cleanup_effects_clear(&app, &id)?;
            crate::workspace_goal_native::ensure_bookmark_forget_goal_clear(&app, &id)?;
            // The draft owner can change during the gateway status read.
            if app.state::<crate::chat_manual_handoff::PendingManualHandoffs>()
                .cleanup_has_pending(&id)? {
                return Err("CHAT_CLEANUP_MANUAL_DRAFT_PENDING".into());
            }
            Ok(())
        })
    })
    .await
    .map_err(|_| "BOOKMARK_DELETE_FAILED")??;
    Ok(json!({"status":"BOOKMARK_FORGOTTEN","workspaceId":workspace_id}))
}

// One operator-controlled status and one bounded update for an existing,
// bookmarked ordinary chat. They never access messages, cookies or API data.
#[tauri::command]
pub async fn chat_rollover_status(
    webview: tauri::Webview,
    workspace_id: String,
    saved_only: Option<bool>,
) -> Result<Value, String> {
    let root = main_only(&webview)?;
    crate::workspace_id::validate(&workspace_id)?;
    // Explicit diagnostic scope, not a fallback when live identity fails.
    // Same non-authorizing saved projection used by installed MCP.
    if saved_only == Some(true) {
        return tauri::async_runtime::spawn_blocking(move || {
            let _lock = LOCK.lock().map_err(|_| "BOOKMARK_BUSY")?;
            saved_rollover_status(&root, &workspace_id)
        }).await.map_err(|_| "CHAT_ROLLOVER_STATUS_WORKER_FAILED")?;
    }
    let label = crate::embedded_webview::label_for(&workspace_id)?;
    let view = webview.app_handle().get_webview(&label).ok_or("BOOKMARK_BROWSER_CLOSED")?;
    let actual = view.url().map_err(|_| "BOOKMARK_URL_UNKNOWN")?;
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = LOCK.lock().map_err(|_| "BOOKMARK_BUSY")?;
        rollover_status_at(&root, &workspace_id, &actual)
    }).await.map_err(|_| "CHAT_ROLLOVER_STATUS_WORKER_FAILED")?
}

#[tauri::command]
pub async fn update_chat_rollover(
    webview: tauri::Webview,
    workspace_id: String,
    action: String,
    estimated_tokens: Option<u32>,
) -> Result<Value, String> {
    let root = main_only(&webview)?;
    let label = crate::embedded_webview::label_for(&workspace_id)?;
    let view = webview.app_handle().get_webview(&label).ok_or("BOOKMARK_BROWSER_CLOSED")?;
    let actual = view.url().map_err(|_| "BOOKMARK_URL_UNKNOWN")?;
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = LOCK.lock().map_err(|_| "BOOKMARK_BUSY")?;
        update_rollover_at(&root, &workspace_id, &actual, &action, estimated_tokens)
    }).await.map_err(|_| "CHAT_ROLLOVER_UPDATE_WORKER_FAILED")?
}

// Read the canonical PromptOutbox and manual draft owner before cleanup
// or Helium local binding. No effect is settled or authorized here.
pub(crate) fn cleanup_effects_clear(app: &tauri::AppHandle, workspace: &str) -> Result<(), String> {
    // A staged manual handoff can outlive an outbox row. Do not drop it on
    // rollover. The try_lock fails closed instead of deadlocking against
    // another review holding the draft mutex before the bookmark mutex.
    let drafts=app.state::<crate::chat_manual_handoff::PendingManualHandoffs>();
    if drafts.cleanup_has_pending(workspace)? {
        return Err("CHAT_CLEANUP_MANUAL_DRAFT_PENDING".into());
    }
    let resource=app.path().resource_dir()
        .map_err(|_|"GATEWAY_RESOURCE_DIR_UNAVAILABLE")?.join("gateway");
    let data=app.path().app_local_data_dir()
        .map_err(|_|"CHAT_CLEANUP_DATA_DIR_UNAVAILABLE")?;
    let gateway=app.state::<crate::gateway_session::GatewaySession>();
    gateway.probe_packaged(&resource)?;
    let status=gateway.cleanup_pending_effects(&data,workspace)?;
    if status["unresolved"]!=false {return Err("CHAT_CLEANUP_OUTBOX_PENDING".into());}
    Ok(())
}

// Preserve the old command only to recover an already-approved legacy report.
// No new approval, browser tab action or bookmark write is possible here.
#[tauri::command]
pub async fn review_previous_chat_cleanup(
    window: tauri::WebviewWindow, workspace_id: String,
) -> Result<Value,String> {
    if window.label()!="main" {return Err("CHAT_CLEANUP_MAIN_WINDOW_REQUIRED".into());}
    let app=window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let label=crate::embedded_webview::label_for(&workspace_id)?;
        let view=app.get_webview(&label).ok_or("CHAT_CLEANUP_BROWSER_CLOSED")?;
        let actual=view.url().map_err(|_|"CHAT_CLEANUP_URL_UNAVAILABLE")?;
        let root=app.path().app_local_data_dir()
            .map_err(|_|"CHAT_CLEANUP_DATA_DIR_UNAVAILABLE")?.join("chat-bookmarks");
        let reviewed={
            let _lock=LOCK.lock().map_err(|_|"BOOKMARK_BUSY")?;
            previously_reviewed_cleanup_at(&root,&workspace_id,&actual)?
        };
        cleanup_effects_clear(&app,&workspace_id)?;
        let _lock=LOCK.lock().map_err(|_|"BOOKMARK_BUSY")?;
        let latest=view.url().map_err(|_|"CHAT_CLEANUP_URL_UNAVAILABLE")?;
        if previously_reviewed_cleanup_at(&root,&workspace_id,&latest)? != reviewed {
            return Err("CHAT_CLEANUP_STALE_TARGET".into());
        }
        Ok(json!({"source":"NATIVE_OPERATOR_CLEANUP","workspaceId":workspace_id,
            "status":"REVIEWED_FOR_MANUAL_DELETE","previousChatUrl":reviewed.previous_chat_url,
            "serverDeletionVerified":false,"nextPromptAllowed":false}))
    }).await.map_err(|_|"CHAT_CLEANUP_REVIEW_WORKER_FAILED")?
}

#[tauri::command]
pub async fn settle_previous_chat_cleanup(
    window: tauri::WebviewWindow, workspace_id: String,
    previous_chat_url: String, action: String,
) -> Result<Value,String> {
    if window.label()!="main" {return Err("CHAT_CLEANUP_MAIN_WINDOW_REQUIRED".into());}
    if !matches!(action.as_str(),"REPORTED_DELETED"|"KEEP") {
        return Err("CHAT_CLEANUP_ACTION_INVALID".into());
    }
    let owner=window.hwnd().map_err(|_|"CHAT_CLEANUP_WINDOW_UNAVAILABLE")?.0 as usize;
    let app=window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let label=crate::embedded_webview::label_for(&workspace_id)?;
        let view=app.get_webview(&label).ok_or("CHAT_CLEANUP_BROWSER_CLOSED")?;
        let actual=view.url().map_err(|_|"CHAT_CLEANUP_URL_UNAVAILABLE")?;
        let root=app.path().app_local_data_dir()
            .map_err(|_|"CHAT_CLEANUP_DATA_DIR_UNAVAILABLE")?.join("chat-bookmarks");
        // KEEP may be chosen directly from the reminder; the native owner
        // resolves the old URL. A deletion report always requires the exact
        // URL returned by the separate reviewed-for-manual-delete command.
        let candidate={
            let _lock=LOCK.lock().map_err(|_|"BOOKMARK_BUSY")?;
            let candidate=cleanup_candidate_at(&root,&workspace_id,&actual)?;
            if !(action=="KEEP" && previous_chat_url.is_empty())
                && candidate.previous_chat_url!=previous_chat_url {
                return Err("CHAT_CLEANUP_STALE_TARGET".into());
            }
            if action=="REPORTED_DELETED" && !candidate.reviewed_for_manual_delete {
                return Err("CHAT_CLEANUP_REVIEW_REQUIRED".into());
            }
            candidate
        };
        let previous_chat_url=&candidate.previous_chat_url;
        cleanup_effects_clear(&app,&workspace_id)?;
        let prompt=if action=="REPORTED_DELETED" {
            format!("Did you manually delete this exact OLD chat in the chat service and check its removal from your history?\n\n{previous_chat_url}\n\nYES clears only the local reminder. Server deletion cannot be verified by LazyPrompting.")
        } else {
            format!("Keep this OLD chat and dismiss the local reminder?\n\n{previous_chat_url}\n\nReplacement link:\n{}\n\nConfirm that you reviewed the GitHub checkpoint, decisions and remaining work. No account chat will be deleted; this does not verify or resume the session.", candidate.replacement_chat_url)
        };
        if !crate::operator_confirmation::confirm(owner,
            "LazyPrompting | Confirm old chat cleanup",&prompt)? {
            return Ok(json!({"source":"NATIVE_OPERATOR_CLEANUP","workspaceId":workspace_id,
                "status":"CANCELLED","serverDeletionVerified":false,"nextPromptAllowed":false}));
        }
        let _lock=LOCK.lock().map_err(|_|"BOOKMARK_BUSY")?;
        cleanup_effects_clear(&app,&workspace_id)?;
        let now=view.url().map_err(|_|"CHAT_CLEANUP_URL_UNAVAILABLE")?;
        if cleanup_candidate_at(&root,&workspace_id,&now)? != candidate {
            return Err("CHAT_CLEANUP_STALE_TARGET".into());
        }
        settle_cleanup_at(&root,&workspace_id,&now,previous_chat_url,&action)
    }).await.map_err(|_|"CHAT_CLEANUP_SETTLE_WORKER_FAILED")?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn strict_ordinary_chat_urls_only() {
        let good = "https://chatgpt.com/c/12345678-abcd-4def-9012-123456789abc";
        assert_eq!(chat_url(&Url::parse(good).unwrap()).as_deref(), Some(good));
        let upper = "https://chatgpt.com/c/12345678-ABCD-4DEF-9012-123456789ABC";
        assert_eq!(chat_url(&Url::parse(upper).unwrap()).as_deref(), Some(upper));
        for bad in [
            "https://chatgpt.com/c/12345678-abcd-4def-9012-123456789abc?",
            "https://chatgpt.com/c/12345678-abcd-4def-9012-123456789abc#",
            "https://chatgpt.com/c/12345678-abcd-4def-9012-123456789abc?x=1",
            "https://chatgpt.com/C/12345678-abcd-4def-9012-123456789abc",
            "https://chatgpt.com:444/c/12345678-abcd-4def-9012-123456789abc",
            "https://user@chatgpt.com/c/12345678-abcd-4def-9012-123456789abc",
            "https://chatgpt.com/",
            "https://chatgpt.com/?temporary-chat=true",
            "https://chatgpt.com/c/invalid",
            "https://chatgpt.com/c/12345678-abcd-4def-9012-123456789abc?temporary-chat=true",
            "https://chatgpt.com/c/12345678-abcd-4def-9012-123456789abc#h",
            "https://chatgpt.com/c/12345678-abcd-4def-9012-123456789abc/extra",
            "http://chatgpt.com/c/12345678-abcd-4def-9012-123456789abc",
            "https://chatgpt.com.evil/c/12345678-abcd-4def-9012-123456789abc",
            "https://www.chatgpt.com/c/12345678-abcd-4def-9012-123456789abc",
        ] {
            assert!(chat_url(&Url::parse(bad).unwrap()).is_none(), "{bad}");
        }
    }
    #[test]
    fn initial_operator_bookmark_never_overwrites_existing_chat_or_holds() {
        let mut nonce=[0u8;16];
        getrandom::getrandom(&mut nonce).unwrap();
        let tag:String=nonce.iter().map(|x|format!("{x:02x}")).collect();
        let root=std::env::temp_dir().join(format!("lp-initial-bookmark-{}-{tag}",std::process::id()));
        let a="https://chatgpt.com/c/12345678-abcd-4def-9012-123456789abc";
        let b="https://chatgpt.com/c/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
        assert!(save_initial_operator_bookmark_at(&root,"workspace-01","https://chatgpt.com/").is_err());
        assert!(save_initial_operator_bookmark_at(&root,"workspace-01",&format!("{a}?temporary-chat=true")).is_err());
        assert_eq!(save_initial_operator_bookmark_at(&root,"workspace-01",a),Ok(true));
        assert_eq!(save_initial_operator_bookmark_at(&root,"workspace-02",a).unwrap_err(),"BOOKMARK_ALREADY_BOUND");
        let digest=chat_digest(a);
        assert_eq!(candidate_workspace_at(&root,&digest).unwrap().as_deref(),Some("workspace-01"));
        update_rollover_at(&root,"workspace-01",&Url::parse(a).unwrap(),"CONFIRM_FULL",None).unwrap();
        let original=fs::read(path_at(&root,"workspace-01").unwrap()).unwrap();
        assert_eq!(save_initial_operator_bookmark_at(&root,"workspace-01",a),Ok(false));
        assert_eq!(save_initial_operator_bookmark_at(&root,"workspace-01",b).unwrap_err(),"BOOKMARK_OPERATOR_INITIAL_ONLY");
        assert_eq!(fs::read(path_at(&root,"workspace-01").unwrap()).unwrap(),original);
        let _=fs::remove_dir_all(root);
    }
    #[test]
    fn plugin_binding_digest_requires_canonical_ordinary_chat_url() {
        let saved = "https://chatgpt.com/c/12345678-abcd-4def-9012-123456789abc";
        let digest = format!("{:x}", Sha256::digest(saved.as_bytes()));
        assert!(plugin_digest_matches(saved, &digest));
        for wrong in [&"a".repeat(64), &digest.to_uppercase(), &"X".repeat(64)] {
            assert!(!plugin_digest_matches(saved, wrong));
        }
        for wrong in [
            "https://chatgpt.com/",
            "https://chatgpt.com/c/12345678-abcd-4def-9012-123456789abc?temporary-chat=true",
            "https://chatgpt.com.evil/c/12345678-abcd-4def-9012-123456789abc",
        ] {
            assert!(!plugin_digest_matches(wrong, &digest));
        }
    }

    #[test]
    fn full_chat_guard_survives_new_bookmark_and_keeps_previous_history() {
        let mut nonce = [0u8; 16];
        getrandom::getrandom(&mut nonce).unwrap();
        let tag: String = nonce.iter().map(|b| format!("{b:02x}")).collect();
        let root = std::env::temp_dir()
            .join(format!("lp-chat-rollover-{}-{tag}", std::process::id()));
        let chat_a = "https://chatgpt.com/c/12345678-abcd-4def-9012-123456789abc";
        let chat_b = "https://chatgpt.com/c/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
        save_at(&root, "workspace-01", chat_a).unwrap();
        let a = Url::parse(chat_a).unwrap();
        assert_eq!(rollover_status_at(&root, "workspace-01", &a).unwrap()["state"], "ACTIVE");
        assert_eq!(update_rollover_at(&root, "workspace-01", &a, "RECORD_ESTIMATE", Some(999_999))
            .unwrap()["state"], "ACTIVE");
        assert_eq!(update_rollover_at(&root, "workspace-01", &a, "RECORD_ESTIMATE", Some(1_130_000))
            .unwrap()["state"], "ACTIVE");
        for (count, state) in [
            (3_199_999, "ACTIVE"),
            (3_200_000, "LONG_CHAT_ADVISORY"),
            (3_599_999, "LONG_CHAT_ADVISORY"),
            (3_600_000, "ROLLOVER_DUE"),
            (3_999_999, "ROLLOVER_DUE"),
        ] {
            assert_eq!(update_rollover_at(&root, "workspace-01", &a, "RECORD_ESTIMATE", Some(count))
                .unwrap()["state"], state);
            assert!(ensure_send_allowed_at(&root, "workspace-01", &a).is_ok());
        }
        let cap = update_rollover_at(&root, "workspace-01", &a,
            "RECORD_ESTIMATE", Some(4_000_000)).unwrap();
        assert_eq!(cap["state"], "ESTIMATE_CAP_HOLD");
        assert_eq!(cap["sendBlocked"], true);
        assert_eq!(cap["rolloverPrepared"], true);
        assert_eq!(ensure_send_allowed_at(&root, "workspace-01", &a).unwrap_err(),
            "OPERATOR_CHAT_ESTIMATE_CAP_HOLD");
        assert!(update_rollover_at(&root, "workspace-01", &a, "CANCEL_ROLLOVER", None).is_err());
        assert_eq!(update_rollover_at(&root, "workspace-01", &a,
            "RECORD_ESTIMATE", Some(3_000_000)).unwrap()["rolloverPrepared"], true);
        assert_eq!(ensure_send_allowed_at(&root, "workspace-01", &a).unwrap_err(),
            "OPERATOR_ROLLOVER_PREPARED");
        update_rollover_at(&root, "workspace-01", &a, "CANCEL_ROLLOVER", None).unwrap();
        assert!(ensure_send_allowed_at(&root, "workspace-01", &a).is_ok());
        assert_eq!(update_rollover_at(&root, "workspace-01", &a, "RECORD_ESTIMATE",
            Some(4_441_883)).unwrap()["state"], "ESTIMATE_CAP_HOLD");
        assert_eq!(update_rollover_at(&root, "workspace-01", &a, "CONFIRM_FULL", None)
            .unwrap()["state"], "FULL_CONFIRMED");
        assert_eq!(rollover_status_at(&root,"workspace-01",&a)
            .unwrap()["rolloverPrepared"],true);
        assert_eq!(ensure_send_allowed_at(&root, "workspace-01", &a).unwrap_err(),
            "OPERATOR_CHAT_FULL_CONFIRMED");
        // A resave of the same URL must not release the full-chat hold.
        save_at(&root, "workspace-01", chat_a).unwrap();
        assert_eq!(rollover_status_at(&root, "workspace-01", &a).unwrap()["state"], "FULL_CONFIRMED");
        assert!(update_rollover_at(&root, "workspace-01", &a, "CONFIRM_FULL", None).is_ok());
        assert_eq!(read_record_at(&root, "workspace-01").unwrap()
            .unwrap().full_chat_digests.len(), 1);
        assert!(update_rollover_at(&root, "workspace-01", &a, "RECORD_ESTIMATE",
            Some(CHAT_ESTIMATE_MAX + 1)).is_err());
        assert!(update_rollover_at(&root, "workspace-01", &a, "CONFIRM_FULL",
            Some(1)).is_err());
        save_at(&root, "workspace-01", chat_b).unwrap();
        let b = Url::parse(chat_b).unwrap();
        assert_eq!(rollover_status_at(&root, "workspace-01", &b).unwrap()["state"], "ACTIVE");
        assert_eq!(rollover_status_at(&root, "workspace-01", &a).unwrap()["state"], "UNBOUND");
        assert!(ensure_send_allowed_at(&root, "workspace-01", &b).is_ok());
        // One unresolved cleanup cannot be silently overwritten or forgotten.
        assert_eq!(rollover_status_at(&root,"workspace-01",&b).unwrap()["cleanupState"],
            "PENDING_REVIEW");
        assert_eq!(save_at(&root, "workspace-01", chat_a).unwrap_err(),
            "BOOKMARK_PREVIOUS_CLEANUP_PENDING");
        assert_eq!(delete_at(&root,"workspace-01", || panic!("held bookmark must not run preflight")).unwrap_err(),
            "BOOKMARK_PREVIOUS_CLEANUP_PENDING");
        assert_eq!(settle_cleanup_at(&root,"workspace-01",&b,chat_a,"KEEP")
            .unwrap()["status"],"OPERATOR_KEPT_CHAT");
        // Retaining Chat A must not let Forget erase its confirmed-full history.
        let before_forget = fs::read(path_at(&root, "workspace-01").unwrap()).unwrap();
        assert_eq!(delete_at(&root, "workspace-01", || panic!("history protected")).unwrap_err(),
            "BOOKMARK_ROLLOVER_HISTORY_PROTECTED");
        assert_eq!(fs::read(path_at(&root, "workspace-01").unwrap()).unwrap(), before_forget);
        // A later deliberate rebind of the old chat still sees its durable full digest.
        update_rollover_at(&root, "workspace-01", &b, "PREPARE_ROLLOVER", None).unwrap();
        save_at(&root, "workspace-01", chat_a).unwrap();
        assert_eq!(ensure_send_allowed_at(&root, "workspace-01", &a).unwrap_err(),
            "OPERATOR_CHAT_FULL_CONFIRMED");
        assert_eq!(read_record_at(&root, "workspace-01").unwrap()
            .unwrap().full_chat_digests.len(), 1);
        let serialized = serde_json::to_string(&rollover_status_at(&root, "workspace-01",
            &a).unwrap()).unwrap();
        assert!(!serialized.contains(chat_a));
        assert!(!serialized.contains(&chat_digest(chat_a)));
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn previous_chat_cleanup_is_scoped_local_and_persistent() {
        let mut nonce=[0u8;16];
        getrandom::getrandom(&mut nonce).unwrap();
        let tag:String=nonce.iter().map(|x|format!("{x:02x}")).collect();
        let root=std::env::temp_dir()
            .join(format!("lp-cleanup-{}-{tag}",std::process::id()));
        let a="https://chatgpt.com/c/12345678-abcd-4def-9012-123456789abc";
        let b="https://chatgpt.com/c/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
        let c="https://chatgpt.com/c/cccccccc-cccc-4ccc-8ccc-cccccccccccc";
        save_at(&root,"workspace-01",a).unwrap();
        let original=Url::parse(a).unwrap();
        assert_eq!(rollover_status_at(&root,"workspace-01",&original)
            .unwrap()["cleanupState"],"NONE");
        // A normal bookmark change does NOT create a deletion candidate.
        assert_eq!(save_at(&root,"workspace-01",b).unwrap_err(),
            "BOOKMARK_ROLLOVER_NOT_PREPARED");
        assert_eq!(ensure_send_allowed_at(&root,"workspace-01",&original).unwrap(),a);
        let prepared=update_rollover_at(&root,"workspace-01",&original,"PREPARE_ROLLOVER",None).unwrap();
        assert_eq!(prepared["rolloverPrepared"],true);
        assert_eq!(prepared["sendBlocked"],true);
        assert_eq!(ensure_send_allowed_at(&root,"workspace-01",&original).unwrap_err(),
            "OPERATOR_ROLLOVER_PREPARED");
        let canceled=update_rollover_at(&root,"workspace-01",&original,"CANCEL_ROLLOVER",None).unwrap();
        assert_eq!(canceled["rolloverPrepared"],false);
        assert!(ensure_send_allowed_at(&root,"workspace-01",&original).is_ok());
        update_rollover_at(&root,"workspace-01",&original,"PREPARE_ROLLOVER",None).unwrap();
        save_at(&root,"workspace-01",b).unwrap();
        let active=Url::parse(b).unwrap();
        assert_eq!(cleanup_candidate_at(&root,"workspace-01",&active)
            .unwrap().previous_chat_url,a);
        assert_eq!(rollover_status_at(&root,"workspace-01",&active)
            .unwrap()["cleanupState"],"PENDING_REVIEW");
        // Saving same URL preserves the target; switching again is held.
        save_at(&root,"workspace-01",b).unwrap();
        assert_eq!(save_at(&root,"workspace-01",c).unwrap_err(),
            "BOOKMARK_PREVIOUS_CLEANUP_PENDING");
        assert_eq!(delete_at(&root,"workspace-01", || panic!("held bookmark must not run preflight")).unwrap_err(),
            "BOOKMARK_PREVIOUS_CLEANUP_PENDING");
        assert!(cleanup_candidate_at(&root,"workspace-02",&active).is_err());
        assert!(cleanup_candidate_at(&root,"workspace-01",&Url::parse(a).unwrap()).is_err());
        assert_eq!(settle_cleanup_at(&root,"workspace-01",&active,c,"KEEP")
            .unwrap_err(),"CHAT_CLEANUP_STALE_TARGET");
        assert_eq!(settle_cleanup_at(&root,"workspace-01",&active,a,"UNSAFE")
            .unwrap_err(),"CHAT_CLEANUP_ACTION_INVALID");
        // A guessed URL or UI-reported deletion cannot skip native review.
        assert_eq!(settle_cleanup_at(&root,"workspace-01",&active,a,"REPORTED_DELETED")
            .unwrap_err(),"CHAT_CLEANUP_REVIEW_REQUIRED");
        let path=path_at(&root,"workspace-01").unwrap();
        let unreviewed=fs::read(&path).unwrap();
        assert_eq!(previously_reviewed_cleanup_at(&root,"workspace-01",&active)
            .err().unwrap(),"CHAT_CLEANUP_REVIEW_RETIRED");
        assert_eq!(fs::read(&path).unwrap(),unreviewed);
        // Simulate a legacy record approved before retirement, not a new approval.
        let mut legacy=read_record_at(&root,"workspace-01").unwrap().unwrap();
        legacy.cleanup_candidate.as_mut().unwrap().reviewed_for_manual_delete=true;
        write_record_at(&root,"workspace-01",&legacy).unwrap();
        let reviewed=fs::read(&path).unwrap();
        let recovered=previously_reviewed_cleanup_at(&root,"workspace-01",&active).unwrap();
        assert_eq!(recovered.previous_chat_url,a);
        assert_eq!(recovered.replacement_chat_url,b);
        assert_eq!(fs::read(&path).unwrap(),reviewed);
        assert!(previously_reviewed_cleanup_at(&root,"workspace-01",&Url::parse(c).unwrap()).is_err());
        assert_eq!(settle_cleanup_at(&root,"workspace-01",&active,c,"REPORTED_DELETED")
            .unwrap_err(),"CHAT_CLEANUP_STALE_TARGET");
        let result=settle_cleanup_at(&root,"workspace-01",&active,a,"REPORTED_DELETED").unwrap();
        assert_eq!(result["status"],"OPERATOR_REPORTED_DELETED");
        assert_eq!(result["serverDeletionVerified"],false);
        assert_eq!(result["nextPromptAllowed"],false);
        assert_eq!(rollover_status_at(&root,"workspace-01",&active)
            .unwrap()["cleanupState"],"NONE");
        assert!(cleanup_candidate_at(&root,"workspace-01",&active).is_err());
        // New old/new pair requires a fresh, explicit preparation.
        assert_eq!(save_at(&root,"workspace-01",c).unwrap_err(),
            "BOOKMARK_ROLLOVER_NOT_PREPARED");
        update_rollover_at(&root,"workspace-01",&active,"PREPARE_ROLLOVER",None).unwrap();
        save_at(&root,"workspace-01",c).unwrap();
        let active_c=Url::parse(c).unwrap();
        assert_eq!(cleanup_candidate_at(&root,"workspace-01",&active_c)
            .unwrap().previous_chat_url,b);
        let report=rollover_status_at(&root,"workspace-01",&active_c).unwrap();
        assert!(!report.to_string().contains(b));
        assert!(!report.to_string().contains(c));
        assert_eq!(settle_cleanup_at(&root,"workspace-01",&active_c,b,"KEEP")
            .unwrap()["status"],"OPERATOR_KEPT_CHAT");
        assert!(read_record_at(&root,"workspace-01").unwrap()
            .unwrap().cleanup_candidate.is_none());
        delete_at(&root,"workspace-01", || Ok(())).unwrap();
        assert!(read_at(&root,"workspace-01").unwrap().is_none());
        let _=fs::remove_dir_all(root);
    }

    #[test]
    fn forget_preserves_rollover_and_recovery_holds() {
        let mut nonce = [0u8; 16];
        getrandom::getrandom(&mut nonce).unwrap();
        let tag: String = nonce.iter().map(|b| format!("{b:02x}")).collect();
        let root = std::env::temp_dir().join(format!("lp-forget-{}-{tag}", std::process::id()));
        let id = "workspace-01";
        let url = "https://chatgpt.com/c/12345678-abcd-4def-9012-123456789abc";
        let actual = Url::parse(url).unwrap();

        // Missing bookmark remains an idempotent no-op.
        delete_at(&root, id, || panic!("missing bookmark has no effect")).unwrap();
        save_at(&root, id, url).unwrap();
        let path = path_at(&root, id).unwrap();
        let original = fs::read(&path).unwrap();
        for reason in ["CHAT_CLEANUP_OUTBOX_PENDING", "CHAT_CLEANUP_MANUAL_DRAFT_PENDING",
            "BOOKMARK_GOAL_PROTECTED", "GOAL_STATUS_REPLY_INVALID"] {
            assert_eq!(delete_at(&root, id, || Err(reason.into())).unwrap_err(), reason);
            assert_eq!(fs::read(&path).unwrap(), original);
        }
        update_rollover_at(&root, id, &actual, "PREPARE_ROLLOVER", None).unwrap();
        let prepared = fs::read(&path).unwrap();
        assert_eq!(delete_at(&root, id, || panic!("prepared rollover")).unwrap_err(),
            "BOOKMARK_ROLLOVER_HISTORY_PROTECTED");
        assert_eq!(fs::read(&path).unwrap(), prepared);
        update_rollover_at(&root, id, &actual, "CANCEL_ROLLOVER", None).unwrap();

        // A legacy cap record without the prepared flag remains protected.
        let mut record = read_record_at(&root, id).unwrap().unwrap();
        record.estimated_tokens = Some(CHAT_ESTIMATE_CAP_TOKENS);
        write_record_at(&root, id, &record).unwrap();
        let capped = fs::read(&path).unwrap();
        assert_eq!(delete_at(&root, id, || panic!("estimate cap")).unwrap_err(),
            "BOOKMARK_ROLLOVER_HISTORY_PROTECTED");
        assert_eq!(fs::read(&path).unwrap(), capped);

        // Explicit estimate correction and no other holds permit local removal.
        update_rollover_at(&root, id, &actual, "RECORD_ESTIMATE", Some(0)).unwrap();
        delete_at(&root, id, || Ok(())).unwrap();
        assert!(read_at(&root, id).unwrap().is_none());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn store_and_corrupt_record_guard() {
        let good = "https://chatgpt.com/c/12345678-abcd-4def-9012-123456789abc";
        let mut nonce = [0u8; 16];
        getrandom::getrandom(&mut nonce).unwrap();
        let tag: String = nonce.iter().map(|b| format!("{b:02x}")).collect();
        let root =
            std::env::temp_dir().join(format!("lp-chat-bookmark-{}-{tag}", std::process::id()));
        save_at(&root, "workspace-01", good).unwrap();
        // Prior one-chat bookmark records remain readable without migration.
        fs::write(root.join("workspace-01.json"),
            format!(r#"{{"schemaVersion":1,"workspaceId":"workspace-01","chatUrl":"{good}"}}"#)
        ).unwrap();
        let legacy = read_record_at(&root, "workspace-01").unwrap().unwrap();
        assert_eq!(legacy.estimated_tokens, None);
        assert!(legacy.full_chat_digests.is_empty());
        assert!(legacy.cleanup_candidate.is_none());
        assert!(!legacy.rollover_prepared);
        assert_eq!(
            read_at(&root, "workspace-01").unwrap().as_deref(),
            Some(good)
        );
        let current = Url::parse(good).unwrap();
        assert_eq!(
            bound_chat_url_at(&root, "workspace-01", &current).unwrap(),
            good
        );
        let another =
            Url::parse("https://chatgpt.com/c/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa").unwrap();
        assert_eq!(
            bound_chat_url_at(&root, "workspace-01", &another).unwrap_err(),
            "OPERATOR_CHAT_BOOKMARK_MISMATCH"
        );
        assert_eq!(
            bound_chat_url_at(&root, "workspace-02", &current).unwrap_err(),
            "OPERATOR_SAVE_CHAT_BOOKMARK_FIRST"
        );
        for disallowed in [
            "https://chatgpt.com/",
            "https://chatgpt.com/?temporary-chat=true",
            "https://chatgpt.com/c/invalid",
        ] {
            assert_eq!(
                bound_chat_url_at(&root, "workspace-01", &Url::parse(disallowed).unwrap())
                    .unwrap_err(),
                "OPERATOR_EXISTING_CHAT_REQUIRED"
            );
        }
        assert!(save_at(&root, "workspace-02", good).is_err());
        fs::write(root.join("workspace-01.json"), b"{}").unwrap();
        assert!(read_at(&root, "workspace-01").is_err());
        // Corrupt local metadata must not be silently forgotten.
        assert!(delete_at(&root, "workspace-01", || panic!("corrupt bookmark must not run preflight")).is_err());
        fs::remove_file(root.join("workspace-01.json")).unwrap();
        assert!(read_at(&root, "workspace-01").unwrap().is_none());
        let _ = fs::remove_dir_all(root);
    }
    #[test]
    fn saved_restore_link_is_read_only_and_exact() {
        let mut nonce = [0u8; 16];
        getrandom::getrandom(&mut nonce).unwrap();
        let tag: String = nonce.iter().map(|b| format!("{b:02x}")).collect();
        let root = std::env::temp_dir().join(format!("lp-saved-restore-{tag}"));
        let id = "workspace-01";
        let url = "https://chatgpt.com/c/12345678-abcd-4def-9012-123456789abc";
        assert_eq!(saved_restore_link_at(&root, id).unwrap_err(), "BOOKMARK_NOT_FOUND");
        assert_eq!(saved_restore_link_at(&root, "workspace-11").unwrap_err(), "INVALID_WORKSPACE");
        save_at(&root, id, url).unwrap();
        update_rollover_at(&root, id, &Url::parse(url).unwrap(), "CONFIRM_FULL", None).unwrap();
        let path = path_at(&root, id).unwrap();
        let before = fs::read(&path).unwrap();
        let receipt = saved_restore_link_at(&root, id).unwrap();
        assert_eq!(receipt, json!({"status":"SAVED_LINK_ONLY","workspaceId":id,
            "source":"LOCAL_URL_BOOKMARK_ONLY","chatUrl":url,
            "sessionVerified":false,"nextPromptAllowed":false}));
        assert_eq!(fs::read(&path).unwrap(), before);
        let mut duplicate = read_record_at(&root, id).unwrap().unwrap();
        duplicate.workspace_id = "workspace-02".into();
        write_record_at(&root, "workspace-02", &duplicate).unwrap();
        assert_eq!(saved_restore_link_at(&root, id).unwrap_err(), "HELIUM_AMBIGUOUS_BOOKMARK");
        assert_eq!(fs::read(&path).unwrap(), before);
        fs::write(&path, b"{}").unwrap();
        assert!(saved_restore_link_at(&root, id).is_err());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn helium_candidate_matches_only_one_existing_bookmark() {
        let mut nonce = [0u8;16];
        getrandom::getrandom(&mut nonce).unwrap();
        let tag:String = nonce.iter().map(|b| format!("{b:02x}")).collect();
        let root = std::env::temp_dir().join(format!("lp-helium-candidate-{tag}"));
        let chat = "https://chatgpt.com/c/12345678-abcd-4def-9012-123456789abc";
        let digest = chat_digest(chat);
        assert_eq!(candidate_workspace_at(&root, &digest).unwrap(), None);
        save_at(&root, "workspace-03", chat).unwrap();
        assert_eq!(candidate_workspace_at(&root, &digest).unwrap(), Some("workspace-03".into()));
        assert_eq!(helium_workspace_digest(&root, "workspace-03").unwrap(), digest);
        assert!(helium_workspace_digest(&root, "workspace-02").is_err());
        assert_eq!(candidate_workspace_at(&root, &"a".repeat(64)).unwrap(), None);
        assert!(candidate_workspace_at(&root, "invalid").is_err());
        let mut duplicate = read_record_at(&root, "workspace-03").unwrap().unwrap();
        duplicate.workspace_id = "workspace-04".into();
        write_record_at(&root, "workspace-04", &duplicate).unwrap();
        assert_eq!(candidate_workspace_at(&root, &digest).unwrap_err(), "HELIUM_AMBIGUOUS_BOOKMARK");
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn mcp_rollover_snapshot_does_not_require_or_claim_live_browser() {
        let mut nonce=[0u8;16];
        getrandom::getrandom(&mut nonce).unwrap();
        let tag:String=nonce.iter().map(|b|format!("{b:02x}")).collect();
        let root=std::env::temp_dir().join(format!("lp-rollover-snapshot-{tag}"));
        let empty=saved_rollover_status(&root,"workspace-01").unwrap();
        assert_eq!(empty["chatIdentity"],"UNBOUND");
        assert_eq!(empty["sendBlocked"],true);
        let url="https://chatgpt.com/c/12345678-abcd-4def-9012-123456789abc";
        save_at(&root,"workspace-01",url).unwrap();
        let report=saved_rollover_status(&root,"workspace-01").unwrap();
        assert_eq!(report["chatIdentity"],"SAVED_BOOKMARK_ONLY");
        assert_eq!(report["state"],"ACTIVE");
        assert_eq!(report["sendBlocked"],true);
        assert_eq!(report["nextPromptAllowed"],false);
        assert!(!report.to_string().contains(url));
        let before=fs::read(path_at(&root,"workspace-01").unwrap()).unwrap();
        assert_eq!(saved_rollover_status(&root,"workspace-01").unwrap(),report);
        assert_eq!(fs::read(path_at(&root,"workspace-01").unwrap()).unwrap(),before);
        assert_eq!(report["source"],"NATIVE_BOOKMARK_OPERATOR_REPORT");
        assert_eq!(report["sourceVerified"],false);
        assert_eq!(report["resultVerified"],false);
        assert_eq!(report["chatTurnVerified"],false);
        let other="https://chatgpt.com/c/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
        let actual=Url::parse(url).unwrap();
        update_rollover_at(&root,"workspace-01",&actual,"CONFIRM_FULL",None).unwrap();
        let full=saved_rollover_status(&root,"workspace-01").unwrap();
        assert_eq!(full["state"],"FULL_CONFIRMED");
        assert_eq!(full["rolloverPrepared"],true);
        assert_eq!(full["sendBlocked"],true);
        save_at(&root,"workspace-01",other).unwrap();
        let pending=saved_rollover_status(&root,"workspace-01").unwrap();
        assert_eq!(pending["cleanupState"],"PENDING_REVIEW");
        assert_eq!(pending["sendBlocked"],true);
        assert_eq!(pending["nextPromptAllowed"],false);
        assert!(!pending.to_string().contains(url));
        assert!(!pending.to_string().contains(other));
        let _=fs::remove_dir_all(root);
    }

}
