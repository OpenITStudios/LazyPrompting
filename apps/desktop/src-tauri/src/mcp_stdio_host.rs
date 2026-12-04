use crate::mcp_capabilities::{code_mode_native_catalog, search_capabilities, CAPABILITIES};
use serde_json::{json, Value};
use std::borrow::Cow;
use std::io::{self, BufRead, Read, Write};

pub(crate) fn run() -> Result<(), Box<dyn std::error::Error>> {
    // MCP initialize/discovery must respond without waiting for GUI startup.
    // The native host starts lazily on the first browser or goal operation.
    let mut stdin = io::stdin().lock();
    let mut stdout = io::stdout().lock();
    run_with(&mut stdin, &mut stdout).map_err(Into::into)
}

// The stdio transport is the MCP standard, so any conforming client can use
// this facade. Keep the protocol surface predictable for every client instead
// of assuming the Codex request order.
const PROTOCOL_VERSION: &str = "2025-03-26";

const INSTRUCTIONS: &str = "LazyPrompting desktop control. Use status for passive discovery. For a saved workspace, call workspace_browser.open with only workspaceId; it starts the native host and requests provisioned Helium metadata binding in one operation. Do not pre-start a separate pairing request. Use desktop.ensure for host-only startup or helium_connection.ensure without workspaceId for link-only activation. If pairing or closing is in progress, inspect status instead of blindly retrying. Prefer code_mode.catalog and code_mode.execute for bounded composition. Discovery and invocation remain available through four public MCP tools. Native receipts do not grant browser navigation, page contents, writes, ChatGPT send, or worker dispatch. All existing native permissions and STOP gates remain authoritative.";

fn run_with(input: &mut impl BufRead, output: &mut impl Write) -> io::Result<()> {
    let mut line = Vec::new();
    loop {
        line.clear();
        if (&mut *input)
            .take(1024 * 1024 + 1)
            .read_until(b'\n', &mut line)?
            == 0
        {
            break;
        }
        if line.len() > 1024 * 1024 {
            return Err(io::Error::other("MCP message too large"));
        }
        let request = match serde_json::from_slice::<Value>(&line) {
            Ok(request) => request,
            Err(_) => {
                send(
                    output,
                    json!({"jsonrpc":"2.0","id":null,
                    "error":{"code":-32700,"message":"Parse error"}}),
                )?;
                continue;
            }
        };
        if request["jsonrpc"] != "2.0" || request["method"].as_str().is_none() {
            send(
                output,
                json!({"jsonrpc":"2.0","id":request.get("id"),
                "error":{"code":-32600,"message":"Invalid Request"}}),
            )?;
            continue;
        }
        // A notification has no id and never receives a reply.
        let Some(id) = request.get("id").cloned() else {
            continue;
        };
        let mut reply = handle(&request);
        reply["jsonrpc"] = json!("2.0");
        reply["id"] = id;
        send(output, reply)?;
    }
    Ok(())
}

fn handle(request: &Value) -> Value {
    let method = request["method"].as_str().unwrap_or_default();
    // The incoming JSON tree is already owned by this request. Keep
    // discovery/call params borrowed instead of cloning the entire subtree.
    let params = &request["params"];
    match method {
        "initialize" => {
            // Accept a missing version and answer with the supported one.
            if !params["protocolVersion"].is_null() && !params["protocolVersion"].is_string() {
                return json!({"error":{"code":-32602,"message":"Invalid initialize"}});
            }
            json!({"result":{"protocolVersion":PROTOCOL_VERSION,
                "capabilities":{"tools":{"listChanged":false}},
                "serverInfo":{"name":"lazyprompting","version":env!("CARGO_PKG_VERSION")},
                "instructions":INSTRUCTIONS}})
        }
        "ping" => json!({"result":{}}),
        "tools/list" => json!({"result":{"tools":tools()}}),
        "tools/call" => json!({"result":match call(params) {
            Ok(value) => json!({"structuredContent":value,"content":[{"type":"text","text":value.to_string()}]}),
            Err(code) => json!({"isError":true,"content":[{"type":"text","text":code}]}),
        }}),
        // Clients probe these before deciding what to show. An empty list is a
        // truthful answer for a facade that owns no resources or prompts.
        "resources/list" => json!({"result":{"resources":[]}}),
        "resources/templates/list" => json!({"result":{"resourceTemplates":[]}}),
        "prompts/list" => json!({"result":{"prompts":[]}}),
        _ => json!({"error":{"code":-32601,"message":"Method not found"}}),
    }
}

fn send(stdout: &mut impl Write, message: Value) -> io::Result<()> {
    serde_json::to_writer(&mut *stdout, &message)?;
    stdout.write_all(b"\n")?;
    stdout.flush()
}

fn tools() -> Value {
    json!([
        {"name":"status","description":"Report what the LazyPrompting MCP controls",
            "inputSchema":{"type":"object","properties":{},"additionalProperties":false}},
        {"name":"search_capabilities","description":"Find LazyPrompting browser and goal run capabilities",
            "inputSchema":{"type":"object","properties":{"query":{"type":"string","maxLength":256}},"required":["query"],"additionalProperties":false}},
        {"name":"describe_capability","description":"Get arguments for one LazyPrompting capability",
            "inputSchema":{"type":"object","properties":{"name":{"type":"string"}},"required":["name"],"additionalProperties":false}},
        {"name":"invoke_capability","description":"Invoke a LazyPrompting browser or goal run capability.",
            "inputSchema":{"type":"object","properties":{"name":{"type":"string"},"arguments":{"type":"object"}},"required":["name","arguments"],"additionalProperties":false}}
    ])
}

// Some clients pass a nested object as a JSON string. Accept both shapes; the
// parsed object still goes through the same native validation and admission.
fn object_or_parsed(value: &Value) -> Result<Cow<'_, Value>, String> {
    let parsed = match value {
        // Object arguments are already parsed by the trusted MCP decoder.
        Value::Object(_) => Cow::Borrowed(value),
        Value::String(text) => Cow::Owned(
            serde_json::from_str::<Value>(text).map_err(|_| "INVALID_ARGUMENTS".to_owned())?,
        ),
        Value::Null => Cow::Owned(Value::Object(Default::default())),
        _ => return Err("INVALID_ARGUMENTS".into()),
    };
    if parsed.is_object() {
        Ok(parsed)
    } else {
        Err("INVALID_ARGUMENTS".into())
    }
}

