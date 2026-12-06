// Chromium Native Messaging: metadata routes and explicit operator draft read.
// The desktop owns pairing and workspace assignment; no registration or execution authority.
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
#[cfg(windows)]
use tauri::Manager;

const MAX_FRAME: usize = 4096;
// Only a signed draft-read reply may exceed the metadata bound. A native
// draft is at most 12,000 UTF-8 bytes; allow bounded JSON escaping.
const MAX_DRAFT_REPLY_FRAME: usize = 64 * 1024;
const MAX_DRAFT_REPLY_PAYLOAD: usize = 32 * 1024;
const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;

// Match the registered extension ID exactly. The browser launch argument
// is an origin claim, not proof of the calling process or host authentication.
fn matches_extension_origin(expected_id: &str, caller: &str) -> bool {
    expected_id.len() == 32
        && expected_id.bytes().all(|b| (b'a'..=b'p').contains(&b))
        && caller
            .strip_prefix("chrome-extension://")
            .is_some_and(|origin| origin == expected_id
                || origin.strip_suffix('/') == Some(expected_id))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Route {
    tab_id: u32,
    document_id: String,
    // Increasing request ID for every attach on one connection, including SPA
    // navigation that preserves documentId. Host checks freshness, not codec.
    attach_id: u64,
}

impl Route {
    fn valid(&self) -> bool {
        self.tab_id <= i32::MAX as u32
            && !self.document_id.is_empty()
            && self.document_id.len() <= 128
            && self.document_id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
            && (1..=MAX_SAFE_INTEGER).contains(&self.attach_id)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
enum UiHint {
    None,
    Error,
    Limit,
    PossibleUsage,
    PossibleChat,
    NearLimit,
    Switch,
}

#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase", deny_unknown_fields)]
enum Request {
    DraftRead { workspace_id: String },
    WorkspaceTarget,
    WorkspaceResult { request_id: u64, route: Option<Route>, failure: Option<SelectionFailure> },
    Attach { route: Route, chat_digest: String },
    Detach { route: Route },
    UiHint {
        route: Route,
        binding_revision: u64,
        hint: UiHint,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
enum SelectionFailure {
    NoMatchingTab,
    AmbiguousTabs,
    TabCapacity,
    AttachmentUnavailable,
}

impl SelectionFailure {
    fn code(self) -> &'static str {
        match self {
            Self::NoMatchingTab => "HELIUM_NO_MATCHING_TAB",
            Self::AmbiguousTabs => "HELIUM_AMBIGUOUS_TABS",
            Self::TabCapacity => "HELIUM_TAB_CAPACITY",
            Self::AttachmentUnavailable => "HELIUM_ATTACHMENT_UNAVAILABLE",
        }
    }
}

fn valid_chat_digest(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
}

impl Request {
    fn valid(&self) -> bool {
        match self {
            Self::DraftRead { workspace_id } => crate::workspace_id::is_valid(workspace_id),
            Self::WorkspaceTarget => true,
            Self::WorkspaceResult { request_id, route, failure } =>
                (1..=MAX_SAFE_INTEGER).contains(request_id) &&
                (match (route, failure) {
                    (Some(route), None) => route.valid(),
                    (None, Some(_)) => true,
                    _ => false,
                }),
            Self::Attach { route, chat_digest } => route.valid() && valid_chat_digest(chat_digest),
            Self::Detach { route } => route.valid(),
            Self::UiHint { route, binding_revision, .. } =>
                route.valid() && (1..=MAX_SAFE_INTEGER).contains(binding_revision),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum ConnectionStatus {
    Disconnected,
    Connected,
    Error,
}

#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Status {
    route: Route,
    status: ConnectionStatus,
    // Only a host-admitted bound route has a revision. No Boolean grants,
    // transcript, prompt, raw URL, script or arbitrary error text crosses here.
    binding_revision: Option<u64>,
    // Snapshot of the host's canonical bookmark lookup, not admission.
    workspace_candidate: Option<String>,
}

impl Status {
    fn valid(&self) -> bool {
        self.route.valid()
            && self.workspace_candidate.as_deref().is_none_or(crate::workspace_id::is_valid)
            && self.binding_revision.map_or(
                self.status != ConnectionStatus::Connected,
                |revision| (1..=MAX_SAFE_INTEGER).contains(&revision),
            )
    }
}

#[derive(Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
enum Reply {
    Status { value: Status },
    HintIgnored,
}

// Clean EOF between frames is normal disconnect. Partial headers or payloads
// are errors; an invalid frame ends the link rather than resynchronizing.
fn read_payload<R: Read>(reader: &mut R) -> Result<Option<Vec<u8>>, &'static str> {
    let mut header = [0u8; 4];
    loop {
        match reader.read(&mut header[..1]) {
            Ok(0) => return Ok(None),
            Ok(_) => break,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => return Err("HELIUM_READ_FAILED"),
        }
    }
    reader.read_exact(&mut header[1..]).map_err(|_| "HELIUM_READ_FAILED")?;
    let size = u32::from_ne_bytes(header) as usize;
    if size == 0 || size > MAX_FRAME {
        return Err("HELIUM_FRAME_SIZE");
    }
    let mut payload = vec![0u8; size];
    reader.read_exact(&mut payload).map_err(|_| "HELIUM_READ_FAILED")?;
    Ok(Some(payload))
}

fn read_request<R: Read>(reader: &mut R) -> Result<Option<Request>, &'static str> {
    let Some(payload) = read_payload(reader)? else { return Ok(None) };
    // Deserialize directly to the typed schema.
    let request: Request = serde_json::from_slice(&payload).map_err(|_| "HELIUM_INVALID_REQUEST")?;
    if !request.valid() {
        return Err("HELIUM_INVALID_ROUTE");
    }
    Ok(Some(request))
}

fn write_payload<W: Write>(writer: &mut W, payload: &[u8]) -> Result<(), &'static str> {
    write_payload_bounded(writer, payload, MAX_FRAME)
}

fn write_payload_bounded<W: Write>(writer: &mut W, payload: &[u8], limit: usize) -> Result<(), &'static str> {
    if payload.is_empty() || payload.len() > limit {
        return Err("HELIUM_FRAME_SIZE");
    }
    writer.write_all(&(payload.len() as u32).to_ne_bytes())
        .and_then(|_| writer.write_all(payload))
        .and_then(|_| writer.flush())
        .map_err(|_| "HELIUM_WRITE_FAILED")
}

// Only the future host-owned projection may call this encoder. A well-formed
// Connected status is not authentication, receipt verification or admission.
fn write_status<W: Write>(writer: &mut W, status: Status) -> Result<(), &'static str> {
    if !status.valid() {
        return Err("HELIUM_INVALID_ROUTE");
    }
    let payload = serde_json::to_vec(&Reply::Status { value: status })
        .map_err(|_| "HELIUM_SERIALIZE_FAILED")?;
    write_payload(writer, &payload)
}

// One disposable table per authenticated connection. The transport must
// destroy it on disconnect and must never deliver a frame from another port.
// This does not authenticate the port or own durable workspace/chat identity.
const MAX_ROUTES: usize = 10;

#[derive(Default)]
struct ConnectionRoutes {
    entries: std::collections::BTreeMap<u32, RouteEntry>,
    last_attach_id: u64,
    last_binding_revision: u64,
}

struct RouteEntry {
    route: Route,
    chat_digest: String,
    binding: Option<Binding>,
}

#[derive(Clone)]
struct Binding {
    workspace_id: String,
    revision: u64,
    last_hint: Option<UiHint>,
    require_owner: std::sync::Arc<dyn Fn() -> Result<(), &'static str> + Send + Sync>,
}

// Metadata only: never a send, response receipt or execution permission.
#[derive(Debug, PartialEq, Eq)]
struct ChangedHint {
    workspace_id: String,
    binding_revision: u64,
    hint: UiHint,
}

impl ConnectionRoutes {
    // Call only on frames from this connection, after authentication.
    // Every attach ID increases across the port, including same-tab SPA
    // navigation. A rejected capacity request cannot be replayed later.
    fn receive(&mut self, request: Request) -> Result<Option<ChangedHint>, &'static str> {
        if !request.valid() {
            return Err("HELIUM_INVALID_ROUTE");
        }
        match request {
            Request::DraftRead { .. } | Request::WorkspaceTarget | Request::WorkspaceResult { .. } => Ok(None),
            Request::Attach { route, chat_digest } => {
                if route.attach_id <= self.last_attach_id {
                    return Err("HELIUM_STALE_ATTACH");
                }
                self.last_attach_id = route.attach_id;
                if !self.entries.contains_key(&route.tab_id) && self.entries.len() >= MAX_ROUTES {
                    return Err("HELIUM_ROUTE_CAPACITY");
                }
                // Replace, never inherit a binding or a cached hint.
                self.entries.insert(route.tab_id, RouteEntry { route, chat_digest, binding: None });
                Ok(None)
            }
            Request::Detach { route } => {
                self.current(&route)?;
                self.entries.remove(&route.tab_id);
                Ok(None)
            }
            Request::UiHint { route, binding_revision, hint } => {
                let entry = self.current_mut(&route)?;
                let binding = entry.binding.as_mut().ok_or("HELIUM_ROUTE_UNBOUND")?;
                (binding.require_owner)()?;
                if binding.revision != binding_revision {
                    return Err("HELIUM_STALE_BINDING");
                }
                if binding.last_hint == Some(hint) {
                    return Ok(None);
                }
                binding.last_hint = Some(hint);
                Ok(Some(ChangedHint {
                    workspace_id: binding.workspace_id.clone(),
                    binding_revision,
                    hint,
                }))
            }
        }
    }

    fn current(&self, route: &Route) -> Result<&RouteEntry, &'static str> {
        self.entries.get(&route.tab_id)
            .filter(|entry| &entry.route == route)
            .ok_or("HELIUM_STALE_ROUTE")
    }

    fn current_mut(&mut self, route: &Route) -> Result<&mut RouteEntry, &'static str> {
        self.entries.get_mut(&route.tab_id)
            .filter(|entry| &entry.route == route)
            .ok_or("HELIUM_STALE_ROUTE")
    }

    // Host-only input, not a browser message. The caller must first resolve
    // the approved workspace against the canonical conversation owner and
    // reconcile pending work. An unbound route cannot self-assign.
    fn bind(&mut self, route: &Route, workspace_id: &str,
        require_owner: impl Fn() -> Result<(), &'static str> + Send + Sync + 'static) -> Result<Status, &'static str> {
        if !crate::workspace_id::is_valid(workspace_id) {
            return Err("HELIUM_INVALID_WORKSPACE");
        }
        require_owner()?;
        self.current(route)?;
        // Release invalidates ownership, not the browser's attached document.
        // Retire stale bindings before uniqueness checks, without polling.
        for entry in self.entries.values_mut() {
            if entry.binding.as_ref().is_some_and(|binding| (binding.require_owner)().is_err()) {
                entry.binding = None;
            }
        }
        let entry = self.current(route)?;
        if let Some(binding) = &entry.binding {
            if binding.workspace_id != workspace_id {
                return Err("HELIUM_ROUTE_ALREADY_BOUND");
            }
            return self.status(route);
        }
        if self.entries.values().any(|entry| entry.binding.as_ref()
            .is_some_and(|binding| binding.workspace_id == workspace_id)) {
            return Err("HELIUM_WORKSPACE_ALREADY_BOUND");
        }
        let revision = self.last_binding_revision.checked_add(1)
            .filter(|revision| *revision <= MAX_SAFE_INTEGER)
            .ok_or("HELIUM_BINDING_REVISION_EXHAUSTED")?;
        self.current_mut(route)?.binding = Some(Binding {
            workspace_id: workspace_id.into(),
            revision,
            last_hint: None,
            require_owner: std::sync::Arc::new(require_owner),
        });
        self.last_binding_revision = revision;
        self.status(route)
    }

    // This layer deliberately cannot emit Connected. A bound local route
    // is not a supported consumer transport or evidence of reconciliation.
    fn status(&self, route: &Route) -> Result<Status, &'static str> {
        let entry = self.current(route)?;
        Ok(Status {
            route: route.clone(),
            status: ConnectionStatus::Disconnected,
            binding_revision: entry.binding.as_ref()
                .filter(|binding| (binding.require_owner)().is_ok()).map(|binding| binding.revision),
            workspace_candidate: None,
        })
    }

    // Host revocation invalidates the route; it never alters durable chat
    // identity or clears a pending outbox. Reattach needs a new attach ID.
    fn revoke_workspace(&mut self, workspace_id: &str) {
        self.entries.retain(|_, entry| !entry.binding.as_ref()
            .is_some_and(|binding| binding.workspace_id == workspace_id));
    }
}

// One operator-issued, in-memory pairing offer for a single connection.
// The existing desktop host must own issuance, secret display and expiry;
// no browser frame can create an offer. This is not provider authorization.
const PAIR_TTL: std::time::Duration = std::time::Duration::from_secs(120);
// Pairing is independent of workspace selection. An unused authenticated
// connection has the same finite demand window as an unpaired listener.
const UNBOUND_LINK_TTL: std::time::Duration = PAIR_TTL;
const HANDSHAKE_TTL: std::time::Duration = std::time::Duration::from_secs(5);
const MAX_SIGNED_PAYLOAD: usize = 2048;
const PAIR_LABEL: &[u8] = b"lazyprompting-helium-pair-v1";
const FRAME_LABEL: &[u8] = b"lazyprompting-helium-frame-v1";
type PairMac = hmac::Hmac<sha2::Sha256>;
use hmac::Mac;
use std::time::Instant;

