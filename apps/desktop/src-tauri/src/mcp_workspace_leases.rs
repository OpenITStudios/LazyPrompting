// Native-owned lease table for installed stdio MCP clients. The identity is
// obtained from the actual Windows pipe peer, never supplied by a tool input.
use std::{
    collections::HashMap,
    os::windows::{
        ffi::OsStringExt,
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
    },
    path::Path,
    sync::{Arc, Mutex},
};
use tokio::net::windows::named_pipe::NamedPipeServer;
use windows_sys::Win32::Foundation::FILETIME;
use windows_sys::Win32::System::{
    Pipes::GetNamedPipeClientProcessId,
    Threading::{
        GetExitCodeProcess, GetProcessTimes, OpenProcess, QueryFullProcessImageNameW,
        PROCESS_QUERY_LIMITED_INFORMATION,
    },
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct ClientIdentity {
    pid: u32,
    creation: u64,
}

fn process_creation(process: &OwnedHandle) -> Option<u64> {
    let mut created = FILETIME {
        dwLowDateTime: 0,
        dwHighDateTime: 0,
    };
    let mut exited = FILETIME {
        dwLowDateTime: 0,
        dwHighDateTime: 0,
    };
    let mut kernel = FILETIME {
        dwLowDateTime: 0,
        dwHighDateTime: 0,
    };
    let mut user = FILETIME {
        dwLowDateTime: 0,
        dwHighDateTime: 0,
    };
    let ok = unsafe {
        GetProcessTimes(
            process.as_raw_handle(),
            &mut created,
            &mut exited,
            &mut kernel,
            &mut user,
        )
    };
    (ok != 0).then_some(((created.dwHighDateTime as u64) << 32) | u64::from(created.dwLowDateTime))
}

pub(crate) fn trusted_client_identity(
    pipe: &NamedPipeServer,
    executable: &Path,
) -> Option<ClientIdentity> {
    let mut pid = 0;
    if unsafe { GetNamedPipeClientProcessId(pipe.as_raw_handle(), &mut pid) } == 0 || pid == 0 {
        return None;
    }
    let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    if process.is_null() {
        return None;
    }
    let process = unsafe { OwnedHandle::from_raw_handle(process) };
    let mut buffer = vec![0u16; 32768];
    let mut length = buffer.len() as u32;
    if unsafe {
        QueryFullProcessImageNameW(process.as_raw_handle(), 0, buffer.as_mut_ptr(), &mut length)
    } == 0
    {
        return None;
    }
    let filename = std::ffi::OsString::from_wide(&buffer[..length as usize]);
    if dunce::canonicalize(filename).ok().as_deref() != Some(executable) {
        return None;
    }
    Some(ClientIdentity {
        pid,
        creation: process_creation(&process)?,
    })
}

// A PID alone is insufficient: Windows can reuse it for an unrelated process.
// Check the creation time before considering an old lease still live.
fn owner_alive(owner: ClientIdentity) -> bool {
    let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, owner.pid) };
    if process.is_null() {
        // Unknown access failures fail closed; invalid PID means exited.
        return std::io::Error::last_os_error().raw_os_error() != Some(87);
    }
    let process = unsafe { OwnedHandle::from_raw_handle(process) };
    // Process handles may remain valid briefly after exit, so creation-time
    // equality alone cannot prove liveness.
    let mut exit_code: u32 = 0;
    if unsafe { GetExitCodeProcess(process.as_raw_handle(), &mut exit_code) } == 0 {
        return true; // fail closed on an unreadable status
    }
    if exit_code != 259 {
        return false;
    } // STILL_ACTIVE
    process_creation(&process).map_or(true, |creation| creation == owner.creation)
}

#[derive(Default)]
pub(crate) struct McpWorkspaceLeases {
    entries: Mutex<HashMap<String, Arc<ClientIdentity>>>,
}