// Validate the bounded host projection; never trust arbitrary IPC fields.
fn helium_status_projection(result: Result<Value, String>) -> Value {
    let status = result.ok().and_then(|value| {
        if value.as_object().is_none_or(|object| object.len() != 1) {
            return None;
        }
        match value["status"].as_str()? {
            "DISCONNECTED" => Some("DISCONNECTED"),
            "PAIRING_OR_CLOSING" => Some("PAIRING_OR_CLOSING"),
            "PAIRED_METADATA_ONLY" => Some("PAIRED_METADATA_ONLY"),
            "COMPANION_NO_RESPONSE" => Some("COMPANION_NO_RESPONSE"),
            _ => None,
        }
    });
    json!({
        "source":if status.is_some() {"NATIVE_HOST"} else {"UNAVAILABLE"},
        "status":status.unwrap_or("UNKNOWN"),
        "workspaceBindingAvailable":false,
        "automationEnabled":false
    })
}

// Startup is separate from Helium activation. Reuse the authenticated native
// status request instead of a new IPC command or the unauthenticated host ping.
fn desktop_ensure_receipt(result: Result<Value, String>) -> Result<Value, String> {
    let link = helium_status_projection(Ok(result?));
    if link["source"] != "NATIVE_HOST" {
        return Err("DESKTOP_HOST_STATUS_INVALID".into());
    }
    Ok(json!({"host":"RESPONDED","heliumLink":link,"uiVisibility":"NOT_VERIFIED"}))
}