fn pair_mac(
    secret: &[u8; 32],
    direction: &[u8],
    extension_id: &str,
    client_nonce: &[u8; 32],
    host_nonce: &[u8; 32],
) -> PairMac {
    let mut mac = PairMac::new_from_slice(secret).expect("HMAC accepts a 32-byte key");
    mac.update(PAIR_LABEL);
    mac.update(&[0]);
    mac.update(direction);
    mac.update(&[0]);
    // Extension ID is exactly 32 ASCII bytes and nonces are fixed length.
    mac.update(extension_id.as_bytes());
    mac.update(client_nonce);
    mac.update(host_nonce);
    mac
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PairHello {
    extension_id: String,
    client_nonce: [u8; 32],
    provision: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PairChallenge {
    host_nonce: [u8; 32],
    host_proof: [u8; 32],
}

// Compact transport-independent representation of the same 256-bit secret.
// RFC 4648 base64url, no padding. No reduced entropy or new dependency.
fn pairing_code(secret: &[u8; 32]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut result = String::with_capacity(43);
    for chunk in secret.chunks(3) {
        let a = chunk[0];
        let b = chunk.get(1).copied().unwrap_or(0);
        let c = chunk.get(2).copied().unwrap_or(0);
        result.push(ALPHABET[(a >> 2) as usize] as char);
        result.push(ALPHABET[(((a & 3) << 4) | (b >> 4)) as usize] as char);
        if chunk.len() > 1 {
            result.push(ALPHABET[(((b & 15) << 2) | (c >> 6)) as usize] as char);
        }
        if chunk.len() > 2 {
            result.push(ALPHABET[(c & 63) as usize] as char);
        }
    }
    result
}

// Provisioning key is separate from both the one-use secret and session key.
// One installation/profile credential; never serialize it to MCP, UI or logs.
struct ProvisionedTrust {
    extension_id: String,
    key: [u8; 32],
}

impl Drop for ProvisionedTrust {
    fn drop(&mut self) { self.key.fill(0); }
}

impl ProvisionedTrust {
    fn offer(&self) -> PairingOffer {
        PairingOffer {
            secret: self.key,
            extension_id: self.extension_id.clone(),
            expires: Instant::now() + PAIR_TTL,
        }
    }
}

// Read the private key generated with the unpacked extension. The installation
// path and exact extension ID are supplied by the local installer/operator.
#[cfg(windows)]
fn connection_trust() -> Result<ProvisionedTrust, &'static str> {
    use std::{fs::File, io::Read, path::PathBuf};

    let directory = std::env::var_os("LAZYPROMPTING_HELIUM_EXTENSION_DIR");
    let extension_id = std::env::var_os("LAZYPROMPTING_HELIUM_EXTENSION_ID");
    let (directory, extension_id) = match (directory, extension_id) {
        (None, None) => return trust_vault::load()?.ok_or("HELIUM_TRUST_NOT_PROVISIONED"),
        (Some(directory), Some(extension_id)) => (PathBuf::from(directory), extension_id),
        _ => return Err("HELIUM_INSTALL_CONFIG_INCOMPLETE"),
    };
    let extension_id = extension_id.into_string().map_err(|_| "HELIUM_INSTALL_CONFIG_INVALID")?;
    if !directory.is_absolute() || wake_url(&extension_id).is_err() {
        return Err("HELIUM_INSTALL_CONFIG_INVALID");
    }

    let path = directory.join("companion").join("native-install-key.bin");
    if !path.is_file() {
        return Err("HELIUM_INSTALL_KEY_UNAVAILABLE");
    }
    let mut file = File::open(path).map_err(|_| "HELIUM_INSTALL_KEY_UNAVAILABLE")?;
    let mut trust = ProvisionedTrust { extension_id, key: [0; 32] };
    file.read_exact(&mut trust.key).map_err(|_| "HELIUM_INSTALL_KEY_INVALID")?;
    if file.read(&mut [0]).map_err(|_| "HELIUM_INSTALL_KEY_INVALID")? != 0 {
        return Err("HELIUM_INSTALL_KEY_INVALID");
    }
    Ok(trust)
}

// Use the existing Windows user credential vault, not a plaintext app file
// or a second application database. Same-user malware is outside this boundary.
#[cfg(windows)]
mod trust_vault {
    use super::*;
    use windows_sys::Win32::Security::Credentials::{
        CredReadW, CredWriteW, CredDeleteW, CredFree, CREDENTIALW,
        CRED_TYPE_GENERIC, CRED_PERSIST_LOCAL_MACHINE,
    };

    fn target() -> Vec<u16> {
        "OpenITStudios/LazyPrompting/HeliumMetadata".encode_utf16().chain(Some(0)).collect()
    }

    pub(super) fn load() -> Result<Option<ProvisionedTrust>, &'static str> {
        let mut raw: *mut CREDENTIALW = std::ptr::null_mut();
        if unsafe { CredReadW(target().as_ptr(), CRED_TYPE_GENERIC, 0, &mut raw) } == 0 {
            return if std::io::Error::last_os_error().raw_os_error() == Some(1168) {
                Ok(None)
            } else { Err("HELIUM_TRUST_UNAVAILABLE") };
        }
        if raw.is_null() { return Err("HELIUM_TRUST_INVALID"); }
        let record = unsafe { &*raw };
        let result = (|| {
            if record.Type != CRED_TYPE_GENERIC || record.Persist != CRED_PERSIST_LOCAL_MACHINE
                || record.CredentialBlobSize != 64 || record.CredentialBlob.is_null() {
                return Err("HELIUM_TRUST_INVALID");
            }
            let bytes = unsafe { std::slice::from_raw_parts(record.CredentialBlob, 64) };
            let id = std::str::from_utf8(&bytes[..32]).map_err(|_| "HELIUM_TRUST_INVALID")?;
            if !matches_extension_origin(id, &format!("chrome-extension://{id}/")) {
                return Err("HELIUM_TRUST_INVALID");
            }
            let mut key = [0; 32];
            key.copy_from_slice(&bytes[32..]);
            Ok(Some(ProvisionedTrust { extension_id: id.into(), key }))
        })();
        unsafe {
            if record.CredentialBlobSize == 64 && !record.CredentialBlob.is_null() {
                std::slice::from_raw_parts_mut(record.CredentialBlob, 64).fill(0);
            }
            CredFree(raw.cast());
        }
        result
    }

    pub(super) fn save(trust: &ProvisionedTrust) -> Result<(), &'static str> {
        // Setup cannot silently replace a different provisioned identity.
        if load()?.is_some() { return Err("HELIUM_TRUST_ALREADY_PROVISIONED"); }
        if !matches_extension_origin(&trust.extension_id, &format!("chrome-extension://{}/", trust.extension_id)) {
            return Err("HELIUM_TRUST_INVALID");
        }
        let mut name = target();
        let mut blob = [0u8; 64];
        blob[..32].copy_from_slice(trust.extension_id.as_bytes());
        blob[32..].copy_from_slice(&trust.key);
        let mut record: CREDENTIALW = unsafe { std::mem::zeroed() };
        record.Type = CRED_TYPE_GENERIC;
        record.TargetName = name.as_mut_ptr();
        record.CredentialBlobSize = blob.len() as u32;
        record.CredentialBlob = blob.as_mut_ptr();
        record.Persist = CRED_PERSIST_LOCAL_MACHINE;
        let ok = unsafe { CredWriteW(&record, 0) } != 0;
        blob.fill(0);
        if ok { Ok(()) } else { Err("HELIUM_TRUST_WRITE_FAILED") }
    }

    pub(super) fn forget() -> Result<(), &'static str> {
        if unsafe { CredDeleteW(target().as_ptr(), CRED_TYPE_GENERIC, 0) } != 0
            || std::io::Error::last_os_error().raw_os_error() == Some(1168) {
            Ok(())
        } else { Err("HELIUM_TRUST_DELETE_FAILED") }
    }
}

struct PairingOffer {
    secret: [u8; 32],
    extension_id: String,
    expires: Instant,
}

impl PairingOffer {
    // The secret is for an operator-only UI, never the native message stream.
    fn issue(extension_id: &str) -> Result<Self, &'static str> {
        if !matches_extension_origin(extension_id, &format!("chrome-extension://{extension_id}/")) {
            return Err("HELIUM_PAIR_ORIGIN");
        }
        let mut secret = [0; 32];
        getrandom::getrandom(&mut secret).map_err(|_| "HELIUM_PAIR_ENTROPY")?;
        Ok(Self { secret, extension_id: extension_id.into(), expires: Instant::now() + PAIR_TTL })
    }

    fn operator_code(&self) -> Result<String, &'static str> {
        if Instant::now() >= self.expires {
            return Err("HELIUM_PAIR_EXPIRED");
        }
        Ok(pairing_code(&self.secret))
    }

    // Consumes the offer even on failure. Origin syntax alone is not proof.
    fn challenge(self, origin: &str, hello: PairHello) -> Result<(PendingProof, PairChallenge), &'static str> {
        if Instant::now() >= self.expires {
            return Err("HELIUM_PAIR_EXPIRED");
        }
        if hello.extension_id != self.extension_id
            || !matches_extension_origin(&self.extension_id, origin) {
            return Err("HELIUM_PAIR_ORIGIN");
        }
        let mut host_nonce = [0; 32];
        getrandom::getrandom(&mut host_nonce).map_err(|_| "HELIUM_PAIR_ENTROPY")?;
        let host_proof = pair_mac(&self.secret, b"host-proof", &self.extension_id,
            &hello.client_nonce, &host_nonce).finalize().into_bytes().into();
        let deadline = self.expires.min(Instant::now() + HANDSHAKE_TTL);
        Ok((PendingProof { offer: self, hello, host_nonce, deadline },
            PairChallenge { host_nonce, host_proof }))
    }
}

impl Drop for PairingOffer {
    fn drop(&mut self) {
        self.secret.fill(0);
    }
}

struct PendingProof {
    offer: PairingOffer,
    hello: PairHello,
    host_nonce: [u8; 32],
    deadline: Instant,
}

impl PendingProof {
    // The peer must first verify the host proof. Only this consuming method
    // can create a session; there is no browser-supplied authenticated flag.
    fn finish(self, proof: &[u8; 32]) -> Result<PairedRoutes, &'static str> {
        self.finish_with_trust(proof, false).map(|(routes, _)| routes)
    }

    fn finish_with_trust(self, proof: &[u8; 32], provision: bool)
        -> Result<(PairedRoutes, Option<ProvisionedTrust>), &'static str> {
        if Instant::now() >= self.deadline {
            return Err("HELIUM_PAIR_EXPIRED");
        }
        pair_mac(&self.offer.secret, b"client-proof", &self.offer.extension_id,
            &self.hello.client_nonce, &self.host_nonce)
            .verify_slice(proof).map_err(|_| "HELIUM_PAIR_PROOF")?;
        let key = pair_mac(&self.offer.secret, b"session-key", &self.offer.extension_id,
            &self.hello.client_nonce, &self.host_nonce).finalize().into_bytes().into();
        let trust = provision.then(|| ProvisionedTrust {
            extension_id: self.offer.extension_id.clone(),
            key: pair_mac(&self.offer.secret, b"provision-key", &self.offer.extension_id,
                &self.hello.client_nonce, &self.host_nonce).finalize().into_bytes().into(),
        });
        Ok((PairedRoutes { key, incoming: 0, outgoing: 0, routes: ConnectionRoutes::default(), closed: false }, trust))
    }
}