impl McpWorkspaceLeases {
    // Code Mode may only observe an already leased goal, never claim one.
    pub(crate) fn require_owned(
        &self,
        key: &str,
        caller: ClientIdentity,
    ) -> Result<(), &'static str> {
        self.require_owned_with(key, caller, owner_alive)
    }
    fn require_owned_with<F: Fn(ClientIdentity) -> bool>(
        &self,
        key: &str,
        caller: ClientIdentity,
        alive: F,
    ) -> Result<(), &'static str> {
        self.capture_owned_with(key, caller, alive).map(|_| ())
    }

    // Allocation identity is the lease lifetime, not just the process ID.
    // A released/reclaimed lease can never revive an older async request.
    pub(crate) fn capture_owned(&self, key: &str, caller: ClientIdentity)
        -> Result<Arc<ClientIdentity>, &'static str> {
        self.capture_owned_with(key, caller, owner_alive)
    }

    fn capture_owned_with(&self, key: &str, caller: ClientIdentity,
        alive: impl Fn(ClientIdentity) -> bool) -> Result<Arc<ClientIdentity>, &'static str> {
        let entries = self.entries.lock().map_err(|_| "WORKSPACE_LEASE_UNAVAILABLE")?;
        match entries.get(key) {
            Some(owner) if alive(**owner) => {
                if **owner == caller {
                    Ok(owner.clone())
                } else {
                    Err("WORKSPACE_OWNED_BY_OTHER_CLIENT")
                }
            }
            _ => Err("GOAL_LEASE_REQUIRED"),
        }
    }

    pub(crate) fn require_current(&self, key: &str, lease: &Arc<ClientIdentity>)
        -> Result<(), &'static str> {
        self.require_current_with(key, lease, owner_alive)
    }

    fn require_current_with(&self, key: &str, lease: &Arc<ClientIdentity>,
        alive: impl Fn(ClientIdentity) -> bool) -> Result<(), &'static str> {
        let entries = self.entries.lock().map_err(|_| "WORKSPACE_LEASE_UNAVAILABLE")?;
        match entries.get(key) {
            Some(current) if Arc::ptr_eq(current, lease) && alive(**current) => Ok(()),
            Some(current) if **current != **lease && alive(**current) => Err("WORKSPACE_OWNED_BY_OTHER_CLIENT"),
            _ => Err("GOAL_LEASE_REQUIRED"),
        }
    }
    pub(crate) fn authorize(
        &self,
        workspace: &str,
        caller: ClientIdentity,
        release: bool,
    ) -> Result<(), &'static str> {
        self.authorize_with(workspace, caller, release, owner_alive)
    }

    fn authorize_with<F: Fn(ClientIdentity) -> bool>(
        &self,
        workspace: &str,
        caller: ClientIdentity,
        release: bool,
        alive: F,
    ) -> Result<(), &'static str> {
        self.change_lease(workspace, caller, release, alive).map(|_| ())
    }

    pub(crate) fn claim_owned(&self, key: &str, caller: ClientIdentity)
        -> Result<Arc<ClientIdentity>, &'static str> {
        self.change_lease(key, caller, false, owner_alive)?.ok_or("GOAL_LEASE_REQUIRED")
    }

    // Return the claimed identity under the same lock as the mutation.
    fn change_lease(&self, workspace: &str, caller: ClientIdentity, release: bool,
        alive: impl Fn(ClientIdentity) -> bool) -> Result<Option<Arc<ClientIdentity>>, &'static str> {
        let mut entries = self
            .entries
            .lock()
            .map_err(|_| "WORKSPACE_LEASE_UNAVAILABLE")?;
        let replacing = if let Some(existing) = entries.get(workspace) {
            if **existing == caller {
                if release {
                    entries.remove(workspace);
                    return Ok(None);
                }
                return Ok(Some(existing.clone()));
            }
            if alive(**existing) {
                return Err("WORKSPACE_OWNED_BY_OTHER_CLIENT");
            }
            true
        } else {
            false
        };
        if release {
            return Err("WORKSPACE_NOT_OWNED");
        }
        // Replacing a dead owner's entry does not increase capacity.
        if !replacing && entries.len() >= 512 {
            entries.retain(|_, owner| alive(**owner));
            if entries.len() >= 512 {
                return Err("MCP_LEASE_CAPACITY");
            }
        }
        let owner = Arc::new(caller);
        entries.insert(workspace.to_owned(), owner.clone());
        Ok(Some(owner))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn code_mode_goal_reads_require_live_preexisting_lease() {
        let leases = McpWorkspaceLeases::default();
        let a = ClientIdentity {
            pid: 111,
            creation: 1,
        };
        let b = ClientIdentity {
            pid: 222,
            creation: 2,
        };
        let key = "goal:01234567-89ab-cdef-0123-456789abcdef";
        assert_eq!(
            leases.require_owned_with(key, a, |_| true),
            Err("GOAL_LEASE_REQUIRED")
        );
        assert_eq!(leases.authorize_with(key, a, false, |_| true), Ok(()));
        assert_eq!(leases.require_owned_with(key, a, |_| true), Ok(()));
        assert_eq!(
            leases.require_owned_with(key, b, |_| true),
            Err("WORKSPACE_OWNED_BY_OTHER_CLIENT")
        );
        assert_eq!(
            leases.require_owned_with(key, a, |_| false),
            Err("GOAL_LEASE_REQUIRED")
        );
        assert_eq!(leases.authorize_with(key, a, true, |_| true), Ok(()));
        assert_eq!(
            leases.require_owned_with(key, a, |_| true),
            Err("GOAL_LEASE_REQUIRED")
        );
    }

    #[test]
    fn code_mode_support_origin_reuses_existing_workspace_owner() {
        let leases = McpWorkspaceLeases::default();
        let a = ClientIdentity {
            pid: 111,
            creation: 1,
        };
        let b = ClientIdentity {
            pid: 222,
            creation: 2,
        };
        assert_eq!(
            leases.require_owned_with("workspace-01", a, |_| true),
            Err("GOAL_LEASE_REQUIRED")
        );
        assert_eq!(
            leases.authorize_with("workspace-01", a, false, |_| true),
            Ok(())
        );
        assert_eq!(
            leases.require_owned_with("workspace-01", a, |_| true),
            Ok(())
        );
        assert_eq!(
            leases.require_owned_with("workspace-01", b, |_| true),
            Err("WORKSPACE_OWNED_BY_OTHER_CLIENT")
        );
        assert_eq!(
            leases.authorize_with("workspace-01", a, true, |_| true),
            Ok(())
        );
        assert_eq!(
            leases.require_owned_with("workspace-01", a, |_| true),
            Err("GOAL_LEASE_REQUIRED")
        );
    }

    #[test]
    fn v1_and_v2_goal_lease_namespaces_are_not_interchangeable() {
        let leases = McpWorkspaceLeases::default();
        let caller = ClientIdentity {
            pid: 111,
            creation: 1,
        };
        let id = "12345678-1234-1234-1234-123456789abc";
        let v1 = format!("goal:{id}");
        let v2 = format!("agent:{id}");
        assert_eq!(leases.authorize_with(&v1, caller, false, |_| true), Ok(()));
        assert_eq!(leases.require_owned_with(&v1, caller, |_| true), Ok(()));
        assert_eq!(
            leases.require_owned_with(&v2, caller, |_| true),
            Err("GOAL_LEASE_REQUIRED")
        );
        assert_eq!(leases.authorize_with(&v2, caller, false, |_| true), Ok(()));
        assert_eq!(leases.require_owned_with(&v2, caller, |_| true), Ok(()));
        assert_eq!(leases.authorize_with(&v2, caller, true, |_| true), Ok(()));
        assert_eq!(
            leases.require_owned_with(&v2, caller, |_| true),
            Err("GOAL_LEASE_REQUIRED")
        );
    }

    #[test]
    fn releasing_and_reclaiming_same_process_does_not_revive_old_lease() {
        let leases = McpWorkspaceLeases::default();
        let caller = ClientIdentity { pid: 111, creation: 1 };
        let key = "workspace-01";
        let old = leases.change_lease(key, caller, false, |_| true).unwrap().unwrap();
        leases.authorize_with(key, caller, false, |_| true).unwrap();
        assert_eq!(leases.require_current_with(key, &old, |_| true), Ok(()));
        leases.authorize_with(key, caller, true, |_| true).unwrap();
        assert_eq!(leases.require_current_with(key, &old, |_| true), Err("GOAL_LEASE_REQUIRED"));
        leases.authorize_with(key, caller, false, |_| true).unwrap();
        let fresh = leases.capture_owned_with(key, caller, |_| true).unwrap();
        assert_eq!(leases.require_current_with(key, &old, |_| true), Err("GOAL_LEASE_REQUIRED"));
        assert_eq!(leases.require_current_with(key, &fresh, |_| true), Ok(()));
        assert_eq!(leases.require_current_with(key, &fresh, |_| false), Err("GOAL_LEASE_REQUIRED"));
    }

    #[test]
    fn ownership_lookup_checks_liveness_once() {
        use std::cell::Cell;

        let leases = McpWorkspaceLeases::default();
        let caller = ClientIdentity { pid: 111, creation: 1 };
        let other = ClientIdentity { pid: 222, creation: 2 };
        let key = "workspace-01";
        leases.authorize_with(key, caller, false, |_| true).unwrap();

        for (identity, live, expected) in [
            (caller, true, Ok(())),
            (caller, false, Err("GOAL_LEASE_REQUIRED")),
            (other, true, Err("WORKSPACE_OWNED_BY_OTHER_CLIENT")),
            (other, false, Err("GOAL_LEASE_REQUIRED")),
        ] {
            let checks = Cell::new(0);
            let result = leases.require_owned_with(key, identity, |owner| {
                assert_eq!(owner, caller);
                checks.set(checks.get() + 1);
                live
            });
            assert_eq!(result, expected);
            assert_eq!(checks.get(), 1);
        }

        assert_eq!(
            leases.require_owned_with("missing", caller, |_| panic!("no owner")),
            Err("GOAL_LEASE_REQUIRED")
        );
    }

    #[test]
    fn replacing_dead_owner_at_capacity_does_not_scan_other_leases() {
        use std::cell::Cell;

        let leases = McpWorkspaceLeases::default();
        let stale = ClientIdentity { pid: 111, creation: 1 };
        let live = ClientIdentity { pid: 222, creation: 2 };
        let key = "workspace-01";
        let old = leases.change_lease(key, stale, false, |_| true).unwrap().unwrap();
        for i in 0..511 {
            leases.authorize_with(&format!("goal:{i}"), live, false, |_| true).unwrap();
        }
        assert_eq!(leases.entries.lock().unwrap().len(), 512);

        let checks = Cell::new(0);
        let fresh = leases.change_lease(key, live, false, |owner| {
            checks.set(checks.get() + 1);
            owner != stale
        }).unwrap().unwrap();
        assert_eq!(checks.get(), 1);
        assert_eq!(leases.entries.lock().unwrap().len(), 512);
        assert!(!Arc::ptr_eq(&old, &fresh));
        assert_eq!(leases.require_current_with(key, &fresh, |_| true), Ok(()));
        assert_eq!(
            leases.require_current_with(key, &old, |_| true),
            Err("WORKSPACE_OWNED_BY_OTHER_CLIENT")
        );
        assert_eq!(
            leases.authorize_with("new", live, false, |_| true),
            Err("MCP_LEASE_CAPACITY")
        );
        assert_eq!(leases.entries.lock().unwrap().len(), 512);
        assert_eq!(
            leases.authorize_with("new", stale, false, |_| false),
            Ok(())
        );
        assert_eq!(leases.entries.lock().unwrap().len(), 1);
    }

    #[test]
    fn workspace_lease_is_exclusive_and_reclaimable_after_client_exit() {
        let leases = McpWorkspaceLeases::default();
        let a = ClientIdentity {
            pid: 111,
            creation: 1,
        };
        let b = ClientIdentity {
            pid: 222,
            creation: 2,
        };
        assert_eq!(
            leases.authorize_with("workspace-01", a, false, |_| true),
            Ok(())
        );
        assert_eq!(
            leases.authorize_with("workspace-01", b, false, |_| true),
            Err("WORKSPACE_OWNED_BY_OTHER_CLIENT")
        );
        assert_eq!(
            leases.authorize_with("workspace-01", b, true, |_| true),
            Err("WORKSPACE_OWNED_BY_OTHER_CLIENT")
        );
        assert_eq!(
            leases.authorize_with("workspace-01", b, false, |_| false),
            Ok(())
        );
        assert_eq!(
            leases.authorize_with("workspace-01", b, true, |_| true),
            Ok(())
        );
        assert_eq!(
            leases.authorize_with("workspace-01", b, true, |_| true),
            Err("WORKSPACE_NOT_OWNED")
        );
    }
}
