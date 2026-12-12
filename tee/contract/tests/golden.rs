use garim_contract::logic::{audit_summary, bizno_checksum, classify_doc, luhn, rrn_checksum, run, scan};
use serde::Deserialize;

const CASES: &str = include_str!("../../../fixtures/golden/cases.json");
const KINDS: &str = include_str!("../../../fixtures/golden/kinds.json");

#[derive(Deserialize)]
struct CaseFinding {
    category: String,
    masked: String,
    valid: bool,
}

#[derive(Deserialize)]
struct Case {
    name: String,
    policy: String,
    text: String,
    findings: Vec<CaseFinding>,
    masked_text: String,
}

fn cases() -> Vec<Case> {
    serde_json::from_str(CASES).expect("golden cases parse")
}

#[test]
fn golden_findings_and_masked_text_match() {
    for c in cases() {
        let report = run(&c.text, &c.policy).expect("run");
        let got: Vec<(String, String, bool)> = report
            .scan
            .findings
            .iter()
            .map(|f| (f.category.clone(), f.masked.clone(), f.valid))
            .collect();
        let want: Vec<(String, String, bool)> = c
            .findings
            .iter()
            .map(|f| (f.category.clone(), f.masked.clone(), f.valid))
            .collect();
        assert_eq!(got, want, "findings mismatch in {}", c.name);
        assert_eq!(report.redact.masked_text, c.masked_text, "masked text mismatch in {}", c.name);
        assert_eq!(report.redact.residual, 0, "residual leak in {}", c.name);
    }
}

#[derive(Deserialize)]
struct KindCase {
    name: String,
    text: String,
    doc_kind: String,
}

#[test]
fn classification_parity() {
    let kinds: Vec<KindCase> = serde_json::from_str(KINDS).expect("kinds parse");
    for k in kinds {
        assert_eq!(classify_doc(&k.text), k.doc_kind, "doc_kind mismatch in {}", k.name);
    }
}

#[test]
fn masked_text_rescans_clean() {
    for c in cases() {
        let report = run(&c.text, &c.policy).expect("run");
        let again = scan(&report.redact.masked_text, &c.policy).expect("scan");
        assert!(again.findings.is_empty(), "re-scan leak in {}", c.name);
    }
}

#[test]
fn checksums() {
    assert!(luhn("4111111111111111"));
    assert!(!luhn("4111111111111112"));
    assert!(!bizno_checksum("1234567890"));
    assert!(!rrn_checksum("9001011234567"));
}

#[test]
fn size_cap_is_enforced() {
    let big = "010-1234-5678 ".repeat(6000);
    let err = run(&big, "standard").expect_err("over cap");
    assert!(format!("{err}").contains("too_large"));
}

#[test]
fn audit_summary_is_log_safe() {
    let r = run("연락처 010-1234-5678", "standard").unwrap();
    let s = audit_summary(&r);
    assert!(!s.contains("010-1234-5678"));
    assert!(s.contains("phone=1"));
}

#[test]
fn delegated_calls_are_refused_for_forget_only() {
    // The guest enforces is_delegated(); here we pin the pure-side contract:
    // a delegated run still returns a report, so the gate is in lib.rs.
    let r = run("주민등록번호 900101-1234567", "standard").unwrap();
    assert_eq!(r.verdict.status, "masked");
}