// MAC covers the exact UTF-8 payload, not reserialized JSON. The fixed
// direction and sequence prevent reflection, replay and cross-port reuse.
// HMAC provides integrity/authentication, not payload confidentiality.
fn frame_mac(key: &[u8; 32], direction: &[u8], seq: u64, payload: &str) -> PairMac {
    let mut mac = PairMac::new_from_slice(key).expect("HMAC accepts a 32-byte key");
    mac.update(FRAME_LABEL);
    mac.update(&[0]);
    mac.update(direction);
    mac.update(&[0]);
    mac.update(&seq.to_be_bytes());
    mac.update(payload.as_bytes());
    mac
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SignedMetadata {
    seq: u64,
    payload: String,
    mac: [u8; 32],
}

struct PairedRoutes {
    key: [u8; 32],
    incoming: u64,
    outgoing: u64,
    routes: ConnectionRoutes,
    closed: bool,
}

impl PairedRoutes {
    // Consume only authenticated, exact-sequence metadata. All integrity or
    // parsing failures retire the session and discard routes. The transport
    // must bound the outer frame before allocation and close the actual port.
    fn receive(&mut self, bytes: &[u8]) -> Result<Option<ChangedHint>, &'static str> {
        if self.closed {
            return Err("HELIUM_LINK_CLOSED");
        }
        let result = self.receive_inner(bytes);
        if result.is_err() {
            self.close();
        }
        result
    }

    fn receive_inner(&mut self, bytes: &[u8]) -> Result<Option<ChangedHint>, &'static str> {
        if bytes.is_empty() || bytes.len() > MAX_FRAME {
            return Err("HELIUM_FRAME_SIZE");
        }
        let frame: SignedMetadata = serde_json::from_slice(bytes)
            .map_err(|_| "HELIUM_SIGNED_FRAME")?;
        if frame.seq != self.incoming + 1 || frame.seq > MAX_SAFE_INTEGER
            || frame.payload.is_empty() || frame.payload.len() > MAX_SIGNED_PAYLOAD {
            return Err("HELIUM_SIGNED_SEQUENCE");
        }
        frame_mac(&self.key, b"client-to-host", frame.seq, &frame.payload)
            .verify_slice(&frame.mac).map_err(|_| "HELIUM_SIGNED_PROOF")?;
        let request: Request = serde_json::from_str(&frame.payload)
            .map_err(|_| "HELIUM_INVALID_REQUEST")?;
        self.incoming = frame.seq;
        // Lease release or navigation can race a queued advisory. Once
        // authenticated and validated, consume that frame without losing other tabs.
        if matches!(&request, Request::UiHint { .. }) && request.valid() {
            return Ok(self.routes.receive(request).unwrap_or(None));
        }
        self.routes.receive(request)
    }

    // Host-only binding still requires canonical conversation/outbox review
    // by the caller. This module cannot grant execution or project Connected.
    #[cfg(test)]
    fn bind(&mut self, route: &Route, workspace_id: &str) -> Result<Status, &'static str> {
        if self.closed {
            return Err("HELIUM_LINK_CLOSED");
        }
        self.routes.bind(route, workspace_id, || Ok(()))
    }

    fn status(&self, route: &Route) -> Result<Status, &'static str> {
        if self.closed {
            return Err("HELIUM_LINK_CLOSED");
        }
        self.routes.status(route)
    }

    fn seal_status(&mut self, route: &Route) -> Result<Vec<u8>, &'static str> {
        let status = self.status(route)?;
        self.seal(&Reply::Status { value: status })
    }

    fn seal<T: Serialize>(&mut self, reply: &T) -> Result<Vec<u8>, &'static str> {
        self.seal_bounded(reply, MAX_SIGNED_PAYLOAD, MAX_FRAME)
    }

    fn seal_bounded<T: Serialize>(&mut self, reply: &T, payload_limit: usize, frame_limit: usize)
        -> Result<Vec<u8>, &'static str> {
        if self.closed {
            return Err("HELIUM_LINK_CLOSED");
        }
        let result = (|| {
            let payload = serde_json::to_string(reply)
                .map_err(|_| "HELIUM_SERIALIZE_FAILED")?;
            let seq = self.outgoing + 1;
            if seq > MAX_SAFE_INTEGER || payload.len() > payload_limit {
                return Err("HELIUM_SIGNED_SEQUENCE");
            }
            let mac = frame_mac(&self.key, b"host-to-client", seq, &payload)
                .finalize().into_bytes().into();
            let bytes = serde_json::to_vec(&SignedMetadata { seq, payload, mac })
                .map_err(|_| "HELIUM_SERIALIZE_FAILED")?;
            if bytes.len() > frame_limit {
                return Err("HELIUM_FRAME_SIZE");
            }
            self.outgoing = seq;
            Ok(bytes)
        })();
        if result.is_err() {
            self.close();
        }
        result
    }

    // One request/response. Only the authenticated exact attach can ask
    // the existing bookmark owner for a read-only candidate. Reconciliation
    // and a host-approved binding remain separate; no revision is issued.
    fn exchange(&mut self, bytes: &[u8]) -> Result<Vec<u8>, &'static str> {
        self.exchange_with(bytes, |_| None)
    }

    fn exchange_with(&mut self, bytes: &[u8],
        candidate: impl FnOnce(&str) -> Option<String>) -> Result<Vec<u8>, &'static str> {
        self.exchange_selected(bytes, candidate, |_, _| Err("HELIUM_SELECTION_UNAVAILABLE"))
    }

    fn exchange_selected(&mut self, bytes: &[u8],
        candidate: impl FnOnce(&str) -> Option<String>,
        selection: impl FnOnce(&mut ConnectionRoutes, Request) -> Result<serde_json::Value, &'static str>)
        -> Result<Vec<u8>, &'static str> {
        self.receive(bytes)?;
        let frame: SignedMetadata = serde_json::from_slice(bytes)
            .map_err(|_| "HELIUM_SIGNED_FRAME")?;
        match serde_json::from_str::<Request>(&frame.payload)
            .map_err(|_| "HELIUM_INVALID_REQUEST")? {
            request @ Request::DraftRead { .. } => {
                let response = selection(&mut self.routes, request)?;
                self.seal_bounded(&response, MAX_DRAFT_REPLY_PAYLOAD, MAX_DRAFT_REPLY_FRAME)
            }
            request @ (Request::WorkspaceTarget | Request::WorkspaceResult { .. }) => {
                let response = selection(&mut self.routes, request)?;
                self.seal(&response)
            }
            Request::Attach { route, chat_digest } => {
                let mut status = self.status(&route)?;
                status.workspace_candidate = candidate(&chat_digest)
                    .filter(|id| crate::workspace_id::is_valid(id));
                self.seal(&Reply::Status { value: status })
            }
            Request::UiHint { route, binding_revision, .. } => {
                match self.status(&route) {
                    Ok(value) if value.binding_revision == Some(binding_revision) =>
                        self.seal(&Reply::Status { value }),
                    _ => self.seal(&Reply::HintIgnored),
                }
            }
            Request::Detach { route } => self.seal(&serde_json::json!({"type":"detached","route":route})),
        }
    }

    fn revoke_workspace(&mut self, workspace_id: &str) {
        self.routes.revoke_workspace(workspace_id);
    }

    fn close(&mut self) {
        self.closed = true;
        self.key.fill(0);
        self.routes = ConnectionRoutes::default();
    }
}

impl Drop for PairedRoutes {
    fn drop(&mut self) {
        self.close();
    }
}

// Windows local metadata transport. Reuse the existing logon-SID protected
// named-pipe constructor, but never the privileged MCP or gateway pipe.
#[cfg(windows)]
fn metadata_pipe_name(provision: bool) -> Result<String, &'static str> {
    let mut session = 0;
    if unsafe {
        windows_sys::Win32::System::RemoteDesktop::ProcessIdToSessionId(
            std::process::id(), &mut session,
        )
    } == 0 {
        return Err("HELIUM_WINDOWS_SESSION");
    }
    // Disjoint from the existing MCP u128::MAX - session namespace.
    Ok(format!(r"\\.\pipe\lazyprompting-{:032x}",
        u128::MAX - ((if provision { 1u128 } else { 2u128 }) << 64) - u128::from(session)))
}

#[cfg(windows)]
async fn read_pipe_payload<R: tokio::io::AsyncRead + Unpin>(
    pipe: &mut R,
) -> Result<Vec<u8>, &'static str> {
    read_pipe_payload_bounded(pipe, MAX_FRAME).await
}

#[cfg(windows)]
async fn read_pipe_payload_bounded<R: tokio::io::AsyncRead + Unpin>(
    pipe: &mut R, limit: usize,
) -> Result<Vec<u8>, &'static str> {
    use tokio::io::AsyncReadExt;
    let mut header = [0u8; 4];
    // No heartbeat or idle timeout. Bound a partial frame once it starts.
    pipe.read_exact(&mut header[..1]).await.map_err(|_| "HELIUM_PIPE_READ")?;
    tokio::time::timeout(HANDSHAKE_TTL, async {
        pipe.read_exact(&mut header[1..]).await.map_err(|_| "HELIUM_PIPE_READ")?;
        let size = u32::from_ne_bytes(header) as usize;
        if size == 0 || size > limit {
            return Err("HELIUM_FRAME_SIZE");
        }
        let mut payload = vec![0; size];
        pipe.read_exact(&mut payload).await.map_err(|_| "HELIUM_PIPE_READ")?;
        Ok(payload)
    }).await.map_err(|_| "HELIUM_PIPE_TIMEOUT")?
}

#[cfg(windows)]
async fn write_pipe_payload<W: tokio::io::AsyncWrite + Unpin>(
    pipe: &mut W, bytes: &[u8],
) -> Result<(), &'static str> {
    write_pipe_payload_bounded(pipe, bytes, MAX_FRAME).await
}

#[cfg(windows)]
async fn write_pipe_payload_bounded<W: tokio::io::AsyncWrite + Unpin>(
    pipe: &mut W, bytes: &[u8], limit: usize,
) -> Result<(), &'static str> {
    use tokio::io::AsyncWriteExt;
    if bytes.is_empty() || bytes.len() > limit {
        return Err("HELIUM_FRAME_SIZE");
    }
    tokio::time::timeout(HANDSHAKE_TTL, async {
        pipe.write_all(&(bytes.len() as u32).to_ne_bytes()).await
            .map_err(|_| "HELIUM_PIPE_WRITE")?;
        pipe.write_all(bytes).await.map_err(|_| "HELIUM_PIPE_WRITE")?;
        pipe.flush().await.map_err(|_| "HELIUM_PIPE_WRITE")
    }).await.map_err(|_| "HELIUM_PIPE_TIMEOUT")?
}

// Explicit installation-local configuration. No browser discovery or shell
// execution; never launch another engine or a guessed/new profile. The path
// is an operator/installer choice, not proof of browser identity.
#[cfg(windows)]
struct BrowserActivation {
    executable: std::path::PathBuf,
    user_data: std::path::PathBuf,
    profile: String,
}

fn regular_profile_name(name: &str) -> bool {
    name == "Default" || name.strip_prefix("Profile ").is_some_and(|n|
        !n.is_empty() && n.len() <= 6 && n.bytes().all(|b| b.is_ascii_digit()))
}

fn wake_url(extension_id: &str) -> Result<String, &'static str> {
    let origin = format!("chrome-extension://{extension_id}/");
    if !matches_extension_origin(extension_id, &origin) {
        return Err("HELIUM_PAIR_ORIGIN");
    }
    Ok(format!("{origin}companion/wake.html"))
}

#[cfg(windows)]
impl BrowserActivation {
    fn configured() -> Result<Option<Self>, &'static str> {
        use std::path::PathBuf;
        let exe = std::env::var_os("LAZYPROMPTING_HELIUM_EXE");
        let profile = std::env::var_os("LAZYPROMPTING_HELIUM_PROFILE_DIR");
        let (exe, profile) = match (exe, profile) {
            (None, None) => return Ok(None),
            (Some(exe), Some(profile)) => (PathBuf::from(exe), PathBuf::from(profile)),
            _ => return Err("HELIUM_BROWSER_CONFIG_INCOMPLETE"),
        };
        if !exe.is_absolute() || !profile.is_absolute() {
            return Err("HELIUM_BROWSER_CONFIG_INVALID");
        }
        let exe = dunce::canonicalize(exe).map_err(|_| "HELIUM_EXECUTABLE_UNAVAILABLE")?;
        let resolved_profile =
            dunce::canonicalize(&profile).map_err(|_| "HELIUM_PROFILE_UNAVAILABLE")?;
        if !exe.is_file() || !exe.file_name().and_then(|name| name.to_str())
            .is_some_and(|name| name.eq_ignore_ascii_case("chrome.exe")
                || name.eq_ignore_ascii_case("helium.exe")) {
            return Err("HELIUM_EXECUTABLE_INVALID");
        }
        let name = profile.file_name().and_then(|name| name.to_str())
            .filter(|name| regular_profile_name(name)).ok_or("HELIUM_PROFILE_INVALID")?;
        // Check existence only. Do not read, copy or modify browser data.
        let user_data = profile.parent().ok_or("HELIUM_PROFILE_INVALID")?;
        let resolved_user_data = resolved_profile.parent().ok_or("HELIUM_PROFILE_INVALID")?;
        if resolved_profile.file_name() != profile.file_name()
            || dunce::canonicalize(user_data).ok().as_deref() != Some(resolved_user_data)
        {
            return Err("HELIUM_PROFILE_INVALID");
        }
        if !resolved_profile.is_dir() || !resolved_profile.join("Preferences").is_file()
            || !user_data.join("Local State").is_file() {
            return Err("HELIUM_PROFILE_UNAVAILABLE");
        }
        // Helium's running instance uses the supplied user-data path for
        // command forwarding. Preserve its spelling, including Windows 8.3 names.
        Ok(Some(Self { executable: exe, user_data: user_data.to_owned(), profile: name.into() }))
    }

    fn wake(&self, extension_id: &str) -> Result<(), &'static str> {
        use std::{ffi::OsString, process::{Command, Stdio}};
        let mut user_data = OsString::from("--user-data-dir=");
        user_data.push(&self.user_data);
        let url = wake_url(extension_id)?;
        // Only a fixed extension-owned page. No arbitrary MCP URL/flags,
        // profile creation, credentials, debugging port or chat website navigation.
        Command::new(&self.executable)
            .arg(user_data)
            .arg(format!("--profile-directory={}", self.profile))
            .arg(url)
            .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
            .spawn().map_err(|_| "HELIUM_BROWSER_ACTIVATION_FAILED")?;
        Ok(())
    }
}

#[cfg(windows)]
pub(crate) struct HeliumLink {
    state: std::sync::Mutex<LinkState>,
    binding_slots: tokio::sync::Semaphore,
    binding_turn: tokio::sync::Mutex<()>,
}

#[cfg(windows)]
impl Default for HeliumLink {
    fn default() -> Self {
        Self {
            state: Default::default(),
            binding_slots: tokio::sync::Semaphore::new(MAX_ROUTES),
            binding_turn: Default::default(),
        }
    }
}

#[cfg(windows)]
#[derive(Default)]
struct LinkState {
    active: Option<ActiveLink>,
    // An in-flight preflight belongs to the disconnect/forget lifetime
    // in which it started, even before an ActiveLink exists.
    lifetime: std::sync::Arc<()>,
}

#[cfg(windows)]
impl LinkState {
    fn require_current(&self, lifetime: &std::sync::Arc<()>) -> Result<(), &'static str> {
        if std::sync::Arc::ptr_eq(&self.lifetime, lifetime) {
            Ok(())
        } else {
            Err("HELIUM_LINK_CLOSED")
        }
    }

    fn invalidate(&mut self) {
        self.lifetime = std::sync::Arc::new(());
    }
}

