// Host-owned approval for persistent chat goal contracts. This is NOT
// Codex V1 goal_run or agent_run V2, and cannot send to or read the chat host.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::Manager;

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Limits {
    max_iterations: u32,
    max_minutes: u32,
    max_model_tokens: u32,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProposedGoal {
    workspace_id: String,
    repository: String,
    branch: String,
    base_sha: String,
    objective: String,
    acceptance: Vec<String>,
    constraints: Vec<String>,
    non_goals: Vec<String>,
    preserve: Vec<String>,
    allowed_actions: Vec<String>,
    limits: Limits,
}

pub(crate) fn schema(action: &str) -> Value {
    if action == "status" {
        return json!({"type":"object","additionalProperties":false,
            "required":["workspaceId"],
            "properties":{"workspaceId":{"type":"string",
                "pattern":"^workspace-(0[1-9]|10)$"}}});
    }
    json!({"type":"object","additionalProperties":false,
        "required":["workspaceId","repository","branch","baseSha",
            "objective","acceptance","constraints","nonGoals","preserve",
            "allowedActions","limits"],
        "properties":{
            "workspaceId":{"type":"string","pattern":"^workspace-(0[1-9]|10)$"},
            "repository":{"type":"string","maxLength":201},
            "branch":{"type":"string","minLength":1,"maxLength":200},
            "baseSha":{"type":"string","pattern":"^[a-f0-9]{40}$"},
            "objective":{"type":"string","minLength":1,"maxLength":2000},
            "acceptance":{"type":"array","minItems":1,"maxItems":8,
                "items":{"type":"string","minLength":1,"maxLength":400}},
            "constraints":{"type":"array","maxItems":12,
                "items":{"type":"string","minLength":1,"maxLength":300}},
            "nonGoals":{"type":"array","maxItems":8,
                "items":{"type":"string","minLength":1,"maxLength":300}},
            "preserve":{"type":"array","maxItems":12,
                "items":{"type":"string","minLength":1,"maxLength":300}},
            "allowedActions":{"type":"array","minItems":1,"maxItems":12,
                "items":{"type":"string","minLength":1,"maxLength":200}},
            "limits":{"type":"object","additionalProperties":false,
                "required":["maxIterations","maxMinutes","maxModelTokens"],
                "properties":{
                    "maxIterations":{"type":"integer","minimum":1,"maximum":1000},
                    "maxMinutes":{"type":"integer","minimum":1,"maximum":10080},
                    "maxModelTokens":{"type":"integer","minimum":1,"maximum":100000000}
                }}
        }})
}

fn workspace(input: &Value) -> Result<&str, String> {
    let fields = input.as_object().ok_or("GOAL_INPUT_NOT_AN_OBJECT")?;
    let id = fields.get("workspaceId").and_then(Value::as_str)
        .ok_or("GOAL_WORKSPACE_REQUIRED")?;
    crate::workspace_id::validate(id)?;
    Ok(id)
}

// This is a distinct native trust-boundary check, not merely a UI projection.
// The Node gateway owns the canonical checkpoint; the Rust facade refuses
// malformed or permission-bearing replies before they reach the MCP caller.
fn verify_status(workspace_id: &str, result: Value) -> Result<Value, String> {
    const KEYS: [&str; 15] = [
        "source", "schemaVersion", "workspaceId", "goalId", "goalRevision",
        "checkpointVersion", "phase", "chatState", "pendingTask",
        "requiresReconciliation", "operatorApproved", "sourceVerified",
        "chatTurnVerified", "qa", "nextPromptAllowed",
    ];
    let fields = result
        .as_object()
        .ok_or("GOAL_STATUS_REPLY_INVALID")?;
    if fields.len() != KEYS.len()
        || KEYS.iter().any(|key| !fields.contains_key(*key))
        || result["source"] != "NATIVE_WORKSPACE_GOAL"
        || result["schemaVersion"].as_u64() != Some(1)
        || result["workspaceId"].as_str() != Some(workspace_id)
        || result["nextPromptAllowed"] != false
        || result["qa"] != "NOT_EXECUTED"
        || result["chatTurnVerified"] != false
        || result["sourceVerified"] != false
        || result["pendingTask"].as_bool().is_none()
        || result["requiresReconciliation"].as_bool().is_none()
        || result["operatorApproved"].as_bool().is_none()
    {
        return Err("GOAL_STATUS_REPLY_INVALID".into());
    }
    let phase = result["phase"]
        .as_str()
        .ok_or("GOAL_STATUS_REPLY_INVALID")?;
    if !matches!(
        phase,
        "UNINITIALIZED" | "PAUSED" | "STOPPED" | "DONE" | "READY"
            | "DISPATCH_PENDING" | "WAITING" | "RECONCILE_REQUIRED"
    ) || result["requiresReconciliation"].as_bool()
        != Some(matches!(
            phase,
            "DISPATCH_PENDING" | "WAITING" | "RECONCILE_REQUIRED"
        ))
    {
        return Err("GOAL_STATUS_REPLY_INVALID".into());
    }
    let identity_valid = if phase == "UNINITIALIZED" {
        result["goalId"].is_null()
            && result["goalRevision"].is_null()
            && result["checkpointVersion"].is_null()
            && result["chatState"].is_null()
            && result["pendingTask"] == false
            && result["operatorApproved"] == false
    } else {
        let id_valid = result["goalId"].as_str().is_some_and(|id| {
            !id.is_empty()
                && id.len() <= 128
                && id
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"_:-".contains(&c))
        });
        id_valid
            && result["goalRevision"]
                .as_u64()
                .is_some_and(|n| (1..=10000).contains(&n))
            && result["checkpointVersion"].as_u64().is_some()
            && matches!(
                result["chatState"].as_str(),
                Some("UNBOUND" | "BOUND_VERIFIED")
            )
            && result["operatorApproved"] == true
    };
    if !identity_valid {
        return Err("GOAL_STATUS_REPLY_INVALID".into());
    }
    Ok(result)
}

