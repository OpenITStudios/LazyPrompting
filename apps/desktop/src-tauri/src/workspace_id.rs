// Logical workspace identity, independent of browser runtime or provider.
// Identity validation never grants a lease, binds a tab or admits execution.
pub(crate) fn is_valid(id: &str) -> bool {
    matches!(
        id,
        "workspace-01"
            | "workspace-02"
            | "workspace-03"
            | "workspace-04"
            | "workspace-05"
            | "workspace-06"
            | "workspace-07"
            | "workspace-08"
            | "workspace-09"
            | "workspace-10"
    )
}

pub(crate) fn validate(id: &str) -> Result<&str, String> {
    if !is_valid(id) {
        return Err("INVALID_WORKSPACE".into());
    }
    Ok(&id["workspace-".len()..])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn workspace_identity_has_exactly_ten_canonical_slots() {
        for n in 1..=10 {
            let suffix = format!("{n:02}");
            let id = format!("workspace-{suffix}");
            assert!(is_valid(&id));
            assert_eq!(validate(&id).unwrap(), suffix.as_str());
        }
        for id in [
            "", "workspace-00", "workspace-11", "workspace-1",
            "workspace-001", "workspace-+1", "workspace-０１",
            "Workspace-01", "workspace-01 ", "browser-01",
        ] {
            assert!(!is_valid(id));
            assert_eq!(validate(id).unwrap_err(), "INVALID_WORKSPACE");
        }
    }
}
