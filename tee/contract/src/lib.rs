//! `z:<tenant>:garim` — the Garim privacy gate.
//!
//! A document goes in; a masked copy and an audit summary come out. The raw
//! text only ever exists inside this WASM module, inside a TEE, and the module
//! cannot make an outbound call: the `garim` world imports `tenant-context`,
//! `logging` and `kv-store` and nothing else.
//!
//! Maps (created once by `scripts/bootstrap.ts`):
//! - `garim_stats`: `hex(calling_user_did)` → that user's cumulative counters.

extern crate alloc;

pub mod logic;

#[cfg(target_arch = "wasm32")]
mod guest {
    use alloc::format;
    use alloc::string::{String, ToString};
    use alloc::vec::Vec;

    use serde_json::{json, Value};

    use super::logic::{self, GarimError, Stats};

    wit_bindgen::generate!({
        world: "garim",
        path: "wit",
        generate_all,
    });

    use exports::z::garim::contracts::{GenericInput, Guest};
    use host::interfaces::{kv_store, logging};
    use host::tenant::tenant_context;

    struct Component;

    fn stats_map() -> String {
        format!("z:{}:{}", hex::encode(tenant_context::tenant_did()), logic::STATS_MAP_TAIL)
    }

    fn input_bytes(req: &GenericInput) -> Result<&[u8], String> {
        req.input
            .as_deref()
            .ok_or_else(|| GarimError::InvalidInput("missing input".to_string()).to_string())
    }

    fn reply(value: Value) -> Result<Vec<u8>, String> {
        serde_json::to_vec(&value).map_err(|e| e.to_string())
    }

    /// Every metered call is made on someone's behalf. A subjectless call is
    /// refused so that no usage can be recorded against nobody.
    fn subject() -> Result<Vec<u8>, String> {
        tenant_context::calling_user_did()
            .ok_or_else(|| GarimError::InvalidInput("no user context".to_string()).to_string())
    }

    fn parse_req(bytes: &[u8]) -> Result<(String, String), String> {
        let v: Value = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
        let text = v
            .get("text")
            .and_then(|t| t.as_str())
            .ok_or_else(|| GarimError::InvalidInput("missing text".to_string()).to_string())?;
        let policy = v.get("policy").and_then(|p| p.as_str()).unwrap_or("standard").to_string();
        let policy = if policy == "strict" { "strict" } else { "standard" }.to_string();
        Ok((text.to_string(), policy))
    }

    impl Guest for Component {
        fn scan(req: GenericInput) -> Result<Vec<u8>, String> {
            subject()?;
            let (text, policy) = parse_req(input_bytes(&req)?)?;
            let scan = logic::scan(&text, &policy).map_err(|e| e.to_string())?;
            reply(json!({
                "ok": true,
                "scan": scan,
                "custom": { "garim_op": "scan", "findings": scan.findings.len().to_string() },
            }))
        }

        fn redact(req: GenericInput) -> Result<Vec<u8>, String> {
            let did = subject()?;
            let (text, policy) = parse_req(input_bytes(&req)?)?;
            let report = logic::run(&text, &policy).map_err(|e| e.to_string())?;
            let summary = logic::audit_summary(&report);

            // Counters live in the enclave, keyed by the caller's own DID.
            let key = hex::encode(&did);
            let stored = kv_store::get(&stats_map(), key.as_bytes())?;
            let mut stats = logic::parse_stats(stored.as_deref());
            stats.add(&report, tenant_context::cluster_timestamp_secs());
            let bytes = serde_json::to_vec(&stats).map_err(|e| e.to_string())?;
            kv_store::put(&stats_map(), key.as_bytes(), &bytes)?;

            // A permanent, per-user audit event: content only, host stamps identity.
            let _ = logging::audit(&logging::AuditEvent {
                action: "garim.redact".to_string(),
                target: format!("z:{}", logic::STATS_MAP_TAIL),
                outcome: report.verdict.status.clone(),
                details: Some(summary.clone()),
            });
            let _ = logging::info(&format!("garim: {summary}"));

            reply(json!({
                "ok": true,
                "report": report,
                "custom": {
                    "garim_op": "redact",
                    "findings": report.scan.findings.len().to_string(),
                    "status": report.verdict.status,
                    "score": report.verdict.score.to_string(),
                },
            }))
        }

        fn my_stats(req: GenericInput) -> Result<Vec<u8>, String> {
            let did = subject()?;
            let _ = req;
            let key = hex::encode(&did);
            let stored = kv_store::get(&stats_map(), key.as_bytes())?;
            let stats: Stats = logic::parse_stats(stored.as_deref());
            reply(json!({ "ok": true, "stats": stats }))
        }

        fn forget(_req: GenericInput) -> Result<Vec<u8>, String> {
            if tenant_context::is_delegated() {
                return Err(GarimError::InvalidInput(
                    "forget must be called by the data owner, not an agent".to_string(),
                )
                .to_string());
            }
            let did = subject()?;
            let key = hex::encode(&did);
            let deleted = kv_store::delete(&stats_map(), key.as_bytes())?;
            let _ = logging::audit(&logging::AuditEvent {
                action: "garim.forget".to_string(),
                target: format!("z:{}", logic::STATS_MAP_TAIL),
                outcome: if deleted { "deleted".to_string() } else { "absent".to_string() },
                details: None,
            });
            reply(json!({ "ok": true, "deleted": deleted }))
        }
    }

    export!(Component);
}