// One transient, host-selected attach request on the active link. The
// digest is a bookmark snapshot, never durable authority or a new registry.
#[cfg(windows)]
const SELECTION_TTL: std::time::Duration = std::time::Duration::from_secs(30);
const BINDING_QUEUE_TTL: std::time::Duration = std::time::Duration::from_secs(45);
#[cfg(windows)]
type SelectionSlot = std::sync::Arc<std::sync::Mutex<Option<SelectionDemand>>>;

#[cfg(windows)]
struct SelectionDemand {
    id: u64,
    workspace: String,
    digest: String,
    deadline: Instant,
    offered: bool,
    require_owner: Box<dyn Fn() -> Result<(), &'static str> + Send + Sync>,
    completed: tokio::sync::oneshot::Sender<Result<u64, &'static str>>,
}

#[cfg(windows)]
type SelectionCompletion = (
    tokio::sync::oneshot::Sender<Result<u64, &'static str>>,
    Result<u64, &'static str>,
);

#[cfg(windows)]
fn handle_selection(slot: &SelectionSlot, routes: &mut ConnectionRoutes, request: Request,
    completion: &mut Option<SelectionCompletion>,
    candidate: impl FnOnce(&str) -> Option<String>) -> Result<serde_json::Value, &'static str> {
    use serde_json::json;
    let mut pending = slot.lock().map_err(|_| "HELIUM_SELECTION_BUSY")?;
    if pending.as_ref().is_some_and(|demand| Instant::now() >= demand.deadline || demand.completed.is_closed()) {
        if let Some(demand) = pending.take() {
            let _ = demand.completed.send(Err("HELIUM_SELECTION_TIMEOUT"));
        }
    }
    match request {
        Request::WorkspaceTarget => {
            if let Some(reason) = pending.as_ref().and_then(|demand| (demand.require_owner)().err()) {
                if let Some(demand) = pending.take() { let _ = demand.completed.send(Err(reason)); }
            }
            let value = pending.as_mut().filter(|demand| !demand.offered).map(|demand| {
                demand.offered = true;
                json!({"requestId":demand.id,"chatDigest":demand.digest})
            });
            Ok(json!({"type":"workspaceTarget","value":value}))
        }
        Request::WorkspaceResult { request_id, route, failure } => {
            if !pending.as_ref().is_some_and(|demand| demand.id == request_id && demand.offered) {
                return Ok(json!({"type":"workspaceResult","requestId":request_id,"status":"STALE","bindingRevision":null}));
            }
            let demand = pending.take().ok_or("HELIUM_SELECTION_UNAVAILABLE")?;
            let result = (|| {
                (demand.require_owner)()?;
                if let Some(failure) = failure { return Err(failure.code()); }
                let route = route.ok_or("HELIUM_ATTACHMENT_UNAVAILABLE")?;
                let entry = routes.current(&route)?;
                // The earlier recovery snapshot is not an execution grant.
                // Recheck the live route and saved identity before binding.
                if entry.chat_digest != demand.digest ||
                    candidate(&entry.chat_digest).as_deref() != Some(demand.workspace.as_str()) {
                    return Err("HELIUM_BOOKMARK_MISMATCH");
                }
                if Instant::now() >= demand.deadline || demand.completed.is_closed() {
                    return Err("HELIUM_SELECTION_TIMEOUT");
                }
                routes.bind(&route, &demand.workspace, demand.require_owner)?.binding_revision
                    .ok_or("HELIUM_BINDING_UNAVAILABLE")
            })();
            let status = if result.is_ok() { "BOUND_METADATA_ONLY" } else { "BLOCKED" };
            let revision = result.as_ref().ok().copied();
            // The MCP waiter must not receive a binding revision before
            // its observation snapshot has been published by the frame owner.
            *completion = Some((demand.completed, result));
            Ok(json!({"type":"workspaceResult","requestId":request_id,"status":status,
                "bindingRevision":revision}))
        }
        _ => Err("HELIUM_INVALID_REQUEST"),
    }
}

#[cfg(windows)]
struct ActiveLink {
    task: tokio::task::JoinHandle<()>,
    paired: std::sync::Arc<std::sync::atomic::AtomicBool>,
    companion_timed_out: std::sync::Arc<std::sync::atomic::AtomicBool>,
    observations: Observations,
    closing: bool,
    selection: SelectionSlot,
    next_selection_id: u64,
}

#[cfg(windows)]
type Observations = std::sync::Arc<std::sync::Mutex<Vec<Binding>>>;

#[cfg(windows)]
fn publish_observations(observations: &Observations, routes: &ConnectionRoutes,
    completion: Option<SelectionCompletion>) -> Result<(), &'static str> {
    {
        let mut snapshot = observations.lock().map_err(|_| "HELIUM_LINK_BUSY")?;
        snapshot.clear();
        snapshot.extend(routes.entries.values().filter_map(|entry| entry.binding.clone()));
    }
    if let Some((sender, result)) = completion {
        let _ = sender.send(result);
    }
    Ok(())
}

#[cfg(windows)]
fn cancel_selection(selection: &SelectionSlot) {
    if let Ok(mut pending) = selection.lock() {
        if let Some(demand) = pending.take() {
            let _ = demand.completed.send(Err("HELIUM_LINK_CLOSED"));
        }
    }
}

#[cfg(windows)]
impl ActiveLink {
    fn close(&mut self) {
        self.closing = true;
        self.paired.store(false, std::sync::atomic::Ordering::Release);
        self.task.abort();
        cancel_selection(&self.selection);
    }
}

#[cfg(windows)]
impl HeliumLink {
    pub(crate) fn observe_workspace(&self, workspace: &str) -> Result<serde_json::Value, &'static str> {
        let state = self.state.lock().map_err(|_| "HELIUM_LINK_BUSY")?;
        Self::observe_workspace_at(state.active.as_ref(), workspace)
    }

    // Shared read-side lease check. The desktop projection must not invent
    // another route registry or acquire an MCP caller's workspace lease.
    fn observe_workspace_at(active: Option<&ActiveLink>, workspace: &str)
        -> Result<serde_json::Value, &'static str> {
        let link = active
            .filter(|link| Self::active_status(Some(link)) == "PAIRED_METADATA_ONLY")
            .ok_or("HELIUM_LINK_UNAVAILABLE")?;
        let observations = link.observations.lock().map_err(|_| "HELIUM_LINK_BUSY")?;
        let binding = observations.iter().find(|binding| binding.workspace_id == workspace)
            .ok_or("HELIUM_ROUTE_UNBOUND")?;
        (binding.require_owner)()?;
        Ok(serde_json::json!({
            "workspaceId": workspace, "status": "BOUND_METADATA_ONLY",
            "localBindingRevision": binding.revision, "advisory": binding.last_hint,
            "automationEnabled": false
        }))
    }

    // Revisions are connection-scoped. A replacement link may reuse the
    // same numeric revision; the original selection slot identifies the
    // exact connection without allocating another lifetime or registry.
    fn require_selection_current(active: Option<&ActiveLink>, selection: &SelectionSlot,
        workspace: &str, revision: u64) -> Result<(), &'static str> {
        let link = active.filter(|link| std::sync::Arc::ptr_eq(&link.selection, selection))
            .ok_or("HELIUM_LINK_CLOSED")?;
        let observed = Self::observe_workspace_at(Some(link), workspace)?;
        if observed["localBindingRevision"].as_u64() != Some(revision) {
            return Err("HELIUM_STALE_BINDING");
        }
        Ok(())
    }

    // Same read-only projection for desktop UI and authenticated MCP clients.
    // No registration, credential, route identity or provider authority.
    pub(crate) fn status(&self) -> Result<&'static str, &'static str> {
        let state = self.state.lock().map_err(|_| "HELIUM_LINK_BUSY")?;
        Ok(Self::status_at(state.active.as_ref()))
    }

    fn status_at(active: Option<&ActiveLink>) -> &'static str {
        if active.is_some_and(|link| {
            !link.closing && link.task.is_finished()
                && link.companion_timed_out.load(std::sync::atomic::Ordering::Acquire)
        }) {
            return "COMPANION_NO_RESPONSE";
        }
        Self::active_status(active)
    }

    // Main-window diagnostic only. Link and route are sampled under the
    // same active-link lock, but the result is not a durable or atomic
    // session/admission receipt. Redact the revision, route and advisory.
    fn workspace_status(&self, workspace: &str) -> Result<serde_json::Value, &'static str> {
        if !crate::workspace_id::is_valid(workspace) {
            return Err("INVALID_WORKSPACE");
        }
        let state = self.state.lock().map_err(|_| "HELIUM_LINK_BUSY")?;
        let active = state.active.as_ref();
        let link_status = Self::status_at(active);
        let binding_status = if link_status != "PAIRED_METADATA_ONLY" {
            "LINK_UNAVAILABLE"
        } else {
            match Self::observe_workspace_at(active, workspace) {
                Ok(_) => "BOUND_METADATA_ONLY",
                Err("HELIUM_ROUTE_UNBOUND") => "UNBOUND",
                Err("GOAL_LEASE_REQUIRED" | "WORKSPACE_OWNED_BY_OTHER_CLIENT") => "STALE",
                Err("HELIUM_LINK_UNAVAILABLE") => "LINK_UNAVAILABLE",
                Err(_) => "UNAVAILABLE",
            }
        };
        Ok(serde_json::json!({
            "source":"NATIVE_HELIUM_METADATA_STATUS",
            "workspaceId":workspace,"linkStatus":link_status,
            "bindingStatus":binding_status,
            "automationEnabled":false,"nextPromptAllowed":false
        }))
    }

    fn active_status(link: Option<&ActiveLink>) -> &'static str {
        match link {
            Some(link) if !link.closing && !link.task.is_finished() && link.paired.load(std::sync::atomic::Ordering::Acquire) => "PAIRED_METADATA_ONLY",
            Some(link) if !link.task.is_finished() => "PAIRING_OR_CLOSING",
            _ => "DISCONNECTED",
        }
    }

    // Begin only after explicit setup or an authenticated demand. The
    // credential never leaves this owner; both entrypoints share one task.
    fn begin(&self, app: &tauri::AppHandle, offer: PairingOffer, provision: bool) -> Result<(), &'static str> {
        let mut state = self.state.lock().map_err(|_| "HELIUM_LINK_BUSY")?;
        Self::begin_locked(&mut state.active, app, offer, provision)
    }

    fn begin_locked(slot: &mut Option<ActiveLink>, app: &tauri::AppHandle, offer: PairingOffer, provision: bool)
        -> Result<(), &'static str> {
        if slot.as_ref().is_some_and(|link| !link.task.is_finished()) {
            return Err("HELIUM_LINK_ALREADY_ACTIVE");
        }
        if provision && trust_vault::load()?.is_some() {
            return Err("HELIUM_TRUST_ALREADY_PROVISIONED");
        }
        let bookmarks = app.path().app_local_data_dir()
            .map_err(|_| "BOOKMARK_DATA_DIR_UNAVAILABLE")?.join("chat-bookmarks");
        let name = metadata_pipe_name(provision)?;
        let listener = crate::native_ipc_pipe::NativePipeListener::bind(&name)
            .map_err(|_| "HELIUM_PIPE_UNAVAILABLE")?;
        let paired = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let flag = paired.clone();
        let companion_timed_out = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let timeout = companion_timed_out.clone();
        let selection: SelectionSlot = Default::default();
        let task_selection = selection.clone();
        let observations: Observations = Default::default();
        let task_observations = observations.clone();
        let app = app.clone();
        let task = tokio::spawn(async move {
            let result = serve_pairing(listener.server, offer, provision, flag.clone(), bookmarks, task_selection.clone(), task_observations, app).await;
            timeout.store(result == Err("HELIUM_COMPANION_NO_RESPONSE"), std::sync::atomic::Ordering::Release);
            flag.store(false, std::sync::atomic::Ordering::Release);
            cancel_selection(&task_selection);
        });
        *slot = Some(ActiveLink { task, paired, companion_timed_out, observations, closing: false, selection, next_selection_id: 0 });
        Ok(())
    }

    // Noninteractive metadata-only demand. Launch the configured extension
    // page once, if configured. A signed browser handshake is still required.
    pub(crate) fn ensure(&self, app: &tauri::AppHandle) -> Result<&'static str, &'static str> {
        // Hold the same lock across lookup and listener creation: Forget
        // cannot revoke a key and then race with a stale loaded credential.
        let mut state = self.state.lock().map_err(|_| "HELIUM_LINK_BUSY")?;
        let slot = &mut state.active;
        let status = Self::active_status(slot.as_ref());
        if status != "DISCONNECTED" {
            return Ok(status);
        }
        let trust = connection_trust()?;
        let activation = BrowserActivation::configured()?;
        Self::begin_locked(slot, app, trust.offer(), false)?;
        if let Some(browser) = activation {
            if let Err(error) = browser.wake(&trust.extension_id) {
                if let Some(link) = slot.as_mut() {
                    link.close();
                }
                return Err(error);
            }
            return Ok("BROWSER_ACTIVATION_REQUESTED");
        }
        // Optional manual/event-driven access remains available when the
        // installer has not configured the automatic activation target.
        Ok("WAITING_FOR_BROWSER_EVENT")
    }

    // Select one saved workspace after read-only recovery preflight. Await a
    // signed current-route receipt and issue a local binding revision.
    pub(crate) async fn ensure_workspace(&self, app: &tauri::AppHandle, workspace: &str,
        require_owner: impl Fn() -> Result<(), &'static str> + Send + Sync + 'static)
        -> Result<u64, &'static str> {
        if !crate::workspace_id::is_valid(workspace) { return Err("INVALID_WORKSPACE"); }
        let lifetime = self.state.lock().map_err(|_| "HELIUM_LINK_BUSY")?.lifetime.clone();
        let _slot = self.binding_slots.try_acquire().map_err(|_| "HELIUM_BINDING_QUEUE_FULL")?;
        let _turn = tokio::time::timeout(BINDING_QUEUE_TTL, self.binding_turn.lock())
            .await.map_err(|_| "HELIUM_BINDING_QUEUE_TIMEOUT")?;
        // Check again at the head of the queue, before any bookmark read,
        // preflight or browser wake. An old lease cannot resume after STOP.
        self.state.lock().map_err(|_| "HELIUM_LINK_BUSY")?.require_current(&lifetime)?;
        require_owner()?;
        let bookmarks = app.path().app_local_data_dir()
            .map_err(|_| "BOOKMARK_DATA_DIR_UNAVAILABLE")?.join("chat-bookmarks");
        let digest = crate::chat_bookmarks::helium_workspace_digest(&bookmarks, workspace)
            .map_err(|_| "HELIUM_BOOKMARK_UNAVAILABLE")?;
        let browser = BrowserActivation::configured()?.ok_or("HELIUM_BROWSER_NOT_CONFIGURED")?;
        require_owner()?;
        crate::workspace_goal_native::helium_binding_preflight(app, workspace).await?;
        require_owner()?;
        let (selection, id, completed) = {
            let mut state = self.state.lock().map_err(|_| "HELIUM_LINK_BUSY")?;
            state.require_current(&lifetime)?;
            let active = &mut state.active;
            let trust = connection_trust()?;
            let status = Self::active_status(active.as_ref());
            if status == "PAIRING_OR_CLOSING" { return Err("HELIUM_LINK_BUSY"); }
            let created = status == "DISCONNECTED";
            if created { Self::begin_locked(active, app, trust.offer(), false)?; }
            let link = active.as_mut().ok_or("HELIUM_LINK_CLOSED")?;
            let selection = link.selection.clone();
            let mut pending = selection.lock().map_err(|_| "HELIUM_SELECTION_BUSY")?;
            if pending.as_ref().is_some_and(|demand|
                Instant::now() >= demand.deadline || demand.completed.is_closed()) {
                pending.take();
            }
            if pending.is_some() { return Err("HELIUM_SELECTION_BUSY"); }
            let id = link.next_selection_id.checked_add(1)
                .filter(|n| *n <= MAX_SAFE_INTEGER).ok_or("HELIUM_SELECTION_EXHAUSTED")?;
            link.next_selection_id = id;
            let (send, receive) = tokio::sync::oneshot::channel();
            *pending = Some(SelectionDemand { id, workspace: workspace.into(), digest,
                deadline: Instant::now() + SELECTION_TTL, offered: false,
                require_owner: Box::new(require_owner), completed: send });
            if let Err(error) = browser.wake(&trust.extension_id) {
                pending.take();
                drop(pending);
                if created {
                    link.close();
                }
                return Err(error);
            }
            drop(pending);
            (selection, id, receive)
        };
        let result = tokio::time::timeout(SELECTION_TTL, completed).await;
        if let Ok(mut pending) = selection.lock() {
            if pending.as_ref().is_some_and(|demand| demand.id == id) { pending.take(); }
        }
        // Explicit disconnect and natural link replacement both invalidate
        // old receipts. Check the exact published revision before returning.
        // This remains a metadata snapshot, not an execution grant.
        let state = self.state.lock().map_err(|_| "HELIUM_LINK_BUSY")?;
        state.require_current(&lifetime)?;
        match result {
            Ok(Ok(Ok(revision))) => {
                Self::require_selection_current(state.active.as_ref(), &selection, workspace, revision)?;
                Ok(revision)
            }
            Ok(Ok(Err(reason))) => Err(reason),
            Ok(Err(_)) => Err("HELIUM_LINK_CLOSED"),
            Err(_) => Err("HELIUM_SELECTION_TIMEOUT"),
        }
    }

    fn forget(&self) -> Result<(), &'static str> {
        let mut state = self.state.lock().map_err(|_| "HELIUM_LINK_BUSY")?;
        if state.active.as_ref().is_some_and(|link| !link.task.is_finished()) {
            return Err("HELIUM_DISCONNECT_BEFORE_FORGET");
        }
        trust_vault::forget()?;
        state.invalidate();
        Ok(())
    }

    pub(crate) fn stop(&self) -> Result<(), &'static str> {
        let mut state = self.state.lock().map_err(|_| "HELIUM_LINK_BUSY")?;
        state.invalidate();
        if let Some(link) = state.active.as_mut() {
            link.close();
        }
        Ok(())
    }
}