fn call(params: &Value) -> Result<Value, String> {
    let input = object_or_parsed(&params["arguments"])?;
    match params["name"].as_str() {
        Some("status") => Ok(json!({"backend":"HELIUM","openBrowserIn":"Helium",
                   "legacyDesktopWorkspaceViews":"MIGRATION_PENDING",
                   "targetBackend":"HELIUM","heliumLink":helium_status_projection(crate::browser_mcp_pipe::read_helium_status()),
                   "goalRun":"CODEX_V1_WORKTREE_WRITE_OR_READ_ONLY",
                   "agentV2":"SOURCE_ONLY_PREPARE_STATUS_STOP_NO_DISPATCH",
                   "chatgptTransport":"MANUAL_HANDOFF_ONLY_NO_AUTHENTICATED_SESSION"})),
        Some("search_capabilities") => {
            let query = input["query"].as_str().ok_or("INVALID_ARGUMENTS")?;
            Ok(json!({"results":search_capabilities(query)}))
        }
        Some("describe_capability" | "invoke_capability") => {
            let name = input["name"].as_str().ok_or("INVALID_ARGUMENTS")?;
            let (_, description) = CAPABILITIES
                .iter()
                .find(|(candidate, _)| *candidate == name)
                .ok_or("UNKNOWN_CAPABILITY")?;
            if name == "desktop.ensure" {
                if params["name"] == "describe_capability" {
                    return Ok(json!({"name":name,"description":description,
                        "inputSchema":{"type":"object","properties":{},
                            "additionalProperties":false},"effect":"CONTROL"}));
                }
                if input["arguments"].is_null() {
                    return Err("INVALID_ARGUMENTS".into());
                }
                let args = object_or_parsed(&input["arguments"])?;
                if !args.as_object().is_some_and(|fields| fields.is_empty()) {
                    return Err("INVALID_ARGUMENTS".into());
                }
                return desktop_ensure_receipt(crate::browser_mcp_pipe::request(
                    json!({"heliumStatus":true})));
            }
            if name == "helium_connection.ensure" {
                if params["name"] == "describe_capability" {
                    return Ok(json!({"name":name,"description":description,
                        "inputSchema":{"type":"object","properties":{"workspaceId":{
                            "type":"string","pattern":"^workspace-(0[1-9]|10)$"}},
                            "additionalProperties":false}}));
                }
                let args = object_or_parsed(&input["arguments"])?;
                let fields = args.as_object().ok_or("INVALID_ARGUMENTS")?;
                if fields.is_empty() {
                    return crate::browser_mcp_pipe::request(json!({"heliumEnsure":true}));
                }
                if fields.len() != 1 || !args["workspaceId"].as_str()
                    .is_some_and(crate::workspace_id::is_valid) {
                    return Err("INVALID_ARGUMENTS".into());
                }
                return crate::browser_mcp_pipe::request(json!({
                    "heliumEnsure":true,"workspaceId":args["workspaceId"]}));
            }
            if let Some(action) = name.strip_prefix("code_mode.") {
                if !matches!(action, "catalog" | "execute") {
                    return Err("UNKNOWN_CAPABILITY".into());
                }
                if params["name"] == "describe_capability" {
                    let schema = if action == "catalog" {
                        json!({"type":"object","properties":{},"additionalProperties":false})
                    } else {
                        json!({"type":"object","properties":{
                            "code":{"type":"string","minLength":1,"maxLength":4096},
                            "runId":{"type":"string","minLength":69,"maxLength":69,
                                "description":"Existing Codex V1 goal lease owned by this MCP client; optional"},
                            "workspaceId":{"type":"string",
                                "pattern":"^workspace-(0[1-9]|10)$",
                                "description":"Retired embedded supporting-tab scope; use heliumWorkspaceId"},
                            "agentRunId":{"type":"string","minLength":69,"maxLength":69,
                                "description":"Existing Agent V2 source-only run lease; never worker dispatch"},
                            "effectPolicy":{"type":"boolean","const":true,
                                "description":"Owner-leased native Agent V2 effect-denial reasons; no reservation or dispatch"},
                            "receipt":{"type":"object","required":["taskId","turnId"],
                                "additionalProperties":false,
                                "properties":{
                                  "taskId":{"type":"string","pattern":"^task-[1-8]$"},
                                  "turnId":{"type":"string","minLength":1,"maxLength":128}}},
                            "repositoryStatus":{"type":"boolean","const":true,
                                "description":"Read only Git status counts in existing owner-leased approved Agent V2 source scope"},
                            "handoffWorkspaceId":{"type":"string",
                                "pattern":"^workspace-(0[1-9]|10)$",
                                "description":"Existing workspace lease for one host-reviewed manual draft; no send"},
                            "heliumWorkspaceId":{"type":"string",
                                "pattern":"^workspace-(0[1-9]|10)$",
                                "description":"Explicit native metadata binding before interpretation; existing lease required; optional same goalWorkspaceId only; no send"},
                            "goalWorkspaceId":{"type":"string",
                                "pattern":"^workspace-(0[1-9]|10)$",
                                "description":"Existing owned workspace for read-only approved ChatGPT goal status; no send"}},
                            "required":["code"],"additionalProperties":false})
                    };
                    return Ok(json!({"name":name,"description":description,
                        "inputSchema":schema,
                        "effect":if action=="execute" {
                            "READ_OR_HOST_MANUAL_DRAFT_OR_LOCAL_BINDING"
                        }else{"READ_ONLY"}}));
                }
                let arguments = object_or_parsed(&input["arguments"])?;
                let object = arguments.as_object().ok_or("INVALID_ARGUMENTS")?;
                if action == "catalog" && !object.is_empty() {
                    return Err("INVALID_ARGUMENTS".into());
                }
                if action == "execute" {
                    let allowed = |key: &str| {
                        matches!(
                            key,
                            "code"
                                | "runId"
                                | "workspaceId"
                                | "agentRunId"
                                | "receipt"
                                | "repositoryStatus"
                                | "handoffWorkspaceId"
                                | "goalWorkspaceId"
                                | "heliumWorkspaceId"
                                | "effectPolicy"
                        )
                    };
                    let receipt_ok = if let Some(receipt) = object.get("receipt") {
                        let fields = receipt.as_object().ok_or("INVALID_ARGUMENTS")?;
                        object.contains_key("runId")
                            && fields.len() == 2
                            && fields.contains_key("taskId")
                            && fields.contains_key("turnId")
                            && fields["taskId"].as_str().is_some_and(|id| {
                                matches!(
                                    id,
                                    "task-1"
                                        | "task-2"
                                        | "task-3"
                                        | "task-4"
                                        | "task-5"
                                        | "task-6"
                                        | "task-7"
                                        | "task-8"
                                )
                            })
                            && fields["turnId"].as_str().is_some_and(|id| {
                                !id.is_empty()
                                    && id.len() <= 128
                                    && id
                                        .bytes()
                                        .all(|c| c.is_ascii_alphanumeric() || b"_:-".contains(&c))
                            })
                    } else {
                        true
                    };
                    if object.is_empty()
                        || object.len() > 9
                        || object.keys().any(|key| !allowed(key))
                        || (object.contains_key("repositoryStatus")
                            && (!object.contains_key("agentRunId")
                                || arguments["repositoryStatus"] != true))
                        || (object.contains_key("effectPolicy")
                            && (!object.contains_key("agentRunId")
                                || arguments["effectPolicy"] != true))
                        || !arguments["code"]
                            .as_str()
                            .is_some_and(|code| !code.trim().is_empty() && code.len() <= 4096)
                        || ["runId", "agentRunId"].iter().any(|key| {
                            object.contains_key(*key)
                                && !arguments[*key].as_str().is_some_and(|id| id.len() == 69)
                        })
                        || (object.contains_key("workspaceId")
                            && !arguments["workspaceId"]
                                .as_str()
                                .is_some_and(|id| crate::workspace_id::is_valid(id)))
                        || (object.contains_key("handoffWorkspaceId")
                            && !arguments["handoffWorkspaceId"]
                                .as_str()
                                .is_some_and(|id| crate::workspace_id::is_valid(id)))
                        || (object.contains_key("goalWorkspaceId")
                            && (!arguments["goalWorkspaceId"]
                                .as_str()
                                .is_some_and(|id| crate::workspace_id::is_valid(id))
                                || ["runId","agentRunId","workspaceId"].iter()
                                   .any(|key| object.contains_key(*key))
                                || (object.contains_key("handoffWorkspaceId")
                                    && arguments["handoffWorkspaceId"] != arguments["goalWorkspaceId"])))
                        || (object.contains_key("heliumWorkspaceId")
                            && (!arguments["heliumWorkspaceId"].as_str().is_some_and(crate::workspace_id::is_valid)
                                || object.keys().any(|key| !matches!(key.as_str(),
                                    "code" | "heliumWorkspaceId" | "goalWorkspaceId"))
                                || (object.contains_key("goalWorkspaceId")
                                    && arguments["goalWorkspaceId"] != arguments["heliumWorkspaceId"])))
                        || !receipt_ok
                    {
                        return Err("INVALID_ARGUMENTS".into());
                    }
                }
                if action == "execute" && object.contains_key("workspaceId") {
                    return Err("HELIUM_LEGACY_BROWSER_UNAVAILABLE".into());
                }
                return crate::browser_mcp_pipe::request(
                    json!({"codeModeAction":action,"arguments":arguments,
                           "nativeCatalog":code_mode_native_catalog()}),
                );
            }
            if let Some(action) = name.strip_prefix("agent_run.") {
                if params["name"] == "describe_capability" {
                    return Ok(json!({"name":name,"description":description,
                        "inputSchema":crate::agent_goal_authority::schema(action)}));
                }
                if !matches!(action, "prepare" | "status" | "stop" | "review_execution") {
                    return Err("UNKNOWN_CAPABILITY".into());
                }
                let arguments = object_or_parsed(&input["arguments"])?;
                return crate::browser_mcp_pipe::request(
                    json!({"agentRunAction":action,"arguments":arguments}),
                );
            }
            if let Some(action) = name.strip_prefix("workspace_goal.") {
                if !matches!(action, "prepare" | "status") {
                    return Err("UNKNOWN_CAPABILITY".into());
                }
                if params["name"] == "describe_capability" {
                    return Ok(json!({"name":name,"description":description,
                        "inputSchema":crate::workspace_goal_native::schema(action)}));
                }
                let arguments = object_or_parsed(&input["arguments"])?;
                return crate::browser_mcp_pipe::request(json!({
                    "workspaceGoalAction":action,"arguments":arguments
                }));
            }
            if let Some(action) = name.strip_prefix("goal_run.") {
                if params["name"] == "describe_capability" {
                    return Ok(
                        json!({"name":name,"description":description,"inputSchema":crate::goal_runs::schema(action)}),
                    );
                }
                let capability_arguments = object_or_parsed(&input["arguments"])?;
                return crate::browser_mcp_pipe::request(
                    json!({"goalAction":action,"arguments":capability_arguments}),
                );
            }
            if name == "workspace_chat.rollover_status" {
                if params["name"] == "describe_capability" {
                    return Ok(json!({"name":name,"description":description,
                        "inputSchema":{"type":"object","properties":{
                            "workspaceId":{"type":"string",
                              "pattern":"^workspace-(0[1-9]|10)$"}
                         },"required":["workspaceId"],"additionalProperties":false}}));
                }
                let args = object_or_parsed(&input["arguments"])?;
                if args.as_object().is_none_or(|obj|
                    obj.len()!=1 || obj.get("workspaceId").and_then(Value::as_str)
                        .is_none_or(|id| !crate::workspace_id::is_valid(id)))
                { return Err("INVALID_CHAT_ROLLOVER_ARGUMENTS".into()); }
                return crate::browser_mcp_pipe::request(json!({
                    "chatRolloverAction":"status","arguments":args
                }));
            }
            // A client-neutral, read-only handoff; every invocation goes via
            // the installed native host's process identity and workspace lease.
            // No prompt is sent to ChatGPT or recorded as an authenticated turn.
            if name == "workspace_chat.prepare_handoff" {
                if params["name"] == "describe_capability" {
                    return Ok(json!({"name":name,"description":description,
                        "inputSchema":crate::chat_manual_handoff::schema()}));
                }
                let arguments = object_or_parsed(&input["arguments"])?;
                return crate::browser_mcp_pipe::request(
                    json!({"manualChatAction":"prepare_handoff","arguments":arguments}),
                );
            }
            let action = name.trim_start_matches("workspace_browser.");
            if params["name"] == "describe_capability" {
                let mut schema = json!({"type":"object","properties":{"workspaceId":{"type":"string","pattern":"^workspace-(0[1-9]|10)$"}},"required":["workspaceId"],"additionalProperties":false});
                // Open uses the existing saved bookmark only. Keep the old
                // unavailable navigate contract discoverable for compatibility.
                if action == "navigate" {
                    schema["properties"]["address"] = json!({"type":"string","maxLength":2048});
                    schema["required"] = json!(["workspaceId", "address"]);
                }
                if action == "observe" {
                    schema["properties"]["mode"] = json!({"type":"string",
                       "enum":["compact","delta"],"default":"compact"});
                }
                return Ok(json!({"name":name,"description":description,"inputSchema":schema,
                    "availability":if matches!(action,"open"|"release"|"observe") {"HELIUM_METADATA_ONLY"} else {"UNAVAILABLE_DURING_MIGRATION"}}));
            }
            let args = object_or_parsed(&input["arguments"])?;
            let args = args.as_object().ok_or("INVALID_ARGUMENTS")?;
            let workspace = args
                .get("workspaceId")
                .and_then(Value::as_str)
                .ok_or("INVALID_WORKSPACE")?;
            crate::workspace_id::validate(workspace)?;
            let mut request = json!({"workspaceId":workspace,"action":action});
            if action == "observe" {
                if args.keys().any(|key| !matches!(key.as_str(), "workspaceId" | "mode")) {
                    return Err("INVALID_ARGUMENTS".into());
                }
                if let Some(mode) = args.get("mode") {
                    let mode = mode.as_str().ok_or("OBSERVATION_INVALID_MODE")?;
                    if !matches!(mode, "compact" | "delta") {
                        return Err("OBSERVATION_INVALID_MODE".into());
                    }
                    if mode == "delta" {
                        return Err("HELIUM_LEGACY_BROWSER_UNAVAILABLE".into());
                    }
                    request["mode"] = json!(mode);
                }
                return crate::browser_mcp_pipe::request(request);
            }
            if matches!(action, "open" | "navigate") && args.len() == 2 {
                request["address"] = json!(args
                    .get("address")
                    .and_then(Value::as_str)
                    .ok_or("INVALID_BROWSER_ADDRESS")?);
            } else if action == "navigate" || args.len() != 1 {
                return Err("INVALID_ARGUMENTS".into());
            }
            if !matches!(action, "open" | "release") || request.get("address").is_some() {
                return Err("HELIUM_LEGACY_BROWSER_UNAVAILABLE".into());
            }
            crate::browser_mcp_pipe::request(request)
        }
        _ => Err("UNKNOWN_TOOL".into()),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn native_goal_intake_and_scope_bound_code_mode_have_no_direct_dispatch() {
        use super::call;
        use serde_json::json;
        for name in ["workspace_goal.prepare","workspace_goal.status"] {
            let view=call(&json!({"name":"describe_capability",
                "arguments":{"name":name}})).unwrap();
            assert_eq!(view["name"],name);
            assert_eq!(view["inputSchema"]["additionalProperties"],false);
            assert!(view["inputSchema"]["properties"].get("approved").is_none());
            assert!(view["inputSchema"]["properties"].get("send").is_none());
        }
        let spec=call(&json!({"name":"describe_capability",
            "arguments":{"name":"code_mode.execute"}})).unwrap();
        assert_eq!(spec["inputSchema"]["properties"]["goalWorkspaceId"]["pattern"],
            "^workspace-(0[1-9]|10)$");
        for invalid in [
            json!({"code":"return 1;","goalWorkspaceId":"workspace-11"}),
            json!({"code":"return 1;","goalWorkspaceId":"workspace-01",
                "workspaceId":"workspace-02"}),
            json!({"code":"return 1;","goalWorkspaceId":"workspace-01",
                "handoffWorkspaceId":"workspace-02"}),
            json!({"code":"return 1;","goalWorkspaceId":"workspace-01",
                "runId":"12345678-1234-1234-1234-123456789abc.0123456789abcdef0123456789abcdef"})
        ] {
            let result=call(&json!({"name":"invoke_capability","arguments":{
                "name":"code_mode.execute","arguments":invalid}}));
            assert!(result.is_err(),"cross-goal scope must be denied before native host");
        }
    }

    #[test]
    fn code_mode_contract_requires_no_native_launch_for_discovery() {
        use super::{call, tools};
        use serde_json::json;
        let spec = call(&json!({"name":"describe_capability",
            "arguments":{"name":"code_mode.execute"}}))
        .unwrap();
        assert_eq!(spec["effect"], "READ_OR_HOST_MANUAL_DRAFT_OR_LOCAL_BINDING");
        assert_eq!(spec["inputSchema"]["properties"]["heliumWorkspaceId"]["pattern"], "^workspace-(0[1-9]|10)$");
        assert_eq!(spec["inputSchema"]["properties"]["code"]["maxLength"], 4096);
        assert_eq!(spec["inputSchema"]["properties"]["runId"]["maxLength"], 69);
        assert_eq!(
            spec["inputSchema"]["properties"]["workspaceId"]["pattern"],
            "^workspace-(0[1-9]|10)$"
        );
        assert_eq!(
            spec["inputSchema"]["properties"]["agentRunId"]["maxLength"],
            69
        );
        assert_eq!(
            spec["inputSchema"]["properties"]["receipt"]["additionalProperties"],
            false
        );
        assert_eq!(
            spec["inputSchema"]["properties"]["repositoryStatus"]["const"],
            true
        );
        assert_eq!(
            spec["inputSchema"]["properties"]["effectPolicy"]["const"],
            true
        );
        for invalid in [
            json!({"code":"return 1;","effectPolicy":true}),
            json!({"code":"return 1;","effectPolicy":false,
                "agentRunId":"12345678-1234-1234-1234-123456789abc.0123456789abcdef0123456789abcdef"}),
        ] {
            let answer = call(&json!({"name":"invoke_capability","arguments":{
                "name":"code_mode.execute","arguments":invalid}}));
            assert_eq!(answer.unwrap_err(), "INVALID_ARGUMENTS");
        }
        assert_eq!(
            spec["inputSchema"]["properties"]["handoffWorkspaceId"]["pattern"],
            "^workspace-(0[1-9]|10)$"
        );
        let bad_handoff = call(&json!({"name":"invoke_capability",
            "arguments":{"name":"code_mode.execute","arguments":{
                "code":"return 1;","handoffWorkspaceId":"workspace-11"}}}));
        assert_eq!(bad_handoff.unwrap_err(), "INVALID_ARGUMENTS");
        let no_scope = call(&json!({"name":"invoke_capability","arguments":{
            "name":"code_mode.execute","arguments":{
                "code":"return 1;","repositoryStatus":true}}}));
        assert_eq!(no_scope.unwrap_err(), "INVALID_ARGUMENTS");
        for arguments in [
            json!({"code":"return 1;","agentRunId":"bad"}),
            json!({"code":"return 1;","receipt":{"taskId":"task-1","turnId":"turn-01"}}),
            json!({"code":"return 1;","receipt":{"taskId":"../secret","turnId":"turn-01"},
                "runId":"12345678-1234-1234-1234-123456789abc.0123456789abcdef0123456789abcdef"}),
            json!({"code":"return 1;","receipt":{"taskId":"task-1",
                "turnId":"../private"},"runId":"12345678-1234-1234-1234-123456789abc.0123456789abcdef0123456789abcdef"}),
            json!({"code":"return 1;","receipt":{"taskId":"task-1",
                "turnId":"turn-01","grant":true},"runId":"12345678-1234-1234-1234-123456789abc.0123456789abcdef0123456789abcdef"}),
        ] {
            let result = call(&json!({"name":"invoke_capability",
                "arguments":{"name":"code_mode.execute","arguments":arguments}}));
            assert_eq!(result.unwrap_err(), "INVALID_ARGUMENTS");
        }
        let invalid_workspace = call(&json!({"name":"invoke_capability",
            "arguments":{"name":"code_mode.execute",
                "arguments":{"code":"return 1;","workspaceId":"workspace-11"}}}));
        assert_eq!(invalid_workspace.unwrap_err(), "INVALID_ARGUMENTS");
        let malformed_run = call(&json!({"name":"invoke_capability",
            "arguments":{"name":"code_mode.execute",
                "arguments":{"code":"return 1;","runId":"invalid"}}}));
        assert_eq!(malformed_run.unwrap_err(), "INVALID_ARGUMENTS");
        assert_eq!(tools().as_array().unwrap().len(), 4);
        let native = super::code_mode_native_catalog();
        assert_eq!(native["source"], "NATIVE_MCP_CATALOG");
        assert_eq!(native["capabilities"].as_array().unwrap().len(), super::CAPABILITIES.len());
        assert!(native["capabilities"]
            .as_array()
            .unwrap()
            .iter()
            .all(|item| item["invocableFromCode"] == false));
        assert!(native["capabilities"]
            .as_array()
            .unwrap()
            .iter()
            .all(|item| item["effect"] != "UNCLASSIFIED"));
        let navigation = native["capabilities"]
            .as_array()
            .unwrap()
            .iter()
            .find(|item| item["name"] == "workspace_browser.navigate")
            .unwrap();
        assert_eq!(navigation["effect"], "NAVIGATION");
        let code = native["capabilities"]
            .as_array()
            .unwrap()
            .iter()
            .find(|item| item["name"] == "code_mode.execute")
            .unwrap();
        assert_eq!(code["effect"], "COMPOSITION_OR_HOST_DRAFT");
        assert_eq!(code["permission"], "NATIVE_EFFECT_BROKER");
        assert!(navigation["codeModeAlias"].is_null());
        let read = native["capabilities"]
            .as_array()
            .unwrap()
            .iter()
            .find(|item| item["name"] == "goal_run.status")
            .unwrap();
        assert_eq!(read["codeModeAlias"], "goal.status");
        let invalid = call(&json!({"name":"invoke_capability",
            "arguments":{"name":"code_mode.execute",
                "arguments":{"code":"return 1;","unexpected":true}}}));
        assert_eq!(invalid.unwrap_err(), "INVALID_ARGUMENTS");
    }

    use super::*;

    fn exchange(requests: &[Value]) -> Vec<Value> {
        let mut input = Vec::new();
        for request in requests {
            input.extend_from_slice(&serde_json::to_vec(request).unwrap());
            input.push(b'\n');
        }
        let mut output = Vec::new();
        run_with(&mut input.as_slice(), &mut output).unwrap();
        String::from_utf8(output)
            .unwrap()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }

    // The installed facade still negotiates 2025-03-26. Older clients may
    // rely on JSON in content.text rather than structuredContent, so do not
    // shrink the fallback until a negotiated client capability is proven.
    #[test]
    fn legacy_text_payload_matches_structured_result() {
        let replies = exchange(&[
            json!({"jsonrpc":"2.0","id":1,"method":"initialize",
                "params":{"protocolVersion":"2025-03-26"}}),
            json!({"jsonrpc":"2.0","id":2,"method":"tools/call",
                "params":{"name":"status","arguments":{}}}),
        ]);
        assert_eq!(replies[0]["result"]["protocolVersion"], PROTOCOL_VERSION);
        let result = &replies[1]["result"];
        let text = result["content"][0]["text"].as_str().unwrap();
        let legacy: Value = serde_json::from_str(text).unwrap();
        assert_eq!(legacy, result["structuredContent"]);
    }

    // A Claude-style client: initialize, initialized notification, list, call.
    #[test]
    fn a_generic_client_sequence_is_answered() {
        let replies = exchange(&[
            json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{
                "protocolVersion":"2025-03-26","capabilities":{},
                "clientInfo":{"name":"generic-client","version":"1"}}}),
            json!({"jsonrpc":"2.0","method":"notifications/initialized"}),
            json!({"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}),
            json!({"jsonrpc":"2.0","id":3,"method":"tools/call","params":{
                "name":"status","arguments":{}}}),
        ]);
        // The notification must not produce a reply.
        assert_eq!(replies.len(), 3);
        assert_eq!(replies[0]["result"]["protocolVersion"], PROTOCOL_VERSION);
        assert_eq!(replies[0]["result"]["serverInfo"]["name"], "lazyprompting");
        let tools = replies[1]["result"]["tools"].as_array().unwrap();
        assert_eq!(tools.len(), 4);
        for tool in tools {
            assert!(tool["inputSchema"]["type"] == "object");
            assert!(tool["description"].as_str().is_some_and(|d| !d.is_empty()));
        }
        assert_eq!(replies[2]["result"]["content"][0]["type"], "text");
    }

    // Both priority MCP clients discover the exact same read-only ChatGPT
    // handoff capability. The discovery path has no host/browser side effect.
    #[test]
    fn codex_and_opencode_have_identical_manual_chat_contract() {
        for client in ["codex", "opencode"] {
            let replies = exchange(&[
                json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{
                    "protocolVersion":"2025-03-26","capabilities":{},
                    "clientInfo":{"name":client,"version":"1"}}}),
                json!({"jsonrpc":"2.0","id":2,"method":"tools/call","params":{
                    "name":"describe_capability","arguments":{
                        "name":"workspace_chat.prepare_handoff"}}}),
                json!({"jsonrpc":"2.0","id":3,"method":"tools/call","params":{
                    "name":"status","arguments":{}}}),
            ]);
            assert_eq!(replies.len(), 3);
            let spec = &replies[1]["result"]["structuredContent"];
            assert_eq!(spec["name"], "workspace_chat.prepare_handoff");
            assert_eq!(spec["inputSchema"]["additionalProperties"], false);
            let status = &replies[2]["result"]["structuredContent"];
            assert_eq!(
                status["chatgptTransport"],
                "MANUAL_HANDOFF_ONLY_NO_AUTHENTICATED_SESSION"
            );
        }
    }

    #[test]
    fn codex_and_opencode_discover_the_same_compact_observation_schema() {
        for client in ["codex", "opencode"] {
            let replies = exchange(&[
                json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{
                    "clientInfo":{"name":client,"version":"1"}}}),
                json!({"jsonrpc":"2.0","id":2,"method":"tools/call","params":{
                    "name":"describe_capability","arguments":{
                        "name":"workspace_browser.observe"}}}),
                json!({"jsonrpc":"2.0","id":3,"method":"tools/call","params":{
                    "name":"search_capabilities","arguments":{"query":"workspace_browser.observe"}}}),
            ]);
            let schema = &replies[1]["result"]["structuredContent"]["inputSchema"];
            assert_eq!(schema["additionalProperties"], false);
            assert_eq!(
                schema["properties"]["mode"]["enum"],
                json!(["compact", "delta"])
            );
            assert_eq!(schema["required"], json!(["workspaceId"]));
            let caps = &replies[2]["result"]["structuredContent"]["results"];
            assert_eq!(caps.as_array().unwrap().len(), 1);
            assert_eq!(caps[0]["name"], "workspace_browser.observe");
        }
    }
    // A client may omit the protocol version or probe optional methods.
    #[test]
    fn optional_client_shapes_are_answered() {
        let replies = exchange(&[
            json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}),
            json!({"jsonrpc":"2.0","id":2,"method":"resources/list","params":{}}),
            json!({"jsonrpc":"2.0","id":3,"method":"prompts/list","params":{}}),
            json!({"jsonrpc":"2.0","id":4,"method":"ping"}),
        ]);
        assert_eq!(replies[0]["result"]["protocolVersion"], PROTOCOL_VERSION);
        assert_eq!(
            replies[1]["result"]["resources"].as_array().unwrap().len(),
            0
        );
        assert_eq!(replies[2]["result"]["prompts"].as_array().unwrap().len(), 0);
        assert_eq!(replies[3]["result"], json!({}));
    }

    // Keep existing object, stringified, and absent input semantics.
    #[test]
    fn parsed_object_arguments_are_borrowed_without_new_host_authority() {
        let object = json!({"name":"search_capabilities","query":"Goal Run"});
        let borrowed = object_or_parsed(&object).unwrap();
        assert_eq!(borrowed["query"], "Goal Run");
        assert!(matches!(borrowed, Cow::Borrowed(_)));

        let encoded = json!(r#"{"query":"Goal Run"}"#);
        let decoded = object_or_parsed(&encoded).unwrap();
        assert_eq!(decoded["query"], object["query"]);
        assert!(matches!(decoded, Cow::Owned(_)));

        let absent = Value::Null;
        let empty = object_or_parsed(&absent).unwrap();
        assert!(empty.as_object().is_some_and(|map| map.is_empty()));
        assert!(matches!(empty, Cow::Owned(_)));
        assert!(object_or_parsed(&json!(false)).is_err());
    }

    #[test]
    fn capability_search_preserves_original_discovery_semantics() {
        for query in [
            "",
            "GOAL",
            "goal run",
            "WORKSPACE  browser",
            "Code Mode",
            "no such capability",
            "READ",
            "   ",
        ] {
            // The old per-term lowercase algorithm is the compatibility oracle.
            let lowercase = query.to_lowercase();
            let expected: Vec<_> = CAPABILITIES
                .iter()
                .filter(|(name, description)| {
                    lowercase.split_whitespace().all(|term| {
                        name.contains(term) || description.to_lowercase().contains(term)
                    })
                })
                .map(|(name, _)| *name)
                .collect();
            let object = json!({"name":"search_capabilities",
                "arguments":{"query":query}});
            let as_string = json!({"name":"search_capabilities",
                "arguments":json!({"query":query}).to_string()});
            let result = call(&object).unwrap();
            assert_eq!(result, call(&as_string).unwrap());
            let actual: Vec<_> = result["results"]
                .as_array()
                .unwrap()
                .iter()
                .map(|item| item["name"].as_str().unwrap())
                .collect();
            assert_eq!(actual, expected, "query={query:?}");
        }
    }

    // A client may send a nested object as a JSON string.
    #[test]
    fn a_stringified_object_is_parsed() {
        let input = json!("{\"workspaceId\":\"workspace-01\"}");
        let parsed = object_or_parsed(&input).unwrap();
        assert_eq!(parsed["workspaceId"], "workspace-01");
        assert!(object_or_parsed(&json!("not json")).is_err());
        assert!(object_or_parsed(&json!(5)).is_err());
        assert!(object_or_parsed(&json!([1, 2])).is_err());
    }

    // A stringified capability argument must reach the native host instead of
    // being rejected as malformed input.
    #[test]
    fn a_stringified_capability_argument_reaches_the_host() {
        let replies = exchange(&[
            json!({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{
            "name":"invoke_capability",
            "arguments":{"name":"workspace_browser.location",
                "arguments":"{\"workspaceId\":\"workspace-01\"}"}}}),
        ]);
        let text = replies[0]["result"]["content"][0]["text"]
            .as_str()
            .unwrap_or_default();
        assert_ne!(text, "INVALID_ARGUMENTS");
    }

    // A malformed or unknown request must not end the session.
    #[test]
    fn invalid_requests_do_not_end_the_session() {
        let mut input = Vec::new();
        input.extend_from_slice(b"{not json}\n");
        input.extend_from_slice(
            &serde_json::to_vec(&json!({"jsonrpc":"2.0","id":1,"method":"unknown/method"}))
                .unwrap(),
        );
        input.push(b'\n');
        input.extend_from_slice(
            &serde_json::to_vec(&json!({"jsonrpc":"2.0","id":2,"method":"tools/list"})).unwrap(),
        );
        input.push(b'\n');
        let mut output = Vec::new();
        run_with(&mut input.as_slice(), &mut output).unwrap();
        let replies: Vec<Value> = String::from_utf8(output)
            .unwrap()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect();
        assert_eq!(replies.len(), 3);
        assert_eq!(replies[0]["error"]["code"], -32700);
        assert_eq!(replies[1]["error"]["code"], -32601);
        assert_eq!(replies[2]["result"]["tools"].as_array().unwrap().len(), 4);
    }
    #[test]
    fn helium_status_projection_never_implies_execution_or_binding() {
        for status in ["DISCONNECTED", "PAIRING_OR_CLOSING", "PAIRED_METADATA_ONLY", "COMPANION_NO_RESPONSE"] {
            let result = super::helium_status_projection(Ok(json!({"status":status})));
            assert_eq!(result["source"], "NATIVE_HOST");
            assert_eq!(result["status"], status);
            assert_eq!(result["workspaceBindingAvailable"], false);
            assert_eq!(result["automationEnabled"], false);
        }
        for invalid in [
            Ok(json!({"status":"CONNECTED"})),
            Ok(json!({"status":"PAIRED_METADATA_ONLY","secret":"fixture"})),
            Err("UNAVAILABLE".into()),
        ] {
            let result = super::helium_status_projection(invalid);
            assert_eq!(result["status"], "UNKNOWN");
            assert_eq!(result["source"], "UNAVAILABLE");
            assert_eq!(result["automationEnabled"], false);
        }
    }

    #[test]
    fn desktop_ensure_discovery_and_invalid_args_do_not_start_host() {
        let spec = super::call(&json!({"name":"describe_capability",
            "arguments":{"name":"desktop.ensure"}})).unwrap();
        assert_eq!(spec["inputSchema"]["additionalProperties"], false);
        assert_eq!(spec["effect"], "CONTROL");
        for args in [json!({"path":"fixture"}), json!({"command":"fixture"}),
                     json!({"workspaceId":"workspace-01"}), json!(null), json!([]), json!("null")] {
            assert_eq!(super::call(&json!({"name":"invoke_capability",
                "arguments":{"name":"desktop.ensure","arguments":args}})),
                Err("INVALID_ARGUMENTS".into()));
        }
        let catalog = super::code_mode_native_catalog();
        let item = catalog["capabilities"].as_array().unwrap().iter()
            .find(|item| item["name"] == "desktop.ensure").unwrap();
        assert_eq!(item["invocableFromCode"], false);
        assert_eq!(item["codeModeAlias"], Value::Null);
    }

    #[test]
    fn desktop_ensure_receipt_never_claims_ui_or_browser_readiness() {
        for status in ["DISCONNECTED", "PAIRING_OR_CLOSING", "PAIRED_METADATA_ONLY", "COMPANION_NO_RESPONSE"] {
            let result = super::desktop_ensure_receipt(Ok(json!({"status":status}))).unwrap();
            assert_eq!(result["host"], "RESPONDED");
            assert_eq!(result["uiVisibility"], "NOT_VERIFIED");
            assert_eq!(result["heliumLink"]["status"], status);
            assert_eq!(result["heliumLink"]["automationEnabled"], false);
            assert_eq!(result["heliumLink"]["workspaceBindingAvailable"], false);
        }
        for bad in [json!({"host":"ready"}), json!({"status":"UNKNOWN"}),
                    json!({"status":"DISCONNECTED","extra":true})] {
            assert_eq!(super::desktop_ensure_receipt(Ok(bad)), Err("DESKTOP_HOST_STATUS_INVALID".into()));
        }
        assert_eq!(super::desktop_ensure_receipt(Err("BROWSER_MCP_BUSY".into())),
            Err("BROWSER_MCP_BUSY".into()));
    }

    #[test]
    fn helium_connection_ensure_discovery_and_invalid_args_do_not_start_host() {
        let spec = super::call(&json!({"name":"describe_capability",
            "arguments":{"name":"helium_connection.ensure"}})).unwrap();
        assert_eq!(spec["inputSchema"]["additionalProperties"], false);
        assert_eq!(spec["inputSchema"]["properties"]["workspaceId"]["pattern"], "^workspace-(0[1-9]|10)$");
        for extra in [json!({"code":"fixture"}), json!({"workspaceId":"workspace-00"}),
                      json!({"workspaceId":"workspace-01","approved":true}), json!({"approved":true})] {
            assert_eq!(super::call(&json!({"name":"invoke_capability",
                "arguments":{"name":"helium_connection.ensure","arguments":extra}})),
                Err("INVALID_ARGUMENTS".into()));
        }
    }

    #[test]
    fn code_mode_helium_scope_rejects_mixed_or_foreign_targets() {
        for args in [
            json!({"code":"return 1;","heliumWorkspaceId":"workspace-11"}),
            json!({"code":"return 1;","heliumWorkspaceId":"workspace-01","workspaceId":"workspace-01"}),
            json!({"code":"return 1;","heliumWorkspaceId":"workspace-01","handoffWorkspaceId":"workspace-01"}),
            json!({"code":"return 1;","heliumWorkspaceId":"workspace-01","goalWorkspaceId":"workspace-02"}),
        ] {
            assert_eq!(super::call(&json!({"name":"invoke_capability","arguments":{
                "name":"code_mode.execute","arguments":args}})), Err("INVALID_ARGUMENTS".into()));
        }
    }

    #[test]
    fn retired_native_fixture_is_not_discoverable_or_invocable() {
        assert!(super::search_capabilities("workspace_chat.fixture").is_empty());
        for name in ["workspace_chat.fixture_send", "workspace_chat.fixture_status"] {
            for tool in ["describe_capability", "invoke_capability"] {
                assert_eq!(super::call(&json!({"name":tool,"arguments":{
                    "name":name,"arguments":{"workspaceId":"workspace-01"}}})),
                    Err("UNKNOWN_CAPABILITY".into()));
            }
        }
    }

    #[test]
    fn workspace_open_discovery_matches_metadata_only_arguments() {
        let spec = super::call(&json!({"name":"describe_capability",
            "arguments":{"name":"workspace_browser.open"}})).unwrap();
        assert_eq!(spec["availability"], "HELIUM_METADATA_ONLY");
        assert_eq!(spec["inputSchema"], json!({"type":"object",
            "properties":{"workspaceId":{"type":"string","pattern":"^workspace-(0[1-9]|10)$"}},
            "required":["workspaceId"],"additionalProperties":false}));
        // Legacy address-bearing requests must still fail before host startup.
        for args in [json!({"workspaceId":"workspace-01","address":"https://example.org"}),
                     json!({"workspaceId":"workspace-01","address":"https://chatgpt.com/"})] {
            assert_eq!(super::call(&json!({"name":"invoke_capability","arguments":{
                "name":"workspace_browser.open","arguments":args}})),
                Err("HELIUM_LEGACY_BROWSER_UNAVAILABLE".into()));
        }
        let navigation = super::call(&json!({"name":"describe_capability",
            "arguments":{"name":"workspace_browser.navigate"}})).unwrap();
        assert_eq!(navigation["availability"], "UNAVAILABLE_DURING_MIGRATION");
        assert_eq!(navigation["inputSchema"]["required"], json!(["workspaceId","address"]));
    }

    #[test]
    fn retired_browser_facade_never_dispatches_to_embedded_views() {
        for (name, args) in [
            ("workspace_browser.open", json!({"workspaceId":"workspace-01","address":"https://example.org"})),
            ("workspace_browser.navigate", json!({"workspaceId":"workspace-01","address":"https://example.org"})),
            ("workspace_browser.location", json!({"workspaceId":"workspace-01"})),
            ("workspace_browser.observe", json!({"workspaceId":"workspace-01","mode":"delta"})),
            ("workspace_browser.back", json!({"workspaceId":"workspace-01"})),
            ("workspace_browser.forward", json!({"workspaceId":"workspace-01"})),
            ("workspace_browser.reload", json!({"workspaceId":"workspace-01"})),
            ("code_mode.execute", json!({"workspaceId":"workspace-01","code":"return await tools.workspace.location();"})),
        ] {
            assert_eq!(super::call(&json!({"name":"invoke_capability","arguments":{
                "name":name,"arguments":args}})), Err("HELIUM_LEGACY_BROWSER_UNAVAILABLE".into()));
        }
    }

}
