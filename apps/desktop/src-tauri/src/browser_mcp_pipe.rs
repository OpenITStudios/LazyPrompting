use crate::mcp_workspace_leases::{trusted_client_identity, McpWorkspaceLeases};
use crate::native_ipc_frame::{read_frame_async, write_frame_async};
use crate::native_ipc_pipe::NativePipeListener;
use serde::Deserialize;
use serde_json::{json, Value};
use std::sync::Arc;
use std::{io, path::Path, time::Duration};
use tauri::{Emitter, Manager};
use tokio::io::AsyncReadExt;
use tokio::net::windows::named_pipe::ClientOptions;
use tokio::sync::Semaphore;
use tokio::time::timeout;

const DEADLINE: Duration = Duration::from_secs(5);
// The caller can spend time in an operator dialog or a native worker.
// This bounds acknowledgement waiting without cancelling the host effect.
const EFFECT_REPLY_DEADLINE: Duration = Duration::from_secs(120);

// Only known, read-only requests use the short response deadline.
// An unknown request is conservatively effectful: a lost acknowledgement
// must not be described as proof that no operation occurred.
fn helium_status_request(value: &Value) -> bool {
    value.as_object().is_some_and(|object|
        object.len() == 1 && object.get("heliumStatus").and_then(Value::as_bool) == Some(true))
}

fn native_request_may_have_effect(value: &Value) -> bool {
    if helium_status_request(value) {
        return false;
    }
    if value["hostPing"] == true {
        return false;
    }
    if let Some(action) = value["goalAction"].as_str() {
        return !matches!(action, "status" | "report" | "turn_receipt");
    }
    if let Some(action) = value["codeModeAction"].as_str() {
        return action != "catalog";
    }
    if let Some(action) = value["agentRunAction"].as_str() {
        return action != "status";
    }
    if let Some(action) = value["chatRolloverAction"].as_str() {
        return action != "status";
    }
    // Compact Helium observation now reads an existing owned metadata
    // binding. Unlike the retired one-shot WebView capture, it consumes
    // no grant and performs no browser effect. Only the exact read
    // request qualifies; mixed/unknown shapes remain conservative.
    if value.as_object().is_some_and(|object|
        object.keys().all(|key| matches!(key.as_str(),"action" | "workspaceId" | "mode"))
        && value["action"] == "observe"
        && value["workspaceId"].as_str().is_some_and(crate::workspace_id::is_valid)
        && object.get("mode").is_none_or(|mode| mode.as_str() == Some("compact"))) {
        return false;
    }
    value["action"] != "location"
}

// IOCP may retain a disconnected handle briefly after its Rust owner is dropped.
const PIPE_INSTANCES: usize = 32;
// Leave headroom for a listening instance and bounded liveness requests.
const MAX_ACTIVE_MCP_CALLS: usize = 24;

fn pipe_name() -> io::Result<String> {
    let mut session = 0;
    if unsafe {
        windows_sys::Win32::System::RemoteDesktop::ProcessIdToSessionId(
            std::process::id(),
            &mut session,
        )
    } == 0
    {
        return Err(io::Error::last_os_error());
    }
    Ok(format!(
        r"\\.\pipe\lazyprompting-{:032x}",
        u128::MAX - u128::from(session)
    ))
}

// A goal's client lease binds to its durable request UUID. The native goal
// scope/approval and STOP files remain canonical; the lease grants no work.
fn goal_request_key(action: &str, args: &Value) -> Result<String, &'static str> {
    let id = match action {
        "start" => args["requestId"].as_str(),
        "status" | "report" | "control" | "turn_receipt" => {
            let run_id = args["runId"].as_str().ok_or("INVALID_RUN_ID")?;
            let (id, suffix) = run_id.split_once('.').ok_or("INVALID_RUN_ID")?;
            if suffix.len() != 32 || !suffix.bytes().all(|byte| byte.is_ascii_hexdigit()) {
                return Err("INVALID_RUN_ID");
            }
            Some(id)
        }
        _ => None,
    }
    .ok_or("INVALID_GOAL_ACTION")?;
    if id.len() != 36
        || !id.bytes().enumerate().all(|(i, byte)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit()
            }
        })
    {
        return Err("INVALID_RUN_ID");
    }
    Ok(format!("goal:{id}").to_ascii_lowercase())
}

// A v2 prepared scope is owned by one installed stdio client. The namespace
// is intentionally separate from the v1 goal lease.
fn agent_request_key(action: &str, args: &Value) -> Result<String, &'static str> {
    let id = match action {
        "prepare" => args["requestId"].as_str(),
        "status" | "stop" | "review_execution" => {
            let run_id = args["runId"].as_str().ok_or("INVALID_RUN_ID")?;
            let (id, suffix) = run_id.split_once('.').ok_or("INVALID_RUN_ID")?;
            if suffix.len() != 32 || !suffix.bytes().all(|byte| byte.is_ascii_hexdigit()) {
                return Err("INVALID_RUN_ID");
            }
            Some(id)
        }
        _ => return Err("INVALID_AGENT_V2_ACTION"),
    }
    .ok_or("INVALID_AGENT_V2_SCOPE")?;
    if id.len() != 36
        || !id.bytes().enumerate().all(|(i, byte)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit()
            }
        })
    {
        return Err("INVALID_RUN_ID");
    }
    Ok(format!("agent:{}", id.to_ascii_lowercase()))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BrowserRequest {
    workspace_id: String,
    action: String,
    address: Option<String>,
    mode: Option<String>,
}

// Both the existing direct Helium capability and workspace_browser.open
// use one native owner. No embedded browser fallback or implicit URL.
async fn helium_ensure(app: &tauri::AppHandle, leases: &Arc<McpWorkspaceLeases>,
    caller: crate::mcp_workspace_leases::ClientIdentity, selected: Option<&str>)
    -> Result<Value, String> {
    let host = app.state::<crate::helium_native_message::HeliumLink>();
    let result = if let Some(workspace) = selected {
        match leases.claim_owned(workspace, caller) {
            Ok(lease) => {
                let owner = leases.clone();
                let key = workspace.to_owned();
                let captured = lease.clone();
                host.ensure_workspace(app, workspace, move || owner.require_current(&key, &captured))
                    .await.and_then(|revision| {
                        leases.require_current(workspace, &lease)?;
                        Ok(("BOUND_METADATA_ONLY", Some(revision)))
                    })
            }
            Err(error) => Err(error),
        }
    } else {
        host.ensure(app).map(|status| (status, None))
    };
    let mut response = match result {
        Ok((status, revision)) => json!({"source":"NATIVE_HOST","status":status,
            "localBindingRevision":revision,
            "workspaceBindingAvailable":false,"automationEnabled":false}),
        Err(reason) => json!({"source":"NATIVE_HOST","status":"BLOCKED","reason":reason,
            "localBindingRevision":null,
            "workspaceBindingAvailable":false,"automationEnabled":false}),
    };
    if let Some(workspace) = selected { response["workspaceId"] = json!(workspace); }
    Ok(response)
}