fn do_request(
    app: &tauri::AppHandle,
    action: &str,
    input: Value,
    require_owner: impl Fn() -> Result<(), &'static str>,
) -> Result<Value, String> {
    let workspace_id = workspace(&input)?.to_owned();
    require_owner()?;
    let root = app
        .path()
        .resource_dir()
        .map_err(|_| "GOAL_GATEWAY_RESOURCES_UNAVAILABLE")?
        .join("gateway");
    let gateway = app.state::<crate::gateway_session::GatewaySession>();
    gateway.probe_packaged(&root)?;

    if action == "status" {
        if input.as_object().is_none_or(|object| object.len() != 1) {
            return Err("GOAL_STATUS_INPUT_INVALID".into());
        }
        let status = gateway.workspace_goal(
            app,
            "status",
            json!({"workspaceId": workspace_id.as_str()}),
        )?;
        return verify_status(&workspace_id, status);
    }

    let scope: ProposedGoal =
        serde_json::from_value(input).map_err(|_| "GOAL_INPUT_INVALID")?;
    // Generate a native goal identity; the AI client cannot choose or approve it.
    let mut entropy = [0_u8; 16];
    getrandom::getrandom(&mut entropy).map_err(|_| "GOAL_ENTROPY_UNAVAILABLE")?;
    let goal_id = format!("goal-{}", crate::native_ipc_pipe::hex(&entropy));
    let preview = gateway.workspace_goal(
        app,
        "preview",
        json!({"goalId": goal_id.as_str(), "request": scope}),
    )?;

    if preview["source"] == "NATIVE_WORKSPACE_GOAL"
        && preview["status"] == "BLOCKED"
        && preview["nextPromptAllowed"] == false
        && matches!(
            preview["reason"].as_str(),
            Some("GOAL_ALREADY_EXISTS" | "GOAL_OUTBOX_NOT_QUIESCENT")
        )
    {
        return Ok(preview);
    }
    if preview["source"] != "NATIVE_WORKSPACE_GOAL_PREVIEW"
        || preview["nextPromptAllowed"] != false
        || preview["qa"] != "NOT_EXECUTED"
    {
        return Err("GOAL_PREVIEW_DENIED_OR_UNVERIFIED".into());
    }
    let contract = preview.get("contract").ok_or("GOAL_PREVIEW_MISSING")?;
    if contract["goalId"].as_str() != Some(goal_id.as_str())
        || contract["workspaceId"].as_str() != Some(workspace_id.as_str())
        || contract["revision"].as_u64() != Some(1)
        || contract["schemaVersion"].as_u64() != Some(1)
        || !contract["goalHash"].as_str().is_some_and(|value| {
            value.len() == 64 && value.bytes().all(|c| c.is_ascii_hexdigit())
        })
    {
        return Err("GOAL_PREVIEW_SCOPE_MISMATCH".into());
    }

    // Display the exact canonical proposal, not a model-produced approval.
    let rendered =
        serde_json::to_string_pretty(contract).map_err(|_| "GOAL_PREVIEW_INVALID")?;
    if rendered.chars().count() > 24_000 {
        return Err("GOAL_OPERATOR_REVIEW_TOO_LARGE".into());
    }
    let owner = crate::goal_runs::approval_owner(app)?;
    let message = format!(
        "Approve this exact chat goal contract for {workspace_id}?\n\
         No chat prompt, worker, browser automation, write or release \
         is authorized.\n\
         The source SHA is USER/CLIENT SUPPLIED and NOT verified.\n\
         The goal will remain PAUSED / UNBOUND.\n\n{rendered}"
    );
    // Do not prompt for an approval after losing the original workspace lease.
    require_owner()?;
    if !crate::operator_confirmation::confirm(
        owner,
        "LazyPrompting | Approve goal (no dispatch)",
        &message,
    )? {
        return Ok(json!({
            "source": "NATIVE_WORKSPACE_GOAL",
            "workspaceId": workspace_id,
            "status": "DECLINED",
            "nextPromptAllowed": false,
            "qa": "NOT_EXECUTED"
        }));
    }

    let approval = json!({
        "source": "NATIVE_HOST",
        "trusted": true,
        "operatorApproved": true,
        "operation": "APPROVE_GOAL",
        "goalId": goal_id.as_str(),
        "workspaceId": workspace_id.as_str(),
        "goalHash": contract["goalHash"],
        "revision": 1,
        "repository": contract["repository"],
        "branch": contract["branch"],
        "baseSha": contract["baseSha"]
    });
    // The dialog can outlive the original lease, even if the same process
    // reclaims the workspace. Recheck before requesting persistence. This
    // is not atomic with the gateway write; the caller still reconciles
    // uncertain effects rather than retrying.
    require_owner()?;
    // Any uncertain write acknowledgement is a hold; do not repeat commit.
    let saved = gateway
        .workspace_goal(app, "commit", json!({"contract": contract, "approval": approval}))
        .map_err(|_| "GOAL_COMMIT_RECONCILE_REQUIRED")?;
    let result = verify_status(&workspace_id, saved)
        .map_err(|_| "GOAL_COMMIT_RECONCILE_REQUIRED".to_owned())?;
    if result["phase"] != "PAUSED"
        || result["chatState"] != "UNBOUND"
        || result["goalId"].as_str() != Some(goal_id.as_str())
        || result["goalRevision"].as_u64() != Some(1)
        || result["checkpointVersion"].as_u64() != Some(0)
        || result["operatorApproved"] != true
    {
        return Err("GOAL_COMMIT_RECONCILE_REQUIRED".into());
    }

    // Re-read canonical storage; a lost read receipt never authorizes a retry.
    let actual = gateway
        .workspace_goal(
            app,
            "status",
            json!({"workspaceId": workspace_id.as_str()}),
        )
        .map_err(|_| "GOAL_COMMIT_RECONCILE_REQUIRED")?;
    let actual = verify_status(&workspace_id, actual)
        .map_err(|_| "GOAL_COMMIT_RECONCILE_REQUIRED".to_owned())?;
    if actual != result {
        return Err("GOAL_COMMIT_RECONCILE_REQUIRED".into());
    }
    Ok(result)
}

