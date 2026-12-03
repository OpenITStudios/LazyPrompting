// Chromium Native Messaging metadata codec. Offline source foundation only.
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
    // Fresh request ID for every attach on one connection, including SPA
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
}