pub(crate) fn start(app: tauri::AppHandle) -> io::Result<()> {
    start_at(app, pipe_name()?)
}

pub(crate) fn start_at(app: tauri::AppHandle, name: String) -> io::Result<()> {
    let executable = dunce::canonicalize(std::env::current_exe()?)?;
    let mut listener = tauri::async_runtime::block_on(async {
        NativePipeListener::bind_with_instances(&name, true, PIPE_INSTANCES)
    })?;
    let permits = Arc::new(Semaphore::new(MAX_ACTIVE_MCP_CALLS));
    let leases = Arc::new(McpWorkspaceLeases::default());
    tauri::async_runtime::spawn(async move {
        loop {
            // Backpressure is shared by every installed MCP facade connected
            // to this desktop host; one slow client must not block the others.
            let permit = match permits.clone().acquire_owned().await {
                Ok(permit) => permit,
                Err(_) => break,
            };
            if listener.server.connect().await.is_err() {
                break;
            }
            // Keep the connected instance occupied until drop. Reusing a disconnected
            // handle races with the next client opening the same instance.
            let next = match NativePipeListener::bind_with_instances(&name, false, PIPE_INSTANCES) {
                Ok(next) => next,
                Err(error) => {
                    eprintln!("Browser MCP pipe could not listen: {error}");
                    break;
                }
            };
            let mut connection = std::mem::replace(&mut listener, next).server;
            let app = app.clone();
            let executable = executable.clone();
            let leases = leases.clone();
            tauri::async_runtime::spawn(async move {
                let _permit = permit;
                // Deadline applies to request framing only. Cancelling the
                // whole handler can detach already-running spawn_blocking work
                // and lose the acknowledgement of a native mutation.
                let _ = async {
                    let value = timeout(DEADLINE, read_frame_async(&mut connection))
                        .await.map_err(|_| "BROWSER_MCP_READ_TIMEOUT")??;
                    // A liveness probe from the facade: answer immediately and keep
                    // the accept loop free.
                    if value["hostPing"].as_bool() == Some(true) {
                        timeout(DEADLINE, write_frame_async(
                            &mut connection, &json!({"result":{"host":"ready"}}),
                        )).await.map_err(|_| "BROWSER_MCP_WRITE_TIMEOUT")??;
                        let _ = timeout(DEADLINE, connection.read_u8()).await;
                        return Ok::<(), &'static str>(());
                    }
                    let client = trusted_client_identity(&connection, &executable);
                    let result = if client.is_none() {
                        Err("BROWSER_MCP_CLIENT_NOT_TRUSTED".to_owned())
                    } else if value.get("fixtureAction").is_some() {
                        Err("HELIUM_LEGACY_FIXTURE_UNAVAILABLE".into())
                    } else if value.get("heliumStatus").is_some() {
                        if !helium_status_request(&value) {
                            Err("INVALID_HELIUM_STATUS_REQUEST".into())
                        } else {
                            app.state::<crate::helium_native_message::HeliumLink>()
                                .status()
                                .map(|status| json!({"status":status}))
                                .map_err(str::to_owned)
                        }
                    } else if value.get("heliumEnsure").is_some() {
                        let valid = value.as_object().is_some_and(|object|
                            object.get("heliumEnsure").and_then(Value::as_bool) == Some(true) &&
                            (object.len() == 1 || (object.len() == 2 &&
                                value["workspaceId"].as_str().is_some_and(crate::workspace_id::is_valid))));
                        if !valid {
                            Err("INVALID_HELIUM_ENSURE_REQUEST".into())
                        } else {
                            helium_ensure(&app, &leases, client.unwrap(), value["workspaceId"].as_str()).await
                        }
                    } else if let Some(action) = value["goalAction"].as_str() {
                        match goal_request_key(action, &value["arguments"]) {
                            Ok(key) => match leases.authorize(&key, client.unwrap(), false) {
                                Ok(()) => crate::goal_runs::request(&app, action, value["arguments"].clone()).await,
                                Err(error) => Err(error.to_owned()),
                            },
                            Err(error) => Err(error.to_owned()),
                        }
                    } else if let Some(action) = value["workspaceGoalAction"].as_str() {
                        // Same trusted client and canonical workspace lease as
                        // all browser operations. Never accept model approval flags.
                        let args=value["arguments"].clone();
                        let allowed=value.as_object().is_some_and(|fields|
                            fields.len()==2 && fields.contains_key("workspaceGoalAction") &&
                            fields.contains_key("arguments"));
                        if !allowed || !matches!(action,"prepare"|"status") {
                            Err("GOAL_NATIVE_REQUEST_INVALID".into())
                        } else {
                            match args["workspaceId"].as_str() {
                                Some(ws) if crate::workspace_id::is_valid(ws) => {
                                    let ws=ws.to_owned();
                                    match leases.claim_owned(&ws,client.unwrap()) {
                                        Ok(lease) => {
                                            let owner=leases.clone();
                                            let key=ws.clone();
                                            let captured=lease.clone();
                                            let result=crate::workspace_goal_native::request(
                                                &app,action,args,
                                                move || owner.require_current(&key,&captured)
                                            ).await;
                                            match leases.require_current(&ws,&lease) {
                                                Ok(())=>result,
                                                // Approval may already have persisted a goal.
                                                // Do not describe a lost lease as a safe retry.
                                                Err(_) if action=="prepare"=>Err("GOAL_COMMIT_RECONCILE_REQUIRED".into()),
                                                Err(error)=>Err(error.into()),
                                            }
                                        },
                                        Err(e) => Err(e.into()),
                                    }
                                },
                                _=>Err("GOAL_NATIVE_WORKSPACE_INVALID".into())
                            }
                        }
                    } else if let Some(action) = value["chatRolloverAction"].as_str() {
                        let args = &value["arguments"];
                        let allowed = value.as_object().is_some_and(|fields|
                            fields.len()==2 && fields.contains_key("chatRolloverAction") &&
                            fields.contains_key("arguments"))
                            && args.as_object().is_some_and(|fields|
                                fields.len()==1 && fields.contains_key("workspaceId"));
                        if !allowed || action!="status" {
                            Err("CHAT_ROLLOVER_NATIVE_REQUEST_INVALID".into())
                        } else {
                            match args["workspaceId"].as_str() {
                                Some(ws) if crate::workspace_id::is_valid(ws) => {
                                    match leases.claim_owned(ws,client.unwrap()) {
                                        Ok(lease) => {
                                            let owner=app.clone();
                                            let id=ws.to_owned();
                                            let observed=tauri::async_runtime::spawn_blocking(move||
                                                crate::chat_bookmarks::rollover_status_for_mcp(&owner,&id)
                                            ).await.map_err(|_|"CHAT_ROLLOVER_STATUS_WORKER_FAILED".to_owned());
                                            // Preserve String errors inside the Result<Value,String>
                                            // route, not the outer pipe-framing error domain.
                                            match observed {
                                                Ok(Ok(report)) => match leases.require_current(ws,&lease) {
                                                    Ok(())=>Ok(report),
                                                    Err(error)=>Err(error.to_owned()),
                                                },
                                                Ok(Err(error))=>Err(error),
                                                Err(error)=>Err(error),
                                            }
                                        },
                                        Err(e) => Err(e.into())
                                    }
                                },
                                _=>Err("CHAT_ROLLOVER_WORKSPACE_INVALID".into())
                            }
                        }
                    } else if let Some(action) = value["codeModeAction"].as_str() {
                        // Native peer identity was verified above. Scope comes only
                        // from already-owned goal/agent/workspace leases, never
                        // an interpreted JS argument or client-supplied grant.
                        let args=value["arguments"].clone();
                        let catalog=&value["nativeCatalog"];
                        let valid=value.as_object().is_some_and(|o|
                            o.len()==3 && o.contains_key("nativeCatalog")) &&
                            catalog == &crate::mcp_capabilities::code_mode_native_catalog() &&
                            args.as_object().is_some_and(|o|{
                                if action=="catalog"{return o.is_empty()}
                                action=="execute" && o.len()>=1 && o.len()<=9 &&
                                o.keys().all(|key|matches!(key.as_str(),
                                    "code"|"runId"|"workspaceId"|"agentRunId"|"receipt"|
                                    "repositoryStatus"|"handoffWorkspaceId"|"goalWorkspaceId"|"effectPolicy"|"heliumWorkspaceId")) &&
                                args["code"].as_str().is_some_and(|code|
                                    !code.trim().is_empty() && code.len()<=4096) &&
                                (!o.contains_key("repositoryStatus") ||
                                    (o.contains_key("agentRunId") && args["repositoryStatus"]==true)) &&
                                (!o.contains_key("effectPolicy") ||
                                    (o.contains_key("agentRunId") && args["effectPolicy"]==true)) &&
                                ["runId","agentRunId"].iter().all(|key|
                                    !o.contains_key(*key) ||
                                    args[*key].as_str().is_some_and(|id|id.len()==69)) &&
                                (!o.contains_key("workspaceId") ||
                                    args["workspaceId"].as_str().is_some_and(|id|
                                        crate::workspace_id::is_valid(id))) &&
                                (!o.contains_key("handoffWorkspaceId") ||
                                    args["handoffWorkspaceId"].as_str().is_some_and(|id|
                                        crate::workspace_id::is_valid(id))) &&
                                (!o.contains_key("goalWorkspaceId") ||
                                    (args["goalWorkspaceId"].as_str().is_some_and(|id|
                                        crate::workspace_id::is_valid(id)) &&
                                     ["runId","agentRunId","workspaceId"].iter()
                                        .all(|key|!o.contains_key(*key)) &&
                                     (!o.contains_key("handoffWorkspaceId") ||
                                        args["handoffWorkspaceId"]==args["goalWorkspaceId"]))) &&
                                (!o.contains_key("heliumWorkspaceId") ||
                                    (args["heliumWorkspaceId"].as_str().is_some_and(crate::workspace_id::is_valid) &&
                                     o.keys().all(|key| matches!(key.as_str(),
                                        "code" | "heliumWorkspaceId" | "goalWorkspaceId")) &&
                                     (!o.contains_key("goalWorkspaceId") ||
                                        args["goalWorkspaceId"] == args["heliumWorkspaceId"]))) &&
                                (!o.contains_key("receipt") || (
                                    o.contains_key("runId") &&
                                    args["receipt"].as_object().is_some_and(|fields|
                                        fields.len()==2 &&
                                        fields.contains_key("taskId") &&
                                        fields.contains_key("turnId") &&
                                        fields["taskId"].as_str().is_some_and(|id|
                                            matches!(id,"task-1"|"task-2"|"task-3"|
                                                "task-4"|"task-5"|"task-6"|
                                                "task-7"|"task-8")) &&
                                        fields["turnId"].as_str().is_some_and(|id|
                                            !id.is_empty() && id.len()<=128 &&
                                            id.bytes().all(|c|c.is_ascii_alphanumeric()||
                                                b"_:-".contains(&c))))))
                            });
                        if !valid {Err("CODE_MODE_INVALID_ARGUMENTS".into())}
                        else if args.get("workspaceId").is_some() {
                            Err("HELIUM_LEGACY_BROWSER_UNAVAILABLE".into())
                        } else {
                            async {
                                let (goal,goal_key)=if let Some(id)=args["runId"].as_str(){
                                    let key=goal_request_key("status",&json!({"runId":id}))
                                        .map_err(str::to_owned)?;
                                    leases.require_owned(&key,client.unwrap())
                                        .map_err(str::to_owned)?;
                                    let snapshot=crate::goal_runs::code_mode_status(&app,id).await?;
                                    leases.require_owned(&key,client.unwrap())
                                        .map_err(str::to_owned)?;
                                    (Some(snapshot),Some(key))
                                }else{(None,None)};
                                let receipt=if args["receipt"].is_object(){
                                    let id=args["runId"].as_str().ok_or(
                                        "CODE_MODE_GOAL_REQUIRED".to_owned())?;
                                    let key=goal_key.as_deref().ok_or(
                                        "CODE_MODE_GOAL_REQUIRED".to_owned())?;
                                    leases.require_owned(key,client.unwrap())
                                        .map_err(str::to_owned)?;
                                    let selected=crate::goal_runs::code_mode_receipt(
                                        &app,id,args["receipt"]["taskId"].as_str()
                                            .ok_or("CODE_MODE_RECEIPT_INVALID".to_owned())?,
                                        args["receipt"]["turnId"].as_str()
                                            .ok_or("CODE_MODE_RECEIPT_INVALID".to_owned())?
                                    ).await?;
                                    leases.require_owned(key,client.unwrap())
                                        .map_err(str::to_owned)?;
                                    Some(selected)
                                }else{None};
                                let (agent,agent_key)=if let Some(id)=args["agentRunId"].as_str(){
                                    let key=agent_request_key("status",&json!({"runId":id}))
                                        .map_err(str::to_owned)?;
                                    leases.require_owned(&key,client.unwrap())
                                        .map_err(str::to_owned)?;
                                    let app_copy=app.clone();
                                    let id_owned=id.to_owned();
                                    let status=tauri::async_runtime::spawn_blocking(move||{
                                        crate::agent_goal_authority::code_mode_status(
                                            &app_copy,&id_owned)
                                    }).await.map_err(|_|"CODE_MODE_AGENT_STATUS_UNAVAILABLE".to_owned())??;
                                    leases.require_owned(&key,client.unwrap())
                                        .map_err(str::to_owned)?;
                                    (Some(status),Some(key))
                                }else{(None,None)};
                                let effect_policy=if args["effectPolicy"]==true{
                                    let id=args["agentRunId"].as_str()
                                        .ok_or("CODE_MODE_AGENT_SCOPE_REQUIRED".to_owned())?;
                                    let key=agent_key.as_deref()
                                        .ok_or("CODE_MODE_AGENT_SCOPE_REQUIRED".to_owned())?;
                                    leases.require_owned(key,client.unwrap())
                                        .map_err(str::to_owned)?;
                                    let host=app.clone();
                                    let target=id.to_owned();
                                    let result=tauri::async_runtime::spawn_blocking(move||{
                                        crate::agent_goal_authority::code_mode_effect_policy(
                                            &host,&target)
                                    }).await.map_err(|_|"CODE_MODE_EFFECT_POLICY_UNAVAILABLE".to_owned())??;
                                    leases.require_owned(key,client.unwrap())
                                        .map_err(str::to_owned)?;
                                    if agent.as_ref().is_none_or(|status|
                                        status["runId"]!=result["runId"] ||
                                        status["state"]!=result["state"] ||
                                        status["executionReview"]!=result["executionReview"] ||
                                        status["scopeAndBinaryCurrent"]!=
                                            result["scopeAndBinaryCurrent"]){
                                        return Err("CODE_MODE_EFFECT_POLICY_CHANGED".into());
                                    }
                                    Some(result)
                                }else{None};
                                let repository=if args["repositoryStatus"]==true{
                                    let id=args["agentRunId"].as_str().ok_or(
                                        "CODE_MODE_AGENT_SCOPE_REQUIRED".to_owned())?;
                                    let key=agent_key.as_deref().ok_or(
                                        "CODE_MODE_AGENT_SCOPE_REQUIRED".to_owned())?;
                                    leases.require_owned(key,client.unwrap())
                                        .map_err(str::to_owned)?;
                                    let host=app.clone();
                                    let target=id.to_owned();
                                    let status=tauri::async_runtime::spawn_blocking(move||{
                                        crate::agent_goal_authority::code_mode_repository(
                                            &host,&target)
                                    }).await.map_err(|_|"CODE_MODE_REPOSITORY_UNAVAILABLE".to_owned())??;
                                    leases.require_owned(key,client.unwrap())
                                        .map_err(str::to_owned)?;
                                    Some(status)
                                }else{None};
                                let (handoff_workspace,handoff_status,handoff_lease)=
                                    if let Some(ws)=args["handoffWorkspaceId"].as_str(){
                                        let lease=leases.capture_owned(ws,client.unwrap()).map_err(str::to_owned)?;
                                        let status=app.state::<
                                            crate::chat_manual_handoff::PendingManualHandoffs>()
                                            .code_mode_status(ws)?;
                                        leases.require_current(ws,&lease).map_err(str::to_owned)?;
                                        (Some(ws.to_owned()),Some(status),Some((ws.to_owned(),lease)))
                                    }else{(None,None,None)};
                                // An explicit outer native request, not a JS callback:
                                // recovery reads use this same gateway, so complete
                                // binding before request_code_mode holds its lock.
                                let (helium_binding,helium_key)=
                                    if let Some(ws)=args["heliumWorkspaceId"].as_str(){
                                        let caller=client.unwrap();
                                        let lease=leases.capture_owned(ws,caller).map_err(str::to_owned)?;
                                        let owner=leases.clone();
                                        let key=ws.to_owned();
                                        let captured=lease.clone();
                                        let revision=app.state::<crate::helium_native_message::HeliumLink>()
                                            .ensure_workspace(&app,ws,move||owner.require_current(&key,&captured))
                                            .await.map_err(str::to_owned)?;
                                        leases.require_current(ws,&lease).map_err(str::to_owned)?;
                                        (Some(json!({"source":"NATIVE_HELIUM_BINDING_RECEIPT",
                                            "workspaceId":ws,"status":"BOUND_METADATA_ONLY",
                                            "localBindingRevision":revision,
                                            "snapshotOnly":true,"automationEnabled":false,
                                            "nextPromptAllowed":false})),Some((ws.to_owned(),lease)))
                                    }else{(None,None)};
                                let (workspace_goal_status,workspace_goal_key)=
                                    if let Some(ws)=args["goalWorkspaceId"].as_str(){
                                        // Reuse the exact Helium or handoff lease for composed reads.
                                        // Otherwise capture the current goal-workspace lifetime once.
                                        let lease=match helium_key.as_ref().or(handoff_lease.as_ref()){
                                            Some((key,lease)) if key==ws=>lease.clone(),
                                            Some(_)=>return Err("CODE_MODE_WORKSPACE_GOAL_SCOPE_MISMATCH".into()),
                                            None=>leases.capture_owned(ws,client.unwrap()).map_err(str::to_owned)?,
                                        };
                                        leases.require_current(ws,&lease).map_err(str::to_owned)?;
                                        let host=app.clone();
                                        let id=ws.to_owned();
                                        let status=tauri::async_runtime::spawn_blocking(move||{
                                            let root=host.path().resource_dir()
                                                .map_err(|_|"GOAL_GATEWAY_RESOURCE_UNAVAILABLE")?
                                                .join("gateway");
                                            let gateway=host.state::<
                                                crate::gateway_session::GatewaySession>();
                                            gateway.probe_packaged(&root).map_err(str::to_owned)?;
                                            gateway.workspace_goal(&host,"status",
                                                json!({"workspaceId":id}))
                                        }).await.map_err(|_|"GOAL_STATUS_TASK_FAILED".to_owned())??;
                                        leases.require_current(ws,&lease).map_err(str::to_owned)?;
                                        (Some(status),Some((ws.to_owned(),lease)))
                                    }else{(None,None)};
                                let agent_before=agent.clone();
                                let effect_policy_before=effect_policy.clone();
                                let repository_before=repository.clone();
                                let workspace_goal_before=workspace_goal_status.clone();
                                let native_catalog=value["nativeCatalog"].clone();
                                let host=app.clone();
                                let effect_leases=leases.clone();
                                let workspace_for_host=handoff_workspace.clone();
                                let handoff_before=handoff_status.clone();
                                let workspace_for_callback=handoff_workspace.clone();
                                let composition_lease=workspace_goal_key.clone().or_else(||handoff_lease.clone());
                                let handoff_lease_for_callback=handoff_lease.clone();
                                let action=action.to_owned();
                                let effect_possible=handoff_workspace.is_some();
                                let output=tauri::async_runtime::spawn_blocking(move||{
                                    let root=host.path().resource_dir()
                                        .map_err(|_|"GATEWAY_RESOURCE_DIR_UNAVAILABLE")?
                                        .join("gateway");
                                    let gateway=host.state::<crate::gateway_session::GatewaySession>();
                                    // A goalWorkspaceId read above already started and
                                    // authenticated this same gateway. Re-probing here could
                                    // restart a lost child between status read and Code Mode.
                                    // Without that scoped read, keep ordinary cold admission.
                                    if workspace_goal_status.is_none() {
                                        gateway.probe_packaged(&root).map_err(str::to_owned)?;
                                    }
                                    if let Some((ws,lease))=composition_lease.as_ref(){
                                        effect_leases.require_current(ws,lease).map_err(str::to_owned)?;
                                    }
                                    let app_for_effect=host.clone();
                                    gateway.request_code_mode(&action,args["code"].as_str(),
                                        goal,agent,receipt,repository,
                                        effect_policy,native_catalog,handoff_status,
                                        workspace_goal_status,helium_binding,workspace_for_host.as_deref(),
                                        move |capability,effect_args|{
                                            if !matches!(capability,
                                                "workspace_chat.prepare_handoff" |
                                                "workspace_chat.continue_handoff"){
                                                return Err("CODE_EFFECT_CAPABILITY_DENIED".into());
                                            }
                                            let ws=workspace_for_callback.as_deref()
                                                .ok_or("CODE_EFFECT_WORKSPACE_REQUIRED")?;
                                            if effect_args["workspaceId"]!=ws {
                                                return Err("CODE_EFFECT_SCOPE_MISMATCH".into());
                                            }
                                            // Standalone and composed draft callbacks share
                                            // the lifetime captured before reading the inbox.
                                            let (key,lease)=handoff_lease_for_callback.as_ref()
                                                .ok_or("CODE_EFFECT_WORKSPACE_REQUIRED")?;
                                            if key!=ws{return Err("CODE_EFFECT_SCOPE_MISMATCH".into());}
                                            let require_handoff_lease=||
                                                effect_leases.require_current(ws,lease).map_err(str::to_owned);
                                            require_handoff_lease()?;
                                            let inbox=app_for_effect.state::<
                                                crate::chat_manual_handoff::PendingManualHandoffs>();
                                            let pending=if capability=="workspace_chat.prepare_handoff" {
                                                let draft=crate::chat_manual_handoff::prepare(
                                                    effect_args.clone())?;
                                                require_handoff_lease()?;
                                                inbox.retain(draft)?
                                            }else{
                                                // No model-selected workspace or arbitrary callback
                                                // arguments: this is one exact native inbox CAS.
                                                let fields=effect_args.as_object()
                                                    .ok_or("CODE_EFFECT_ARGUMENTS_INVALID")?;
                                                if fields.len()<3||fields.len()>4||
                                                   fields.keys().any(|key|!matches!(key.as_str(),
                                                       "workspaceId"|"previousFingerprint"|
                                                       "reply"|"nextStep")) {
                                                    return Err("CODE_EFFECT_ARGUMENTS_INVALID".into());
                                                }
                                                let previous=effect_args["previousFingerprint"].as_str()
                                                    .ok_or("CODE_EFFECT_ARGUMENTS_INVALID")?;
                                                let reply=effect_args["reply"].as_str()
                                                    .ok_or("CODE_EFFECT_ARGUMENTS_INVALID")?;
                                                let next=if fields.contains_key("nextStep"){
                                                    Some(effect_args["nextStep"].as_str()
                                                        .ok_or("CODE_EFFECT_ARGUMENTS_INVALID")?)
                                                }else{None};
                                                require_handoff_lease()?;
                                                inbox.advance(ws,previous,reply,next)?
                                            };
                                            let _=app_for_effect.emit_to(
                                                tauri::EventTarget::webview("main"),
                                                "workspace-chat-draft",&pending);
                                            Ok(pending)
                                        })
                                }).await.map_err(|_|"CODE_MODE_TASK_FAILED".to_owned())?;
                                let output=match output {
                                    Ok(output)=>output,
                                    Err(error) if effect_possible=>
                                        return Err("CODE_MODE_EFFECT_RECONCILE_REQUIRED".into()),
                                    Err(error)=>return Err(error),
                                };
                                let post_effect=output["mode"]=="HOST_MANUAL_DRAFT";
                                let verified:Result<Value,String>=async {
                                if let Some(key)=goal_key {
                                    leases.require_owned(&key,client.unwrap())
                                        .map_err(str::to_owned)?;
                                }
                                if let (Some(id),Some(before))=(
                                    value["arguments"]["agentRunId"].as_str(),repository_before){
                                    let host=app.clone();
                                    let target=id.to_owned();
                                    let current=tauri::async_runtime::spawn_blocking(move||{
                                        crate::agent_goal_authority::code_mode_repository(
                                            &host,&target)
                                    }).await.map_err(|_|"CODE_MODE_REPOSITORY_UNAVAILABLE".to_owned())??;
                                    if current!=before {
                                        return Err("CODE_MODE_REPOSITORY_CHANGED".into());
                                    }
                                }
                                if let Some(key)=agent_key {
                                    leases.require_owned(&key,client.unwrap())
                                        .map_err(str::to_owned)?;
                                }
                                if let Some((ws,lease))=workspace_goal_key.as_ref() {
                                    leases.require_current(ws,lease).map_err(str::to_owned)?;
                                    let host=app.clone();
                                    let id=ws.to_owned();
                                    let current=tauri::async_runtime::spawn_blocking(move||{
                                        // Only read on the authenticated gateway from the
                                        // preflight. If that child was lost, fail closed:
                                        // never auto-start another session for this recheck.
                                        let gateway=host.state::<
                                            crate::gateway_session::GatewaySession>();
                                        gateway.workspace_goal(&host,"status",
                                            json!({"workspaceId":id}))
                                    }).await.map_err(|_|"GOAL_STATUS_TASK_FAILED".to_owned())??;
                                    leases.require_current(ws,lease).map_err(str::to_owned)?;
                                    if Some(current)!=workspace_goal_before {
                                        return Err("CODE_MODE_WORKSPACE_GOAL_CHANGED".into());
                                    }
                                }
                                if let Some(ws)=handoff_workspace {
                                    let (key,lease)=handoff_lease.as_ref()
                                        .ok_or("CODE_MODE_HANDOFF_BINDING_INVALID")?;
                                    if key!=&ws || leases.require_current(&ws,lease).is_err() {
                                        // The inbox may already contain a draft; never
                                        // allow an unacknowledged retry.
                                        return Err("CODE_MODE_EFFECT_RECONCILE_REQUIRED".into());
                                    }
                                    let latest=app.state::<
                                        crate::chat_manual_handoff::PendingManualHandoffs>()
                                        .code_mode_status(&ws)?;
                                    let before=handoff_before.as_ref()
                                        .ok_or("CODE_MODE_HANDOFF_BINDING_INVALID")?;
                                    crate::chat_manual_handoff::code_mode_confirm_result(
                                        before,&latest,&output).map_err(str::to_owned)?;
                                    if leases.require_current(&ws,lease).is_err() {
                                        return Err("CODE_MODE_EFFECT_RECONCILE_REQUIRED".into());
                                    }
                                }
                                if let (Some(id),Some(before))=(
                                    value["arguments"]["agentRunId"].as_str(),
                                    effect_policy_before){
                                    let host=app.clone();
                                    let target=id.to_owned();
                                    let current=tauri::async_runtime::spawn_blocking(move||{
                                        crate::agent_goal_authority::code_mode_effect_policy(
                                            &host,&target)
                                    }).await.map_err(|_|"CODE_MODE_EFFECT_POLICY_UNAVAILABLE".to_owned())??;
                                    if current!=before {
                                        return Err("CODE_MODE_EFFECT_POLICY_CHANGED".into());
                                    }
                                }
                                if let (Some(id),Some(before))=(
                                    value["arguments"]["agentRunId"].as_str(),agent_before){
                                    let host=app.clone();
                                    let id=id.to_owned();
                                    let latest=tauri::async_runtime::spawn_blocking(move||{
                                        crate::agent_goal_authority::code_mode_status(&host,&id)
                                    }).await.map_err(|_|"CODE_MODE_AGENT_STATUS_UNAVAILABLE".to_owned())??;
                                    if latest!=before {
                                        return Err("CODE_MODE_AGENT_CHANGED".into());
                                    }
                                }
                                    if let Some((ws,lease))=workspace_goal_key.as_ref() {
                                        leases.require_current(ws,lease).map_err(str::to_owned)?;
                                    }
                                    if let Some((ws,lease))=handoff_lease.as_ref() {
                                        if leases.require_current(ws,lease).is_err() {
                                            return Err("CODE_MODE_EFFECT_RECONCILE_REQUIRED".into());
                                        }
                                    }
                                    if let Some((ws,lease))=helium_key {
                                        leases.require_current(&ws,&lease).map_err(str::to_owned)?;
                                    }
                                    Ok(output)
                                }.await;
                                match verified {
                                    Err(_) if post_effect=>
                                        Err("CODE_MODE_EFFECT_RECONCILE_REQUIRED".into()),
                                    other=>other,
                                }
                            }.await
                        }
                    } else if let Some(action) = value["agentRunAction"].as_str() {
                        // A prepared agent goal cannot claim a workspace that
                        // another live client currently owns for browser control.
                        let workspace_admitted = if action == "prepare" {
                            value["arguments"]["workspaceId"].as_str()
                                .ok_or("INVALID_WORKSPACE".to_owned())
                                .and_then(|workspace| {
                                    crate::workspace_id::validate(workspace)?;
                                    leases.authorize(workspace, client.unwrap(), false)
                                        .map_err(|error| error.to_owned())
                                })
                        } else {
                            Ok(())
                        };
                        match workspace_admitted {
                            Ok(()) => match agent_request_key(action, &value["arguments"]) {
                                Ok(key) => match leases.authorize(&key, client.unwrap(), false) {
                                    Ok(()) => crate::agent_goal_authority::request(
                                        &app, action, value["arguments"].clone()
                                    ).await,
                                    Err(error) => Err(error.to_owned()),
                                },
                                Err(error) => Err(error.to_owned()),
                            },
                            Err(error) => Err(error),
                        }
                    } else if let Some(action) = value["manualChatAction"].as_str() {
                        if action != "prepare_handoff" {
                            Err("INVALID_MANUAL_CHAT_ACTION".to_owned())
                        } else {
                            value["arguments"]["workspaceId"]
                                .as_str()
                                .ok_or("INVALID_WORKSPACE".to_owned())
                                .and_then(|workspace| {
                                    crate::workspace_id::validate(workspace)?;
                                    // Validate all caller data before reserving
                                    // a workspace lease. Invalid requests must
                                    // have no lease side effect.
                                    let draft = crate::chat_manual_handoff::prepare(
                                        value["arguments"].clone(),
                                    )?;
                                    let lease=leases.claim_owned(workspace, client.unwrap())
                                        .map_err(str::to_owned)?;
                                    leases.require_current(workspace,&lease).map_err(str::to_owned)?;
                                    // The bounded native inbox is authoritative until
                                    // operator dismissal; frontend events are hints only.
                                    // Client content remains unverified and is not a goal.
                                    let pending = app.state::<crate::chat_manual_handoff::PendingManualHandoffs>()
                                        .retain(draft)?;
                                    let _ = app.emit_to(
                                        tauri::EventTarget::webview("main"),
                                        "workspace-chat-draft",
                                        &pending,
                                    );
                                    if leases.require_current(workspace,&lease).is_err() {
                                        return Err("BROWSER_MCP_EFFECT_RECONCILE_REQUIRED".into());
                                    }
                                    Ok(pending)
                                })
                        }
                    } else {
                        async {
                            let request=serde_json::from_value::<BrowserRequest>(value)
                                .map_err(|_|"INVALID_BROWSER_REQUEST".to_owned())?;
                            crate::workspace_id::validate(&request.workspace_id)?;
                            if !matches!(request.action.as_str(),
                                "open"|"navigate"|"location"|"back"|"forward"|"reload"|"release"|"observe")
                            {return Err("INVALID_BROWSER_ACTION".into())}
                            if request.action=="observe" {
                                if request.address.is_some() ||
                                   !matches!(request.mode.as_deref().unwrap_or("compact"),"compact"|"delta"){
                                    return Err("OBSERVATION_INVALID_ARGUMENTS".into())
                                }
                            } else if request.mode.is_some() ||
                               (request.action=="release"&&request.address.is_some()){
                                return Err("INVALID_BROWSER_REQUEST".into())
                            }
                            match (request.action.as_str(), request.address.as_deref()) {
                                ("release", None) => {
                                    leases.authorize(&request.workspace_id, client.unwrap(), true)
                                        .map_err(str::to_owned)?;
                                    Ok(json!({"workspaceId":request.workspace_id,"released":true}))
                                }
                                ("open", None) => helium_ensure(&app, &leases, client.unwrap(),
                                    Some(&request.workspace_id)).await,
                                ("observe", None) if request.mode.as_deref() != Some("delta") => {
                                    let lease = leases.capture_owned(&request.workspace_id, client.unwrap())
                                        .map_err(str::to_owned)?;
                                    let observation = app.state::<crate::helium_native_message::HeliumLink>()
                                        .observe_workspace(&request.workspace_id)
                                        .map_err(str::to_owned)?;
                                    leases.require_current(&request.workspace_id, &lease)
                                        .map_err(str::to_owned)?;
                                    Ok(observation)
                                }
                                _ => Err("HELIUM_LEGACY_BROWSER_UNAVAILABLE".into()),
                            }
                        }.await
                    };
                    let reply = match result {
                        Ok(result) => json!({"result":result}),
                        Err(error) => json!({"error":error}),
                    };
                    timeout(DEADLINE, write_frame_async(&mut connection, &reply))
                        .await.map_err(|_| "BROWSER_MCP_WRITE_TIMEOUT")??;
                    // Bound only acknowledgement I/O; the host effect above
                    // is not dropped by this timer even if the client departed.
                    let _ = timeout(DEADLINE, connection.read_u8()).await;
                    Ok::<(), &'static str>(())
                }.await;
            });
        }
    });
    Ok(())
}