// Forget is only local bookmark removal, not goal cancellation or rollover.
// The caller has already probed the existing gateway and checked pending effects.
pub(crate) fn ensure_bookmark_forget_goal_clear(
    app: &tauri::AppHandle, workspace: &str,
) -> Result<(), String> {
    let gateway = app.state::<crate::gateway_session::GatewaySession>();
    let status = gateway.workspace_goal(app, "status", json!({"workspaceId":workspace}))?;
    let status = verify_status(workspace, status)?;
    if status["phase"] != "UNINITIALIZED" {
        return Err("BOOKMARK_GOAL_PROTECTED".into());
    }
    Ok(())
}

// A local metadata route can be associated only after these existing
// recovery owners report a clear snapshot. This is not a transaction
// spanning the outbox/checkpoint and the browser, nor send admission.
fn helium_binding_phase(status: &Value) -> Result<(), &'static str> {
    if status["phase"] == "STOPPED" {
        return Err("HELIUM_GOAL_STOPPED");
    }
    if status["pendingTask"] != false || status["requiresReconciliation"] != false {
        return Err("HELIUM_RECONCILIATION_REQUIRED");
    }
    if !matches!(status["phase"].as_str(), Some("UNINITIALIZED" | "PAUSED" | "READY" | "DONE"))
        || status["nextPromptAllowed"] != false {
        return Err("HELIUM_GOAL_STATUS_UNAVAILABLE");
    }
    Ok(())
}