// Only the authenticated popup selects a workspace for human review.
// This reads the existing inbox, not the browser or a chat session.
#[cfg(windows)]
fn draft_review_reply(inbox: &crate::chat_manual_handoff::PendingManualHandoffs, workspace: &str) -> serde_json::Value {
    let (status, prompt) = match inbox.review_prompt(workspace) {
        Ok(Some(prompt)) => ("PENDING_REVIEW", Some(prompt)),
        Ok(None) => ("EMPTY", None),
        Err(_) => ("UNAVAILABLE", None),
    };
    serde_json::json!({"type":"draftRead","workspaceId":workspace,"status":status,"draftPrompt":prompt})
}

#[cfg(windows)]
async fn serve_pairing(
    mut pipe: tokio::net::windows::named_pipe::NamedPipeServer,
    offer: PairingOffer,
    provision: bool,
    paired: std::sync::Arc<std::sync::atomic::AtomicBool>,
    bookmarks: std::path::PathBuf,
    selection: SelectionSlot,
    observations: Observations,
    app: tauri::AppHandle,
) -> Result<(), &'static str> {
    tokio::time::timeout_at(tokio::time::Instant::from_std(offer.expires), pipe.connect())
        .await.map_err(|_| "HELIUM_COMPANION_NO_RESPONSE")?
        .map_err(|_| "HELIUM_PIPE_CONNECT")?;
    let (origin, hello) = tokio::time::timeout(HANDSHAKE_TTL, async {
        let origin: String = serde_json::from_slice(&read_pipe_payload(&mut pipe).await?)
            .map_err(|_| "HELIUM_PAIR_ORIGIN")?;
        let hello: PairHello = serde_json::from_slice(&read_pipe_payload(&mut pipe).await?)
            .map_err(|_| "HELIUM_PAIR_HELLO")?;
        Ok::<_, &'static str>((origin, hello))
    }).await.map_err(|_| "HELIUM_PAIR_EXPIRED")??;
    if hello.provision != provision { return Err("HELIUM_PAIR_MODE"); }
    let (pending, challenge) = offer.challenge(&origin, hello)?;
    let challenge = serde_json::to_vec(&challenge).map_err(|_| "HELIUM_SERIALIZE_FAILED")?;
    write_pipe_payload(&mut pipe, &challenge).await?;
    let proof: [u8; 32] = serde_json::from_slice(
        &tokio::time::timeout_at(tokio::time::Instant::from_std(pending.deadline),
            read_pipe_payload(&mut pipe)).await.map_err(|_| "HELIUM_PAIR_EXPIRED")??
    ).map_err(|_| "HELIUM_PAIR_PROOF")?;
    let (mut routes, trust) = pending.finish_with_trust(&proof, provision)?;
    if let Some(trust) = trust {
        // A partial setup is a hold: explicit Forget/re-provision, never
        // silently overwrite an existing credential or reuse the offer.
        trust_vault::save(&trust)?;
    }
    // Signed acknowledgement proves the host accepted the peer proof.
    let receipt = routes.seal(&serde_json::json!({"type":if provision {"provisioned"} else {"paired"}}))?;
    write_pipe_payload(&mut pipe, &receipt).await?;
    paired.store(true, std::sync::atomic::Ordering::Release);
    loop {
        // No additional polling or heartbeat. A paired link with no routes
        // waits at most one demand window; attached routes keep the port.
        let bytes = if routes.routes.entries.is_empty() {
            tokio::time::timeout(UNBOUND_LINK_TTL, read_pipe_payload(&mut pipe))
                .await.map_err(|_| "HELIUM_UNBOUND_IDLE")??
        } else {
            read_pipe_payload(&mut pipe).await?
        };
        let mut completion = None;
        let response = routes.exchange_selected(&bytes,
            |digest| crate::chat_bookmarks::helium_workspace_candidate(&bookmarks, digest).ok().flatten(),
            |routes, request| match request {
                Request::DraftRead { workspace_id } => Ok(draft_review_reply(
                    &app.state::<crate::chat_manual_handoff::PendingManualHandoffs>(), &workspace_id)),
                request => handle_selection(&selection, routes, request, &mut completion, |digest|
                    crate::chat_bookmarks::helium_workspace_candidate(&bookmarks, digest).ok().flatten()),
            })?;
        publish_observations(&observations, &routes.routes, completion)?;
        // The signed encoder enforces the message-specific reply limit;
        // the relay needs only the bounded outer host-to-browser maximum.
        write_pipe_payload_bounded(&mut pipe, &response, MAX_DRAFT_REPLY_FRAME).await?;
    }
}

// Explicit main-window operation; no listener is created at startup.
// Source integration only: registry setup and extension package are held.
#[cfg(windows)]
#[tauri::command]
pub(crate) async fn helium_pair_begin(
    webview: tauri::WebviewWindow,
    state: tauri::State<'_, HeliumLink>,
    extension_id: String,
) -> Result<String, String> {
    if webview.label() != "main" {
        return Err("HELIUM_MAIN_WINDOW_REQUIRED".into());
    }
    let offer = PairingOffer::issue(&extension_id)?;
    let code = offer.operator_code()?;
    state.begin(webview.app_handle(), offer, true)?;
    Ok(code)
}

#[cfg(windows)]
#[tauri::command]
pub(crate) fn helium_pair_status(
    webview: tauri::WebviewWindow, state: tauri::State<'_, HeliumLink>,
    workspace_id: Option<String>,
) -> Result<serde_json::Value, String> {
    if webview.label() != "main" {
        return Err("HELIUM_MAIN_WINDOW_REQUIRED".into());
    }
    match workspace_id.as_deref() {
        Some(workspace) => state.workspace_status(workspace).map_err(str::to_owned),
        None => state.status().map(|status| serde_json::json!(status)).map_err(str::to_owned),
    }
}

#[cfg(windows)]
#[tauri::command]
pub(crate) fn helium_pair_end(
    webview: tauri::WebviewWindow, state: tauri::State<'_, HeliumLink>,
) -> Result<(), String> {
    if webview.label() != "main" {
        return Err("HELIUM_MAIN_WINDOW_REQUIRED".into());
    }
    state.stop().map_err(str::to_owned)
}

#[cfg(windows)]
#[tauri::command]
pub(crate) async fn helium_connect(
    webview: tauri::WebviewWindow, state: tauri::State<'_, HeliumLink>,
) -> Result<&'static str, String> {
    if webview.label() != "main" {
        return Err("HELIUM_MAIN_WINDOW_REQUIRED".into());
    }
    state.ensure(webview.app_handle()).map_err(str::to_owned)
}

#[cfg(windows)]
#[tauri::command]
pub(crate) fn helium_forget_trust(
    webview: tauri::WebviewWindow, state: tauri::State<'_, HeliumLink>,
) -> Result<(), String> {
    if webview.label() != "main" {
        return Err("HELIUM_MAIN_WINDOW_REQUIRED".into());
    }
    state.forget().map_err(str::to_owned)
}