pub(crate) fn request(value: Value) -> Result<Value, String> {
    let name = pipe_name().map_err(|_| "WINDOWS_SESSION_UNAVAILABLE")?;
    // Handshake and tool discovery must not wait for the desktop to start.
    // Only an actual privileged tool invocation triggers host startup.
    if !ensure_host_running() {
        return Err("LAZYPROMPTING_APP_NOT_OPEN".into());
    }
    tauri::async_runtime::block_on(request_at(&name, value))
}

// A named Windows mutex coordinates startup across *different* MCP client
// processes. A process-local mutex would not prevent duplicate desktop hosts.
#[cfg(windows)]
struct HostStartGuard {
    handle: windows_sys::Win32::Foundation::HANDLE,
}

#[cfg(windows)]
impl Drop for HostStartGuard {
    fn drop(&mut self) {
        use windows_sys::Win32::Foundation::CloseHandle;
        use windows_sys::Win32::System::Threading::ReleaseMutex;
        unsafe {
            ReleaseMutex(self.handle);
            CloseHandle(self.handle);
        }
    }
}

#[cfg(windows)]
fn host_start_lock(name: &str) -> Option<HostStartGuard> {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{CreateMutexW, WaitForSingleObject};
    let pipe_suffix = name.rsplit('\\').next()?;
    let mutex_name = format!(r"Local\LazyPrompting-McpStart-{pipe_suffix}");
    let wide: Vec<u16> = mutex_name
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    let handle = unsafe { CreateMutexW(std::ptr::null(), 0, wide.as_ptr()) };
    if handle.is_null() {
        return None;
    }
    let wait = unsafe { WaitForSingleObject(handle, 40_000) };
    // WAIT_OBJECT_0 or WAIT_ABANDONED: both confer mutex ownership.
    if matches!(wait, 0 | 0x80) {
        Some(HostStartGuard { handle })
    } else {
        unsafe {
            CloseHandle(handle);
        }
        None
    }
}

