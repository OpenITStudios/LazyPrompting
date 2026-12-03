// Chromium Native Messaging metadata codec and route lifecycle. Offline source only.
// This module has no process launcher, browser registration, IPC access or
// execution authority. The eventual authenticated host owns all route admission.
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};

const MAX_FRAME: usize = 4096;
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
}

#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase", deny_unknown_fields)]
enum Request {
    Attach { route: Route },
    Detach { route: Route },
    UiHint {
        route: Route,
        binding_revision: u64,
        hint: UiHint,
    },
}

impl Request {
    fn valid(&self) -> bool {
        match self {
            Self::Attach { route } | Self::Detach { route } => route.valid(),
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
    // transcript, prompt, URL, script or arbitrary error text crosses here.
    binding_revision: Option<u64>,
}

impl Status {
    fn valid(&self) -> bool {
        self.route.valid()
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
}

// Clean EOF between frames is normal disconnect. Partial headers or payloads
// are errors; an invalid frame ends the link rather than resynchronizing.
fn read_request<R: Read>(reader: &mut R) -> Result<Option<Request>, &'static str> {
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
    // Deserialize directly to the typed schema: duplicate known fields and
    // unknown fields are rejected rather than normalized through Value.
    let request: Request = serde_json::from_slice(&payload).map_err(|_| "HELIUM_INVALID_REQUEST")?;
    if !request.valid() {
        return Err("HELIUM_INVALID_ROUTE");
    }
    Ok(Some(request))
}

// Only the future host-owned projection may call this encoder. A well-formed
// Connected status is not authentication, receipt verification or admission.
fn write_status<W: Write>(writer: &mut W, status: Status) -> Result<(), &'static str> {
    if !status.valid() {
        return Err("HELIUM_INVALID_ROUTE");
    }
    let payload = serde_json::to_vec(&Reply::Status { value: status })
        .map_err(|_| "HELIUM_SERIALIZE_FAILED")?;
    if payload.len() > MAX_FRAME {
        return Err("HELIUM_FRAME_SIZE");
    }
    writer.write_all(&(payload.len() as u32).to_ne_bytes())
        .and_then(|_| writer.write_all(&payload))
        .and_then(|_| writer.flush())
        .map_err(|_| "HELIUM_WRITE_FAILED")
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
    binding: Option<Binding>,
}

struct Binding {
    workspace_id: String,
    revision: u64,
    last_hint: Option<UiHint>,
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
            Request::Attach { route } => {
                if route.attach_id <= self.last_attach_id {
                    return Err("HELIUM_STALE_ATTACH");
                }
                self.last_attach_id = route.attach_id;
                if !self.entries.contains_key(&route.tab_id) && self.entries.len() >= MAX_ROUTES {
                    return Err("HELIUM_ROUTE_CAPACITY");
                }
                // Replace, never inherit a binding or a cached hint.
                self.entries.insert(route.tab_id, RouteEntry { route, binding: None });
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
    fn bind(&mut self, route: &Route, workspace_id: &str) -> Result<Status, &'static str> {
        if !crate::workspace_id::is_valid(workspace_id) {
            return Err("HELIUM_INVALID_WORKSPACE");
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
            binding_revision: entry.binding.as_ref().map(|binding| binding.revision),
        })
    }