pub(crate) async fn helium_binding_preflight(app: &tauri::AppHandle, workspace: &str)
    -> Result<(), &'static str> {
    if !crate::workspace_id::is_valid(workspace) { return Err("INVALID_WORKSPACE"); }
    let app = app.clone();
    let workspace = workspace.to_owned();
    // Only bounded read-side work can survive a timed-out caller here.
    // Do not start a browser or issue a selection until the read succeeds.
    tokio::time::timeout(std::time::Duration::from_secs(30),
        tauri::async_runtime::spawn_blocking(move || {
            crate::chat_bookmarks::cleanup_effects_clear(&app, &workspace)
                .map_err(|reason| match reason.as_str() {
                    "CHAT_CLEANUP_MANUAL_DRAFT_PENDING" => "HELIUM_MANUAL_DRAFT_PENDING",
                    "CHAT_CLEANUP_OUTBOX_PENDING" => "HELIUM_OUTBOX_PENDING",
                    _ => "HELIUM_RECOVERY_UNAVAILABLE",
                })?;
            // The shared effects check already probes the canonical gateway.
            let gateway = app.state::<crate::gateway_session::GatewaySession>();
            let status = gateway.workspace_goal(&app, "status",
                json!({"workspaceId":workspace.as_str()}))
                .map_err(|_| "HELIUM_GOAL_STATUS_UNAVAILABLE")?;
            let status = verify_status(&workspace, status)
                .map_err(|_| "HELIUM_GOAL_STATUS_UNAVAILABLE")?;
            helium_binding_phase(&status)?;
            // A manual draft may have appeared while the gateway read the
            // outbox and goal. Recheck the existing native inbox without
            // another gateway call; busy/unavailable remains a hold.
            let drafts=app.state::<crate::chat_manual_handoff::PendingManualHandoffs>();
            if drafts.cleanup_has_pending(&workspace)
                .map_err(|_| "HELIUM_RECOVERY_UNAVAILABLE")? {
                return Err("HELIUM_MANUAL_DRAFT_PENDING");
            }
            Ok(())
        })).await.map_err(|_| "HELIUM_RECOVERY_TIMEOUT")?
        .map_err(|_| "HELIUM_RECOVERY_UNAVAILABLE")?
}