// An MCP client starts this facade on demand, exactly like any other stdio
// server. If the desktop window is not running, start it detached so the
// client does not need a manual first step. The host still owns consent;
// starting it grants nothing.
pub(crate) fn ensure_host_running() -> bool {
    let Ok(name) = pipe_name() else {
        return false;
    };
    if host_present(&name) {
        return true;
    }
    #[cfg(windows)]
    {
        let Some(_start_guard) = host_start_lock(&name) else {
            return false;
        };
        // Another client may have launched the host while we awaited the lock.
        if host_present(&name) {
            return true;
        }
        let Ok(executable) = std::env::current_exe() else {
            return false;
        };
        // Never auto-spawn a Rust test binary, a wrapper or an unpackaged copy.
        if !executable
            .file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.eq_ignore_ascii_case("lazyprompting-desktop.exe"))
        {
            return false;
        }
        if !spawn_detached(&executable) {
            return false;
        }
        // Poll for the pipe to appear. The check never connects, so it cannot
        // occupy the host's accept loop.
        for _ in 0..120 {
            std::thread::sleep(std::time::Duration::from_millis(250));
            if host_present(&name) {
                return true;
            }
        }
    }
    false
}

// Start the desktop window without inheriting any handle of this facade. A
// client waits for the server's stdout to close; an inherited handle would
// keep that pipe open for the whole life of the window.
#[cfg(windows)]
fn spawn_detached(executable: &Path) -> bool {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{
        CreateProcessW, CREATE_NEW_PROCESS_GROUP, CREATE_NO_WINDOW, DETACHED_PROCESS,
        PROCESS_INFORMATION, STARTUPINFOW,
    };

    let path = executable
        .as_os_str()
        .encode_wide()
        .chain(Some(0))
        .collect::<Vec<_>>();
    let mut command_line: Vec<u16> = format!("\"{}\"", executable.display())
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let mut startup: STARTUPINFOW = unsafe { std::mem::zeroed() };
    startup.cb = std::mem::size_of::<STARTUPINFOW>() as u32;
    let mut process: PROCESS_INFORMATION = unsafe { std::mem::zeroed() };
    // bInheritHandles = FALSE keeps the client's stdio pipe out of the child.
    let created = unsafe {
        CreateProcessW(
            path.as_ptr(),
            command_line.as_mut_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            0,
            DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW,
            std::ptr::null(),
            std::ptr::null(),
            &mut startup,
            &mut process,
        )
    };
    if created == 0 {
        return false;
    }
    unsafe {
        CloseHandle(process.hThread);
        CloseHandle(process.hProcess);
    }
    true
}