    // Host revocation invalidates the route; it never alters durable chat
    // identity or clears a pending outbox. Reattach needs a new attach ID.
    fn revoke_workspace(&mut self, workspace_id: &str) {
        self.entries.retain(|_, entry| !entry.binding.as_ref()
            .is_some_and(|binding| binding.workspace_id == workspace_id));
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
            Request::Attach { route: route() },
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
        let status = Status { route: route(), status: ConnectionStatus::Disconnected, binding_revision: None };
        let mut bytes = Vec::new();
        write_status(&mut bytes, status).unwrap();
        assert_eq!(u32::from_ne_bytes(bytes[..4].try_into().unwrap()) as usize, bytes.len()-4);
        let value: serde_json::Value = serde_json::from_slice(&bytes[4..]).unwrap();
        assert_eq!(value, serde_json::json!({
            "type":"status","value":{
                "route":{"tabId":7,"documentId":"synthetic-doc","attachId":1},
                "status":"disconnected","bindingRevision":null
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
        let base = serde_json::json!({"type":"attach","route":{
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
        assert_eq!(read_request(&mut Cursor::new(frame(estimate_hint))), Err("HELIUM_INVALID_REQUEST"));
        let stale_revision = Request::UiHint { route: route(), binding_revision: 0, hint: UiHint::None };
        assert_eq!(read_request(&mut Cursor::new(frame(&serde_json::to_vec(&stale_revision).unwrap()))), Err("HELIUM_INVALID_ROUTE"));
    }

    #[test]
    fn connected_projection_requires_bound_revision() {
        for binding_revision in [None, Some(0), Some(MAX_SAFE_INTEGER + 1)] {
            let mut output = Vec::new();
            assert_eq!(write_status(&mut output, Status {
                route: route(), status: ConnectionStatus::Connected, binding_revision
            }), Err("HELIUM_INVALID_ROUTE"));
            assert!(output.is_empty());
        }
        let mut output = Vec::new();
        assert_eq!(write_status(&mut output, Status {
            route: route(), status: ConnectionStatus::Connected, binding_revision: Some(1)
        }), Ok(()));
        // Encoding success does not verify or authorize a host route.
    }

    #[test]
    fn route_binding_is_host_owned_and_hints_are_exact_and_deduplicated() {
        let mut routes = ConnectionRoutes::default();
        let first = route();
        let attach = Request::Attach { route: first.clone() };
        let wire = frame(&serde_json::to_vec(&attach).unwrap());
        assert_eq!(routes.receive(read_request(&mut Cursor::new(wire)).unwrap().unwrap()), Ok(None));
        assert_eq!(routes.status(&first).unwrap().binding_revision, None);
        let hint = |revision, hint| Request::UiHint {
            route: first.clone(), binding_revision: revision, hint,
        };
        assert_eq!(routes.receive(hint(1, UiHint::Error)), Err("HELIUM_ROUTE_UNBOUND"));
        assert_eq!(routes.bind(&first, "workspace-00"), Err("HELIUM_INVALID_WORKSPACE"));
        let bound = routes.bind(&first, "workspace-01").unwrap();
        assert_eq!(bound.status, ConnectionStatus::Disconnected);
        assert_eq!(bound.binding_revision, Some(1));
        assert_eq!(routes.bind(&first, "workspace-01"), Ok(bound));
        assert_eq!(routes.bind(&first, "workspace-02"), Err("HELIUM_ROUTE_ALREADY_BOUND"));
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
    fn spa_navigation_and_detach_do_not_reuse_bindings() {
        let mut routes = ConnectionRoutes::default();
        let old = route();
        routes.receive(Request::Attach { route: old.clone() }).unwrap();
        routes.bind(&old, "workspace-01").unwrap();
        let new = Route { attach_id: 2, ..old.clone() };
        routes.receive(Request::Attach { route: new.clone() }).unwrap();
        assert_eq!(routes.receive(Request::Attach { route: old.clone() }), Err("HELIUM_STALE_ATTACH"));
        assert_eq!(routes.receive(Request::Detach { route: old.clone() }), Err("HELIUM_STALE_ROUTE"));
        assert_eq!(routes.bind(&old, "workspace-01"), Err("HELIUM_STALE_ROUTE"));
        assert_eq!(routes.status(&new).unwrap().binding_revision, None);
        assert_eq!(routes.bind(&new, "workspace-01").unwrap().binding_revision, Some(2));
        assert_eq!(routes.receive(Request::UiHint {
            route: new.clone(), binding_revision: 1, hint: UiHint::Limit,
        }), Err("HELIUM_STALE_BINDING"));
        routes.receive(Request::Detach { route: new.clone() }).unwrap();
        assert!(routes.entries.is_empty());
        assert_eq!(routes.receive(Request::Attach { route: new.clone() }), Err("HELIUM_STALE_ATTACH"));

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
            routes.receive(Request::Attach { route: route.clone() }).unwrap();
            if n == 2 {
                assert_eq!(routes.bind(&route, "workspace-01"), Err("HELIUM_WORKSPACE_ALREADY_BOUND"));
            }
            routes.bind(&route, &format!("workspace-{n:02}")).unwrap();
        }
        assert_eq!(routes.receive(Request::Attach { route: make(11) }), Err("HELIUM_ROUTE_CAPACITY"));
        routes.receive(Request::Detach { route: make(1) }).unwrap();
        assert_eq!(routes.receive(Request::Attach { route: make(11) }), Err("HELIUM_STALE_ATTACH"));
        routes.receive(Request::Attach { route: make(12) }).unwrap();
        routes.bind(&make(12), "workspace-01").unwrap();
        assert_eq!(routes.entries.len(), MAX_ROUTES);
    }

}