pub(crate) async fn request(
    app: &tauri::AppHandle,
    action: &str,
    input: Value,
    require_owner: impl Fn() -> Result<(), &'static str> + Send + 'static,
) -> Result<Value, String> {
    if !matches!(action, "prepare" | "status") {
        return Err("GOAL_ACTION_NOT_SUPPORTED".into());
    }
    // Gateway and OS approval must not block the Tauri UI thread.
    let app = app.clone();
    let action = action.to_owned();
    tauri::async_runtime::spawn_blocking(move || do_request(&app, &action, input, require_owner))
        .await
        .map_err(|_| "GOAL_NATIVE_WORKER_UNAVAILABLE".to_owned())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schema_denies_model_supplied_approval_and_unbounded_actions() {
        let prepare = schema("prepare");
        assert_eq!(prepare["additionalProperties"], false);
        assert!(prepare["properties"].get("approved").is_none());
        assert!(prepare["properties"].get("send").is_none());
        assert_eq!(prepare["properties"]["limits"]["additionalProperties"], false);

        let status = schema("status");
        assert_eq!(status["required"], json!(["workspaceId"]));
        assert!(status["properties"].get("goalId").is_none());
    }

    #[test]
    fn status_rejects_forged_delivery_or_wrong_workspace() {
        let valid = json!({
            "source": "NATIVE_WORKSPACE_GOAL",
            "schemaVersion": 1,
            "workspaceId": "workspace-01",
            "goalId": null,
            "goalRevision": null,
            "checkpointVersion": null,
            "phase": "UNINITIALIZED",
            "chatState": null,
            "pendingTask": false,
            "requiresReconciliation": false,
            "operatorApproved": false,
            "sourceVerified": false,
            "chatTurnVerified": false,
            "nextPromptAllowed": false,
            "qa": "NOT_EXECUTED"
        });
        assert!(verify_status("workspace-01", valid.clone()).is_ok());
        assert!(verify_status("workspace-02", valid.clone()).is_err());

        let mut forged = valid.clone();
        forged["nextPromptAllowed"] = json!(true);
        assert!(verify_status("workspace-01", forged).is_err());

        let mut missing = valid.clone();
        missing.as_object_mut().unwrap().remove("checkpointVersion");
        assert!(verify_status("workspace-01", missing).is_err());

        let mut invalid_state = valid.clone();
        invalid_state["requiresReconciliation"] = json!(true);
        assert!(verify_status("workspace-01", invalid_state).is_err());

        let mut inconsistent = valid.clone();
        inconsistent["phase"] = json!("PAUSED");
        assert!(verify_status("workspace-01", inconsistent).is_err());

        let mut approved = valid;
        approved["phase"] = json!("PAUSED");
        approved["goalId"] = json!("goal-1");
        approved["goalRevision"] = json!(1);
        approved["checkpointVersion"] = json!(0);
        approved["chatState"] = json!("UNBOUND");
        approved["operatorApproved"] = json!(true);
        assert!(verify_status("workspace-01", approved.clone()).is_ok());
        approved["checkpointVersion"] = json!(-1);
        assert!(verify_status("workspace-01", approved).is_err());
    }
    #[test]
    fn helium_binding_preflight_never_clears_stop_or_pending_work() {
        for phase in ["UNINITIALIZED", "PAUSED", "READY", "DONE"] {
            let clear = json!({"phase":phase,"pendingTask":false,
                "requiresReconciliation":false,"nextPromptAllowed":false});
            assert_eq!(helium_binding_phase(&clear), Ok(()));
            let mut pending = clear.clone();
            pending["pendingTask"] = json!(true);
            assert_eq!(helium_binding_phase(&pending), Err("HELIUM_RECONCILIATION_REQUIRED"));
            let mut reconcile = clear.clone();
            reconcile["requiresReconciliation"] = json!(true);
            assert_eq!(helium_binding_phase(&reconcile), Err("HELIUM_RECONCILIATION_REQUIRED"));
        }
        let stopped = json!({"phase":"STOPPED","pendingTask":false,
            "requiresReconciliation":false,"nextPromptAllowed":false});
        assert_eq!(helium_binding_phase(&stopped), Err("HELIUM_GOAL_STOPPED"));
        assert!(helium_binding_phase(&json!({})).is_err());
    }

}