// Presence check without opening a connection: a busy pipe still means the
// host is running.
fn host_present(name: &str) -> bool {
    use windows_sys::Win32::System::Pipes::WaitNamedPipeW;
    let wide: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    let result = unsafe { WaitNamedPipeW(wide.as_ptr(), 0) };
    if result != 0 {
        return true;
    }
    // ERROR_FILE_NOT_FOUND means no host; anything else means the host exists.
    std::io::Error::last_os_error().raw_os_error() != Some(2)
}

// Read-only status never launches the desktop or retries an unavailable pipe.
pub(crate) fn read_helium_status() -> Result<Value, String> {
    let name = pipe_name().map_err(|_| "WINDOWS_SESSION_UNAVAILABLE")?;
    tauri::async_runtime::block_on(async {
        timeout(Duration::from_secs(1), async {
            let pipe = ClientOptions::new()
                .security_qos_flags(windows_sys::Win32::Storage::FileSystem::SECURITY_ANONYMOUS)
                .open(name)
                .map_err(|_| "HELIUM_HOST_UNAVAILABLE".to_owned())?;
            exchange_request(pipe, json!({"heliumStatus":true})).await
        }).await.map_err(|_| "HELIUM_STATUS_TIMEOUT".to_owned())?
    })
}

pub(crate) async fn request_at(name: &str, value: Value) -> Result<Value, String> {
    let pipe = connect_with_wait(name).await?;
    exchange_request(pipe, value).await
}