// Browser-launched mode of the same executable. The adapter only relays
// bounded bytes, never starts the desktop, interprets routes or invokes MCP.
// Full duplex is required to propagate host shutdown even with idle stdin.
#[cfg(windows)]
pub(crate) fn run_native_relay(origin: &str) -> Result<(), &'static str> {
    let id = origin.strip_prefix("chrome-extension://")
        .map(|value| value.strip_suffix('/').unwrap_or(value))
        .ok_or("HELIUM_PAIR_ORIGIN")?;
    if !matches_extension_origin(id, origin) {
        return Err("HELIUM_PAIR_ORIGIN");
    }
    // Select the setup or reconnect listener from the exact first hello.
    // An old browser credential cannot consume a new setup offer.
    let bytes = read_payload(&mut std::io::stdin().lock())?
        .ok_or("HELIUM_PAIR_HELLO")?;
    let hello: PairHello = serde_json::from_slice(&bytes).map_err(|_| "HELIUM_PAIR_HELLO")?;
    if hello.extension_id != id { return Err("HELIUM_PAIR_ORIGIN"); }
    let name = metadata_pipe_name(hello.provision)?;
    let pipe = tauri::async_runtime::block_on(async {
        tokio::net::windows::named_pipe::ClientOptions::new()
            .security_qos_flags(windows_sys::Win32::Storage::FileSystem::SECURITY_ANONYMOUS)
            .open(&name).map_err(|_| "HELIUM_PAIR_NOT_STARTED")
    })?;
    let (mut reader, mut writer) = tokio::io::split(pipe);
    let origin = serde_json::to_vec(origin).map_err(|_| "HELIUM_PAIR_ORIGIN")?;
    tauri::async_runtime::block_on(write_pipe_payload(&mut writer, &origin))?;
    tauri::async_runtime::block_on(write_pipe_payload(&mut writer, &bytes))?;
    std::thread::spawn(move || {
        let mut input = std::io::stdin().lock();
        while let Ok(Some(bytes)) = read_payload(&mut input) {
            if tauri::async_runtime::block_on(write_pipe_payload(&mut writer, &bytes)).is_err() {
                break;
            }
        }
        // This mode has no desktop, persistent state or other work to cancel.
        std::process::exit(0);
    });
    let mut output = std::io::stdout().lock();
    loop {
        let bytes = tauri::async_runtime::block_on(read_pipe_payload_bounded(&mut reader, MAX_DRAFT_REPLY_FRAME))?;
        write_payload_bounded(&mut output, &bytes, MAX_DRAFT_REPLY_FRAME)?;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn route() -> Route {
        Route { tab_id: 7, document_id: "synthetic-doc".into(), attach_id: 1 }
    }

    fn frame(payload: &[u8]) -> Vec<u8> {
        let mut bytes = (payload.len() as u32).to_ne_bytes().to_vec();
        bytes.extend_from_slice(payload);
        bytes
    }

    #[test]
    fn origin_is_exact_but_not_authentication() {
        let id = "a".repeat(32);
        assert!(matches_extension_origin(&id, &format!("chrome-extension://{id}")));
        assert!(matches_extension_origin(&id, &format!("chrome-extension://{id}/")));
        for invalid in [
            format!("chrome-extension://{id}/path"),
            format!("chrome-extension://{id}?x=1"),
            format!("https://{id}"),
            format!("chrome-extension://{}","b".repeat(32)),
        ] {
            assert!(!matches_extension_origin(&id, &invalid));
        }
        assert!(!matches_extension_origin("*", "chrome-extension://*"));
    }

    #[test]
    fn reads_metadata_frames_and_clean_eof() {
        let requests = [
            Request::Attach { route: route(), chat_digest: "a".repeat(64) },
            Request::UiHint { route: route(), binding_revision: 2, hint: UiHint::PossibleChat },
            Request::Detach { route: route() },
        ];
        let mut bytes = Vec::new();
        for request in &requests {
            bytes.extend(frame(&serde_json::to_vec(request).unwrap()));
        }
        let mut reader = Cursor::new(bytes);
        for expected in requests {
            assert_eq!(read_request(&mut reader), Ok(Some(expected)));
        }
        assert_eq!(read_request(&mut reader), Ok(None));
    }

    #[test]
    fn exact_wire_names_and_reply_direction() {
        let json = br#"{"type":"uiHint","route":{"tabId":7,"documentId":"synthetic-doc","attachId":1},"bindingRevision":2,"hint":"possible-chat"}"#;
        assert_eq!(read_request(&mut Cursor::new(frame(json))), Ok(Some(
            Request::UiHint { route: route(), binding_revision: 2, hint: UiHint::PossibleChat }
        )));
        let status = Status { route: route(), status: ConnectionStatus::Disconnected, binding_revision: None, workspace_candidate: None };
        let mut bytes = Vec::new();
        write_status(&mut bytes, status).unwrap();
        assert_eq!(u32::from_ne_bytes(bytes[..4].try_into().unwrap()) as usize, bytes.len()-4);
        let value: serde_json::Value = serde_json::from_slice(&bytes[4..]).unwrap();
        assert_eq!(value, serde_json::json!({
            "type":"status","value":{
                "route":{"tabId":7,"documentId":"synthetic-doc","attachId":1},
                "status":"disconnected","bindingRevision":null,"workspaceCandidate":null
            }
        }));
        assert_eq!(read_request(&mut Cursor::new(bytes)), Err("HELIUM_INVALID_REQUEST"));
    }

    #[test]
    fn rejects_oversized_truncated_and_malformed_frames() {
        for size in [0, MAX_FRAME as u32 + 1, u32::MAX] {
            assert_eq!(read_request(&mut Cursor::new(size.to_ne_bytes())), Err("HELIUM_FRAME_SIZE"));
        }
        assert_eq!(read_request(&mut Cursor::new([1u8, 2])), Err("HELIUM_READ_FAILED"));
        assert_eq!(read_request(&mut Cursor::new(4u32.to_ne_bytes())), Err("HELIUM_READ_FAILED"));
        for payload in [&b"[]"[..], &b"{"[..], &[0xff][..]] {
            assert_eq!(read_request(&mut Cursor::new(frame(payload))), Err("HELIUM_INVALID_REQUEST"));
        }
    }

    #[test]
    fn rejects_effects_extra_fields_and_invalid_identifiers() {
        let base = serde_json::json!({"type":"attach","chatDigest":"a".repeat(64),"route":{
            "tabId":7,"documentId":"synthetic-doc","attachId":1
        }});
        for (field, value) in [
            ("prompt", serde_json::json!("not metadata")),
            ("trusted", serde_json::json!(true)),
            ("workspaceId", serde_json::json!("workspace-01")),
            ("type", serde_json::json!("send")),
        ] {
            let mut invalid = base.clone();
            invalid[field] = value;
            assert!(read_request(&mut Cursor::new(frame(&serde_json::to_vec(&invalid).unwrap()))).is_err());
        }
        let mut invalid = base.clone();
        invalid["route"]["extra"] = serde_json::json!(1);
        assert_eq!(read_request(&mut Cursor::new(frame(&serde_json::to_vec(&invalid).unwrap()))), Err("HELIUM_INVALID_REQUEST"));
        for (field, value) in [
            ("tabId", serde_json::json!(-1)),
            ("attachId", serde_json::json!(0)),
            ("attachId", serde_json::json!(MAX_SAFE_INTEGER + 1)),
            ("documentId", serde_json::json!("")),
            ("documentId", serde_json::json!("https://example.com")),
            ("documentId", serde_json::json!("a".repeat(129))),
        ] {
            let mut invalid = base.clone();
            invalid["route"][field] = value;
            assert!(read_request(&mut Cursor::new(frame(&serde_json::to_vec(&invalid).unwrap()))).is_err());
        }
        let duplicate = br#"{"type":"attach","route":{"tabId":7,"tabId":8,"documentId":"doc","attachId":1}}"#;
        assert_eq!(read_request(&mut Cursor::new(frame(duplicate))), Err("HELIUM_INVALID_REQUEST"));
        let estimate_hint = br#"{"type":"uiHint","route":{"tabId":7,"documentId":"doc","attachId":1},"bindingRevision":2,"hint":"switch"}"#;
        assert!(matches!(read_request(&mut Cursor::new(frame(estimate_hint))),
            Ok(Some(Request::UiHint { hint: UiHint::Switch, .. }))));
        let stale_revision = Request::UiHint { route: route(), binding_revision: 0, hint: UiHint::None };
        assert_eq!(read_request(&mut Cursor::new(frame(&serde_json::to_vec(&stale_revision).unwrap()))), Err("HELIUM_INVALID_ROUTE"));
    }

    #[test]
    fn connected_projection_requires_bound_revision() {
        for binding_revision in [None, Some(0), Some(MAX_SAFE_INTEGER + 1)] {
            let mut output = Vec::new();
            assert_eq!(write_status(&mut output, Status {
                route: route(), status: ConnectionStatus::Connected, binding_revision, workspace_candidate: None
            }), Err("HELIUM_INVALID_ROUTE"));
            assert!(output.is_empty());
        }
        let mut output = Vec::new();
        assert_eq!(write_status(&mut output, Status {
            route: route(), status: ConnectionStatus::Connected, binding_revision: Some(1), workspace_candidate: None
        }), Ok(()));
        // Encoding success does not verify or authorize a host route.
    }

    #[test]
    fn route_binding_is_host_owned_and_hints_are_exact_and_deduplicated() {
        let mut routes = ConnectionRoutes::default();
        let first = route();
        let attach = Request::Attach { route: first.clone(), chat_digest: "a".repeat(64) };
        let wire = frame(&serde_json::to_vec(&attach).unwrap());
        assert_eq!(routes.receive(read_request(&mut Cursor::new(wire)).unwrap().unwrap()), Ok(None));
        assert_eq!(routes.status(&first).unwrap().binding_revision, None);
        let hint = |revision, hint| Request::UiHint {
            route: first.clone(), binding_revision: revision, hint,
        };
        assert_eq!(routes.receive(hint(1, UiHint::Error)), Err("HELIUM_ROUTE_UNBOUND"));
        assert_eq!(routes.bind(&first, "workspace-00", || Ok(())), Err("HELIUM_INVALID_WORKSPACE"));
        let bound = routes.bind(&first, "workspace-01", || Ok(())).unwrap();
        assert_eq!(bound.status, ConnectionStatus::Disconnected);
        assert_eq!(bound.binding_revision, Some(1));
        assert_eq!(routes.bind(&first, "workspace-01", || Ok(())), Ok(bound));
        assert_eq!(routes.bind(&first, "workspace-02", || Ok(())), Err("HELIUM_ROUTE_ALREADY_BOUND"));
        assert_eq!(routes.receive(hint(2, UiHint::Error)), Err("HELIUM_STALE_BINDING"));
        assert_eq!(routes.receive(hint(1, UiHint::Error)), Ok(Some(ChangedHint {
            workspace_id: "workspace-01".into(), binding_revision: 1, hint: UiHint::Error,
        })));
        assert_eq!(routes.receive(hint(1, UiHint::Error)), Ok(None));
        assert_eq!(routes.receive(hint(1, UiHint::None)).unwrap().unwrap().hint, UiHint::None);
        routes.revoke_workspace("workspace-01");
        assert_eq!(routes.receive(hint(1, UiHint::Error)), Err("HELIUM_STALE_ROUTE"));
    }

    #[test]
    fn released_binding_cannot_report_or_block_a_fresh_owner() {
        use std::sync::{Arc, atomic::{AtomicBool, Ordering}};
        let mut routes = ConnectionRoutes::default();
        let first = route();
        routes.receive(Request::Attach { route: first.clone(), chat_digest: "a".repeat(64) }).unwrap();
        let live = Arc::new(AtomicBool::new(true));
        let owner = live.clone();
        assert_eq!(routes.bind(&first, "workspace-01", move ||
            if owner.load(Ordering::Acquire) { Ok(()) } else { Err("GOAL_LEASE_REQUIRED") }
        ).unwrap().binding_revision, Some(1));
        live.store(false, Ordering::Release);
        assert_eq!(routes.status(&first).unwrap().binding_revision, None);
        let next = routes.bind(&first, "workspace-01", || Ok(())).unwrap();
        assert_eq!(next.binding_revision, Some(2));
        assert_eq!(routes.status(&first).unwrap().binding_revision, Some(2));
    }

    #[test]
    fn spa_navigation_and_detach_do_not_reuse_bindings() {
        let mut routes = ConnectionRoutes::default();
        let old = route();
        routes.receive(Request::Attach { route: old.clone(), chat_digest: "a".repeat(64) }).unwrap();
        routes.bind(&old, "workspace-01", || Ok(())).unwrap();
        let new = Route { attach_id: 2, ..old.clone() };
        routes.receive(Request::Attach { route: new.clone(), chat_digest: "a".repeat(64) }).unwrap();
        assert_eq!(routes.receive(Request::Attach { route: old.clone(), chat_digest: "a".repeat(64) }), Err("HELIUM_STALE_ATTACH"));
        assert_eq!(routes.receive(Request::Detach { route: old.clone() }), Err("HELIUM_STALE_ROUTE"));
        assert_eq!(routes.bind(&old, "workspace-01", || Ok(())), Err("HELIUM_STALE_ROUTE"));
        assert_eq!(routes.status(&new).unwrap().binding_revision, None);
        assert_eq!(routes.bind(&new, "workspace-01", || Ok(())).unwrap().binding_revision, Some(2));
        assert_eq!(routes.receive(Request::UiHint {
            route: new.clone(), binding_revision: 1, hint: UiHint::Limit,
        }), Err("HELIUM_STALE_BINDING"));
        routes.receive(Request::Detach { route: new.clone() }).unwrap();
        assert!(routes.entries.is_empty());
        assert_eq!(routes.receive(Request::Attach { route: new.clone(), chat_digest: "a".repeat(64) }), Err("HELIUM_STALE_ATTACH"));

        // A fresh connection starts unbound. The outer authenticated
        // transport must reject old-port frames before calling receive.
        let mut replacement = ConnectionRoutes::default();
        assert_eq!(replacement.receive(Request::UiHint {
            route: new, binding_revision: 2, hint: UiHint::Error,
        }), Err("HELIUM_STALE_ROUTE"));
    }

    #[test]
    fn ten_routes_are_bounded_and_workspace_assignment_is_unique() {
        let mut routes = ConnectionRoutes::default();
        let make = |n: u32| Route {
            tab_id: n, document_id: format!("doc-{n}"), attach_id: u64::from(n),
        };
        for n in 1..=10 {
            let route = make(n);
            routes.receive(Request::Attach { route: route.clone(), chat_digest: "a".repeat(64) }).unwrap();
            if n == 2 {
                assert_eq!(routes.bind(&route, "workspace-01", || Ok(())), Err("HELIUM_WORKSPACE_ALREADY_BOUND"));
            }
            routes.bind(&route, &format!("workspace-{n:02}"), || Ok(())).unwrap();
        }
        assert_eq!(routes.receive(Request::Attach { route: make(11), chat_digest: "a".repeat(64) }), Err("HELIUM_ROUTE_CAPACITY"));
        routes.receive(Request::Detach { route: make(1) }).unwrap();
        assert_eq!(routes.receive(Request::Attach { route: make(11), chat_digest: "a".repeat(64) }), Err("HELIUM_STALE_ATTACH"));
        routes.receive(Request::Attach { route: make(12), chat_digest: "a".repeat(64) }).unwrap();
        routes.bind(&make(12), "workspace-01", || Ok(())).unwrap();
        assert_eq!(routes.entries.len(), MAX_ROUTES);
    }


    fn pairing_fixture() -> (PairedRoutes, [u8; 32]) {
        let offer = PairingOffer::issue(&"a".repeat(32)).unwrap();
        assert_eq!(offer.operator_code().unwrap().len(), 43);
        let secret = offer.secret;
        let id = offer.extension_id.clone();
        let nonce = [9; 32];
        let (pending, challenge) = offer.challenge(&format!("chrome-extension://{id}/"),
            PairHello { extension_id: id.clone(), client_nonce: nonce, provision: true }).unwrap();
        pair_mac(&secret, b"host-proof", &id, &nonce, &challenge.host_nonce)
            .verify_slice(&challenge.host_proof).unwrap();
        let proof = pair_mac(&secret, b"client-proof", &id, &nonce, &challenge.host_nonce)
            .finalize().into_bytes().into();
        let key = pair_mac(&secret, b"session-key", &id, &nonce, &challenge.host_nonce)
            .finalize().into_bytes().into();
        (pending.finish(&proof).unwrap(), key)
    }

    fn signed_request(key: &[u8; 32], seq: u64, request: &Request) -> Vec<u8> {
        let payload = serde_json::to_string(request).unwrap();
        let mac = frame_mac(key, b"client-to-host", seq, &payload).finalize().into_bytes().into();
        serde_json::to_vec(&SignedMetadata { seq, payload, mac }).unwrap()
    }

    #[test]
    fn pairing_rejects_wrong_origin_expiry_and_reflected_proof() {
        let id = "a".repeat(32);
        let hello = || PairHello { extension_id: id.clone(), client_nonce: [9; 32], provision: true };
        let origin = format!("chrome-extension://{id}/");
        assert!(PairingOffer::issue(&id).unwrap()
            .challenge("chrome-extension://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/", hello()).is_err());
        let mut expired = PairingOffer::issue(&id).unwrap();
        expired.expires = Instant::now();
        assert!(expired.operator_code().is_err());
        assert!(expired.challenge(&origin, hello()).is_err());
        let (pending, challenge) = PairingOffer::issue(&id).unwrap().challenge(&origin, hello()).unwrap();
        assert!(pending.finish(&challenge.host_proof).is_err());
        let (mut pending, _) = PairingOffer::issue(&id).unwrap().challenge(&origin, hello()).unwrap();
        let proof = pair_mac(&pending.offer.secret, b"client-proof", &id, &[9; 32], &pending.host_nonce)
            .finalize().into_bytes().into();
        pending.deadline = Instant::now();
        assert!(pending.finish(&proof).is_err());
    }

    #[test]
    fn paired_route_signs_status_and_rejects_replay_without_rebinding() {
        let (mut paired, key) = pairing_fixture();
        let route = route();
        let bytes = signed_request(&key, 1, &Request::Attach { route: route.clone(), chat_digest: "a".repeat(64) });
        assert_eq!(paired.receive(&bytes), Ok(None));
        assert_eq!(paired.bind(&route, "workspace-01").unwrap().status, ConnectionStatus::Disconnected);
        let signed: SignedMetadata = serde_json::from_slice(&paired.seal_status(&route).unwrap()).unwrap();
        assert_eq!(signed.seq, 1);
        frame_mac(&key, b"host-to-client", signed.seq, &signed.payload)
            .verify_slice(&signed.mac).unwrap();
        assert!(frame_mac(&key, b"client-to-host", signed.seq, &signed.payload)
            .verify_slice(&signed.mac).is_err());
        assert_eq!(paired.receive(&bytes), Err("HELIUM_SIGNED_SEQUENCE"));
        assert!(paired.routes.entries.is_empty());
        assert_eq!(paired.status(&route), Err("HELIUM_LINK_CLOSED"));
    }

    #[test]
    fn expired_advisory_does_not_disconnect_other_workspaces() {
        let (mut paired, key) = pairing_fixture();
        let first = route();
        let second = Route { tab_id: 8, attach_id: 2, ..route() };
        for (seq, route, workspace) in [(1, &first, "workspace-01"), (2, &second, "workspace-02")] {
            paired.exchange(&signed_request(&key, seq, &Request::Attach {
                route: route.clone(), chat_digest: "a".repeat(64)
            })).unwrap();
            paired.bind(route, workspace).unwrap();
        }
        paired.revoke_workspace("workspace-01");
        let ignored = paired.exchange(&signed_request(&key, 3, &Request::UiHint {
            route: first, binding_revision: 1, hint: UiHint::Error
        })).unwrap();
        let ignored: SignedMetadata = serde_json::from_slice(&ignored).unwrap();
        assert!(matches!(serde_json::from_str::<Reply>(&ignored.payload), Ok(Reply::HintIgnored)));
        paired.exchange(&signed_request(&key, 4, &Request::UiHint {
            route: second.clone(), binding_revision: 2, hint: UiHint::Switch
        })).unwrap();
        assert_eq!(paired.routes.current(&second).unwrap().binding.as_ref().unwrap().last_hint,
            Some(UiHint::Switch));
    }

    #[test]
    fn paired_route_rejects_tampering_foreign_link_and_unsigned_commands() {
        let (mut first, key) = pairing_fixture();
        let attach = Request::Attach { route: route(), chat_digest: "a".repeat(64) };
        let mut frame: SignedMetadata = serde_json::from_slice(&signed_request(&key, 1, &attach)).unwrap();
        frame.payload.push(' ');
        assert_eq!(first.receive(&serde_json::to_vec(&frame).unwrap()), Err("HELIUM_SIGNED_PROOF"));
        let (mut other, _) = pairing_fixture();
        assert_eq!(other.receive(&signed_request(&key, 1, &attach)), Err("HELIUM_SIGNED_PROOF"));
        let (mut unsigned, _) = pairing_fixture();
        assert_eq!(unsigned.receive(&serde_json::to_vec(&attach).unwrap()), Err("HELIUM_SIGNED_FRAME"));
        let (mut stopped, key) = pairing_fixture();
        stopped.close();
        assert_eq!(stopped.receive(&signed_request(&key, 1, &attach)), Err("HELIUM_LINK_CLOSED"));
    }

    #[cfg(windows)]
    #[test]
    fn authenticated_draft_read_returns_only_the_selected_inbox_prompt() {
        let inbox = crate::chat_manual_handoff::PendingManualHandoffs::default();
        let draft = "a".repeat(11_999) + "\n";
        inbox.retain(serde_json::json!({"workspaceId":"workspace-01","status":"DRAFT_ONLY",
            "sent":false,"nextPromptAllowed":false,"draftPrompt":draft})).unwrap();
        let (mut paired, key) = pairing_fixture();
        for (seq, workspace) in [(1, "workspace-01"), (2, "workspace-02")] {
            let request = Request::DraftRead { workspace_id: workspace.into() };
            let response = paired.exchange_selected(&signed_request(&key, seq, &request),
                |_| None, |_, request| match request {
                    Request::DraftRead { workspace_id } => Ok(draft_review_reply(&inbox, &workspace_id)),
                    _ => Err("UNEXPECTED_REQUEST"),
                }).unwrap();
            let frame: SignedMetadata = serde_json::from_slice(&response).unwrap();
            frame_mac(&key, b"host-to-client", frame.seq, &frame.payload).verify_slice(&frame.mac).unwrap();
            let value: serde_json::Value = serde_json::from_str(&frame.payload).unwrap();
            assert_eq!(value["workspaceId"], workspace);
            if seq == 1 {
                assert!(response.len() > MAX_FRAME && response.len() <= MAX_DRAFT_REPLY_FRAME);
                assert_eq!(value["status"], "PENDING_REVIEW");
                assert_eq!(value["draftPrompt"].as_str(), Some(draft.as_str()));
            } else {
                assert_eq!(value["status"], "EMPTY");
                assert!(value["draftPrompt"].is_null());
            }
            assert!(paired.routes.entries.is_empty());
        }
        assert_eq!(inbox.review_prompt("workspace-01").unwrap().as_deref(), Some(draft.as_str()));
        assert!(!Request::DraftRead { workspace_id: "workspace-11".into() }.valid());
    }

    #[test]
    fn draft_reply_size_exception_does_not_expand_other_messages() {
        let (mut paired, key) = pairing_fixture();
        let request = Request::DraftRead { workspace_id: "workspace-01".into() };
        let text = "a".repeat(12_000);
        let reply = serde_json::json!({"type":"draftRead","workspaceId":"workspace-01",
            "status":"PENDING_REVIEW","draftPrompt":text});
        let frame = paired.exchange_selected(&signed_request(&key, 1, &request),
            |_| None, |_, _| Ok(reply.clone())).unwrap();
        assert!(frame.len() > MAX_FRAME && frame.len() <= MAX_DRAFT_REPLY_FRAME);
        let mut output = Vec::new();
        assert_eq!(write_payload(&mut output, &frame), Err("HELIUM_FRAME_SIZE"));
        assert!(write_payload_bounded(&mut output, &frame, MAX_DRAFT_REPLY_FRAME).is_ok());
        assert_eq!(paired.seal(&reply), Err("HELIUM_SIGNED_SEQUENCE"));
        assert!(!(Request::DraftRead { workspace_id: "workspace-11".into() }).valid());
    }

    #[test]
    fn authenticated_metadata_still_cannot_submit_or_self_assign() {
        let (mut paired, key) = pairing_fixture();
        let payload = r#"{"type":"send","prompt":"synthetic"}"#.to_owned();
        let mac = frame_mac(&key, b"client-to-host", 1, &payload).finalize().into_bytes().into();
        let frame = serde_json::to_vec(&SignedMetadata { seq: 1, payload, mac }).unwrap();
        assert_eq!(paired.receive(&frame), Err("HELIUM_INVALID_REQUEST"));
        assert!(paired.routes.entries.is_empty());
    }


    #[test]
    fn paired_exchange_acknowledges_exact_unbound_routes() {
        let (mut paired, key) = pairing_fixture();
        let route = route();
        let bytes = paired.exchange(&signed_request(&key, 1,
            &Request::Attach { route: route.clone(), chat_digest: "a".repeat(64) })).unwrap();
        let frame: SignedMetadata = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(frame.seq, 1);
        frame_mac(&key, b"host-to-client", 1, &frame.payload).verify_slice(&frame.mac).unwrap();
        let status: Reply = serde_json::from_str(&frame.payload).unwrap();
        let Reply::Status { value } = status else { panic!("expected route status") };
        assert_eq!(value.route, route);
        assert_eq!(value.status, ConnectionStatus::Disconnected);
        assert_eq!(value.binding_revision, None);
        let bytes = paired.exchange(&signed_request(&key, 2,
            &Request::Detach { route: route.clone() })).unwrap();
        let frame: SignedMetadata = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(frame.seq, 2);
        assert_eq!(serde_json::from_str::<serde_json::Value>(&frame.payload).unwrap(),
            serde_json::json!({"type":"detached","route":route}));
        assert!(paired.routes.entries.is_empty());
    }

    #[test]
    fn compact_pairing_code_preserves_all_32_bytes() {
        assert_eq!(pairing_code(&[0; 32]), "A".repeat(43));
        assert_eq!(pairing_code(&[255; 32]), format!("{}8", "_".repeat(42)));
        assert_eq!(pairing_code(&[0x17; 32]), "FxcXFxcXFxcXFxcXFxcXFxcXFxcXFxcXFxcXFxcXFxc");
    }

    #[cfg(windows)]
    #[test]
    fn shared_link_status_does_not_start_pairing() {
        let link = HeliumLink::default();
        assert_eq!(link.status(), Ok("DISCONNECTED"));
        assert!(link.state.lock().unwrap().active.is_none());
        link.stop().unwrap();
        assert_eq!(link.status(), Ok("DISCONNECTED"));
    }

    #[cfg(windows)]
    #[test]
    fn missing_companion_is_reported_without_preventing_a_new_attempt() {
        use std::sync::{Arc, atomic::AtomicBool};
        let instance = HeliumLink::default();
        let task = tauri::async_runtime::block_on(async {
            let mut task = tokio::spawn(async {});
            (&mut task).await.unwrap();
            task
        });
        instance.state.lock().unwrap().active = Some(ActiveLink {
            task,
            paired: Arc::new(AtomicBool::new(false)),
            companion_timed_out: Arc::new(AtomicBool::new(true)),
            observations: Default::default(),
            closing: false,
            selection: Default::default(),
            next_selection_id: 0,
        });
        assert_eq!(instance.status(), Ok("COMPANION_NO_RESPONSE"));
        assert_eq!(
            HeliumLink::active_status(instance.state.lock().unwrap().active.as_ref()),
            "DISCONNECTED"
        );
        instance.stop().unwrap();
        assert_eq!(instance.status(), Ok("DISCONNECTED"));
    }

    #[cfg(windows)]
    #[test]
    fn workspace_observation_exposes_only_live_owned_advisory() {
        use std::sync::{Arc, atomic::{AtomicBool, Ordering}};
        let host = HeliumLink::default();
        let owned = Arc::new(AtomicBool::new(true));
        let guard = owned.clone();
        let task = tauri::async_runtime::block_on(async {
            tokio::spawn(std::future::pending::<()>())
        });
        host.state.lock().unwrap().active = Some(ActiveLink {
            task,
            paired: Arc::new(AtomicBool::new(true)),
            companion_timed_out: Arc::new(AtomicBool::new(false)),
            observations: Arc::new(std::sync::Mutex::new(vec![Binding {
                workspace_id: "workspace-01".into(),
                revision: 1,
                last_hint: Some(UiHint::Switch),
                require_owner: Arc::new(move || {
                    if guard.load(Ordering::Acquire) { Ok(()) } else { Err("GOAL_LEASE_REQUIRED") }
                }),
            }])),
            closing: false,
            selection: Default::default(),
            next_selection_id: 0,
        });
        assert_eq!(host.observe_workspace("workspace-01").unwrap(), serde_json::json!({
            "workspaceId":"workspace-01","status":"BOUND_METADATA_ONLY","localBindingRevision":1,
            "advisory":"switch","automationEnabled":false
        }));
        assert_eq!(host.observe_workspace("workspace-02"), Err("HELIUM_ROUTE_UNBOUND"));
        assert_eq!(host.workspace_status("workspace-01").unwrap(),serde_json::json!({
            "source":"NATIVE_HELIUM_METADATA_STATUS","workspaceId":"workspace-01",
            "linkStatus":"PAIRED_METADATA_ONLY","bindingStatus":"BOUND_METADATA_ONLY",
            "automationEnabled":false,"nextPromptAllowed":false
        }));
        assert_eq!(host.workspace_status("workspace-02").unwrap()["bindingStatus"],"UNBOUND");
        assert!(host.workspace_status("workspace-11").is_err());
        let selection = {
            let mut state = host.state.lock().unwrap();
            let link = state.active.as_mut().unwrap();
            let original = link.selection.clone();
            assert_eq!(HeliumLink::require_selection_current(Some(link), &original, "workspace-01", 1), Ok(()));
            assert_eq!(HeliumLink::require_selection_current(Some(link), &original, "workspace-01", 2), Err("HELIUM_STALE_BINDING"));
            // Reconnect may reuse revision 1, but never the selection slot.
            link.selection = Default::default();
            assert_eq!(HeliumLink::require_selection_current(Some(link), &original, "workspace-01", 1), Err("HELIUM_LINK_CLOSED"));
            let current = link.selection.clone();
            assert_eq!(HeliumLink::require_selection_current(Some(link), &current, "workspace-01", 1), Ok(()));
            // Navigation/detach removes the published binding.
            let binding = link.observations.lock().unwrap().pop().unwrap();
            assert_eq!(HeliumLink::require_selection_current(Some(link), &current, "workspace-01", 1), Err("HELIUM_ROUTE_UNBOUND"));
            link.observations.lock().unwrap().push(binding);
            link.paired.store(false, Ordering::Release);
            assert_eq!(HeliumLink::require_selection_current(Some(link), &current, "workspace-01", 1), Err("HELIUM_LINK_UNAVAILABLE"));
            link.paired.store(true, Ordering::Release);
            current
        };
        owned.store(false, Ordering::Release);
        assert_eq!(HeliumLink::require_selection_current(host.state.lock().unwrap().active.as_ref(),
            &selection, "workspace-01", 1), Err("GOAL_LEASE_REQUIRED"));
        assert_eq!(host.observe_workspace("workspace-01"), Err("GOAL_LEASE_REQUIRED"));
        assert_eq!(host.workspace_status("workspace-01").unwrap()["bindingStatus"],"STALE");
        host.stop().unwrap();
        assert_eq!(host.observe_workspace("workspace-01"), Err("HELIUM_LINK_UNAVAILABLE"));
        assert_eq!(host.workspace_status("workspace-01").unwrap()["bindingStatus"],"LINK_UNAVAILABLE");
    }

    #[cfg(windows)]
    #[test]
    fn disconnect_invalidates_preflight_even_without_active_link() {
        let link = HeliumLink::default();
        let old = link.state.lock().unwrap().lifetime.clone();
        assert_eq!(link.state.lock().unwrap().require_current(&old), Ok(()));
        link.stop().unwrap();
        let fresh = link.state.lock().unwrap().lifetime.clone();
        assert_eq!(link.state.lock().unwrap().require_current(&old), Err("HELIUM_LINK_CLOSED"));
        assert_eq!(link.state.lock().unwrap().require_current(&fresh), Ok(()));
        link.stop().unwrap();
        assert_eq!(link.state.lock().unwrap().require_current(&fresh), Err("HELIUM_LINK_CLOSED"));
    }

    #[cfg(windows)]
    #[test]
    fn link_cleanup_settles_pending_selection_once() {
        let selection: SelectionSlot = Default::default();
        let (send, mut receive) = tokio::sync::oneshot::channel();
        *selection.lock().unwrap() = Some(SelectionDemand {
            id: 1, workspace: "workspace-01".into(), digest: "a".repeat(64),
            deadline: Instant::now() + SELECTION_TTL, offered: false,
            require_owner: Box::new(|| Ok(())), completed: send,
        });
        cancel_selection(&selection);
        cancel_selection(&selection);
        assert!(selection.lock().unwrap().is_none());
        assert_eq!(receive.try_recv().unwrap(), Err("HELIUM_LINK_CLOSED"));
    }

    #[test]
    fn provisioned_key_is_distinct_and_reconnect_uses_fresh_session() {
        let offer = PairingOffer::issue(&"a".repeat(32)).unwrap();
        let secret = offer.secret;
        let id = offer.extension_id.clone();
        let nonce = [7; 32];
        let origin = format!("chrome-extension://{id}/");
        let (pending, challenge) = offer.challenge(&origin,
            PairHello { extension_id: id.clone(), client_nonce: nonce, provision: true }).unwrap();
        let proof = pair_mac(&secret, b"client-proof", &id, &nonce, &challenge.host_nonce)
            .finalize().into_bytes().into();
        let (first, trust) = pending.finish_with_trust(&proof, true).unwrap();
        let trust = trust.unwrap();
        assert_ne!(trust.key, secret);
        assert_ne!(trust.key, first.key);
        let (pending, challenge) = trust.offer().challenge(&origin,
            PairHello { extension_id: id.clone(), client_nonce: [8; 32], provision: false }).unwrap();
        let proof = pair_mac(&trust.key, b"client-proof", &id, &[8; 32], &challenge.host_nonce)
            .finalize().into_bytes().into();
        let next = pending.finish(&proof).unwrap();
        assert_ne!(first.key, next.key);
        assert!(next.routes.entries.is_empty());
    }

    #[test]
    fn activation_is_fixed_to_extension_page_and_regular_profile() {
        let id = "a".repeat(32);
        assert_eq!(wake_url(&id).unwrap(),
            format!("chrome-extension://{id}/companion/wake.html"));
        assert!(wake_url("https://example.invalid").is_err());
        for name in ["Default", "Profile 1", "Profile 123"] {
            assert!(regular_profile_name(name));
        }
        for name in ["", ".", "..", "Guest Profile", "System Profile", "Profile ../1",
                     "Default/other", "Profile -1", "Profile 1 --incognito"] {
            assert!(!regular_profile_name(name));
        }
    }

    #[test]
    fn authenticated_candidate_is_not_binding_or_readiness() {
        let (mut paired, key) = pairing_fixture();
        let route = route();
        let attach = Request::Attach { route: route.clone(), chat_digest: "a".repeat(64) };
        let reply = paired.exchange_with(&signed_request(&key, 1, &attach), |digest| {
            assert_eq!(digest, "a".repeat(64));
            Some("workspace-03".into())
        }).unwrap();
        let envelope: SignedMetadata = serde_json::from_slice(&reply).unwrap();
        let Reply::Status { value } = serde_json::from_str(&envelope.payload).unwrap()
            else { panic!("expected route status") };
        assert_eq!(value.workspace_candidate.as_deref(), Some("workspace-03"));
        assert_eq!(value.binding_revision, None);
        assert_eq!(value.status, ConnectionStatus::Disconnected);
        assert!(paired.routes.current(&route).unwrap().binding.is_none());
        let mut invalid = pairing_fixture();
        let attach = Request::Attach { route, chat_digest: "not-a-digest".into() };
        assert_eq!(invalid.0.exchange_with(&signed_request(&invalid.1, 1, &attach),
            |_| panic!("invalid request must not reach bookmark lookup")), Err("HELIUM_INVALID_ROUTE"));
    }

    #[cfg(windows)]
    #[test]
    fn selected_attach_rechecks_current_route_and_binds_metadata_only() {
        fn handle_and_publish(slot: &SelectionSlot, routes: &mut ConnectionRoutes, request: Request,
            candidate: impl FnOnce(&str) -> Option<String>) -> Result<serde_json::Value, &'static str> {
            let mut completion = None;
            let reply = handle_selection(slot, routes, request, &mut completion, candidate)?;
            publish_observations(&Default::default(), routes, completion)?;
            Ok(reply)
        }
        let slot: SelectionSlot = Default::default();
        let make = |id, digest: &str| {
            let (send, receive) = tokio::sync::oneshot::channel();
            *slot.lock().unwrap() = Some(SelectionDemand {
                id, workspace: "workspace-01".into(), digest: digest.into(),
                deadline: Instant::now() + SELECTION_TTL, offered: false,
                require_owner: Box::new(|| Ok(())), completed: send,
            });
            receive
        };
        let mut routes = ConnectionRoutes::default();
        let mut result = make(1, &"a".repeat(64));
        let target = handle_and_publish(&slot, &mut routes, Request::WorkspaceTarget, |_| None).unwrap();
        assert_eq!(target["value"]["requestId"], 1);
        assert!(handle_and_publish(&slot, &mut routes, Request::WorkspaceTarget, |_| None).unwrap()["value"].is_null());
        routes.receive(Request::Attach { route: route(), chat_digest: "b".repeat(64) }).unwrap();
        let stale = Request::WorkspaceResult { request_id: 2, route: Some(route()), failure: None };
        assert_eq!(handle_and_publish(&slot, &mut routes, stale, |_| None).unwrap()["status"], "STALE");
        let matched = Request::WorkspaceResult { request_id: 1, route: Some(route()), failure: None };
        assert_eq!(handle_and_publish(&slot, &mut routes, matched,
            |_| panic!("mismatched digest cannot reach canonical lookup")).unwrap()["status"], "BLOCKED");
        assert_eq!(result.try_recv().unwrap(), Err("HELIUM_BOOKMARK_MISMATCH"));
        assert!(routes.current(&route()).unwrap().binding.is_none());

        let mut result = make(2, &"b".repeat(64));
        handle_and_publish(&slot, &mut routes, Request::WorkspaceTarget, |_| None).unwrap();
        let matched = Request::WorkspaceResult { request_id: 2, route: Some(route()), failure: None };
        let observations: Observations = Default::default();
        let mut completion = None;
        assert_eq!(handle_selection(&slot, &mut routes, matched, &mut completion, |digest| {
            assert_eq!(digest, "b".repeat(64)); Some("workspace-01".into())
        }).unwrap()["status"], "BOUND_METADATA_ONLY");
        assert!(matches!(result.try_recv(), Err(tokio::sync::oneshot::error::TryRecvError::Empty)));
        assert!(observations.lock().unwrap().is_empty());
        publish_observations(&observations, &routes, completion).unwrap();
        assert_eq!(result.try_recv().unwrap(), Ok(1));
        {
            let snapshot = observations.lock().unwrap();
            assert_eq!(snapshot.len(), 1);
            assert_eq!(snapshot[0].workspace_id, "workspace-01");
            assert_eq!(snapshot[0].revision, 1);
        }
        assert_eq!(routes.status(&route()).unwrap().binding_revision, Some(1));
        assert_eq!(routes.status(&route()).unwrap().status, ConnectionStatus::Disconnected);

        let mut result = make(3, &"b".repeat(64));
        handle_and_publish(&slot, &mut routes, Request::WorkspaceTarget, |_| None).unwrap();
        let ambiguous = Request::WorkspaceResult { request_id: 3, route: None,
            failure: Some(SelectionFailure::AmbiguousTabs) };
        assert_eq!(handle_and_publish(&slot, &mut routes, ambiguous, |_| None).unwrap()["status"], "BLOCKED");
        assert_eq!(result.try_recv().unwrap(), Err("HELIUM_AMBIGUOUS_TABS"));
        assert!(slot.lock().unwrap().is_none());

        let mut lost = make(4, &"b".repeat(64));
        slot.lock().unwrap().as_mut().unwrap().require_owner = Box::new(|| Err("GOAL_LEASE_REQUIRED"));
        assert!(handle_and_publish(&slot, &mut routes, Request::WorkspaceTarget, |_| None).unwrap()["value"].is_null());
        assert_eq!(lost.try_recv().unwrap(), Err("GOAL_LEASE_REQUIRED"));

        let mut result = make(5, &"b".repeat(64));
        slot.lock().unwrap().as_mut().unwrap().deadline = Instant::now();
        assert!(handle_and_publish(&slot, &mut routes, Request::WorkspaceTarget, |_| None).unwrap()["value"].is_null());
        assert_eq!(result.try_recv().unwrap(), Err("HELIUM_SELECTION_TIMEOUT"));

        // A fresh document must not inherit a previous binding revision.
        let fresh = Route { attach_id: 2, ..route() };
        routes.receive(Request::Attach { route: fresh.clone(), chat_digest: "b".repeat(64) }).unwrap();
        assert_eq!(routes.status(&fresh).unwrap().binding_revision, None);
        let mut lost = make(6, &"b".repeat(64));
        handle_and_publish(&slot, &mut routes, Request::WorkspaceTarget, |_| None).unwrap();
        slot.lock().unwrap().as_mut().unwrap().require_owner = Box::new(|| Err("GOAL_LEASE_REQUIRED"));
        let result = Request::WorkspaceResult { request_id: 6, route: Some(fresh.clone()), failure: None };
        let reply = handle_and_publish(&slot, &mut routes, result,
            |_| panic!("revoked owner cannot bind")).unwrap();
        assert_eq!(reply["status"], "BLOCKED");
        assert!(reply["bindingRevision"].is_null());
        assert_eq!(lost.try_recv().unwrap(), Err("GOAL_LEASE_REQUIRED"));
        assert_eq!(routes.status(&fresh).unwrap().binding_revision, None);
    }

}