async fn exchange_request(
    mut pipe: tokio::net::windows::named_pipe::NamedPipeClient,
    value: Value,
) -> Result<Value, String> {
    let effectful = native_request_may_have_effect(&value);
    // Once a request is handed to the pipe, a lost reply is NOT evidence
    // that a native effect was cancelled. Never authorize a blind retry.
    let uncertain = "BROWSER_MCP_EFFECT_RECONCILE_REQUIRED";
    match timeout(DEADLINE, write_frame_async(&mut pipe, &value)).await {
        Ok(Ok(())) => {}
        Ok(Err(error)) => return Err(if effectful { uncertain } else { error }.into()),
        Err(_) => {
            return Err(if effectful {
                uncertain
            } else {
                "BROWSER_MCP_TIMEOUT"
            }
            .into())
        }
    }
    let wait = if effectful {
        EFFECT_REPLY_DEADLINE
    } else {
        DEADLINE
    };
    let reply = match timeout(wait, read_frame_async(&mut pipe)).await {
        Ok(Ok(reply)) => reply,
        Ok(Err(error)) => return Err(if effectful { uncertain } else { error }.into()),
        Err(_) => {
            return Err(if effectful {
                uncertain
            } else {
                "BROWSER_MCP_TIMEOUT"
            }
            .into())
        }
    };
    if let Some(error) = reply["error"].as_str() {
        return Err(error.to_owned());
    }
    reply.get("result").cloned().ok_or_else(|| {
        if effectful {
            uncertain.into()
        } else {
            "INVALID_BROWSER_REPLY".into()
        }
    })
}

// The host may still be starting when the first request arrives. Wait a
// bounded time for the pipe instead of failing the call immediately.
async fn connect_with_wait(
    name: &str,
) -> Result<tokio::net::windows::named_pipe::NamedPipeClient, String> {
    let deadline = std::time::Instant::now() + Duration::from_secs(15);
    loop {
        let attempt = ClientOptions::new()
            .security_qos_flags(windows_sys::Win32::Storage::FileSystem::SECURITY_ANONYMOUS)
            .open(name.to_owned());
        match attempt {
            Ok(pipe) => return Ok(pipe),
            Err(error) => {
                // The server may be handing the previous client to a worker.
                // Wait for a free instance before writing any request bytes.
                if std::time::Instant::now() >= deadline {
                    return Err(match error.raw_os_error() {
                        Some(231) => "BROWSER_MCP_BUSY".into(),
                        _ => "LAZYPROMPTING_APP_NOT_OPEN".into(),
                    });
                }
                tokio::time::sleep(Duration::from_millis(250)).await;
            }
        }
    }
}

#[cfg(test)]
mod multi_client_tests {
    use super::*;
    #[test]
    fn effectful_native_calls_do_not_use_read_only_reply_timeouts() {
        for request in [
            json!({"heliumEnsure":true}),
            json!({"goalAction":"start"}),
            json!({"goalAction":"control"}),
            json!({"agentRunAction":"prepare"}),
            json!({"agentRunAction":"stop"}),
            json!({"agentRunAction":"review_execution"}),
            json!({"codeModeAction":"execute"}),
            json!({"fixtureAction":"send"}),
            json!({"fixtureAction":"status"}),
            json!({"manualChatAction":"prepare_handoff"}),
            json!({"action":"open","workspaceId":"workspace-01"}),
            json!({"action":"navigate","workspaceId":"workspace-01"}),
            json!({"action":"observe","workspaceId":"workspace-01","mode":"delta"}),
            json!({"action":"observe","workspaceId":"workspace-01","mode":null}),
            json!({"action":"observe","workspaceId":"workspace-11"}),
            json!({"action":"observe","workspaceId":"workspace-01","address":"https://example.org/"}),
            json!({"action":"observe","workspaceId":"workspace-01","heliumEnsure":true}),
            json!({"action":"release","workspaceId":"workspace-01"}),
            json!({"goalAction":"future-unrecognized"}),
            json!({}),
        ] {
            assert!(native_request_may_have_effect(&request), "{request}");
        }
        for request in [
            json!({"hostPing":true}),
            json!({"heliumStatus":true}),
            json!({"goalAction":"status"}),
            json!({"goalAction":"report"}),
            json!({"goalAction":"turn_receipt"}),
            json!({"agentRunAction":"status"}),
            json!({"codeModeAction":"catalog"}),
            json!({"action":"location","workspaceId":"workspace-01"}),
            json!({"action":"observe","workspaceId":"workspace-01"}),
            json!({"action":"observe","workspaceId":"workspace-01","mode":"compact"}),
        ] {
            assert!(!native_request_may_have_effect(&request), "{request}");
        }
        assert!(EFFECT_REPLY_DEADLINE > DEADLINE);
    }

    #[test]
    fn helium_status_is_exact_and_read_only() {
        assert!(helium_status_request(&json!({"heliumStatus":true})));
        for invalid in [
            json!({"heliumStatus":false}),
            json!({"heliumStatus":"true"}),
            json!({"heliumStatus":true,"action":"open"}),
            json!({"heliumStatus":true,"goalAction":"start"}),
            json!({}),
        ] {
            assert!(!helium_status_request(&invalid));
        }
    }

    #[test]
    fn native_goal_scope_keys_are_stable_and_bounded() {
        let request = "01234567-89ab-cdef-0123-456789abcdef";
        let run = format!("{request}.0123456789abcdef0123456789abcdef");
        let start = goal_request_key("start", &json!({"requestId":request})).unwrap();
        assert_eq!(
            start,
            goal_request_key("status", &json!({"runId":run})).unwrap()
        );
        assert!(goal_request_key("start", &json!({"requestId":"traversal"})).is_err());
        assert!(goal_request_key("control", &json!({"runId":format!("{request}.short")})).is_err());
    }
}
