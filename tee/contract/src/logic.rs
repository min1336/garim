//! Garim detection + masking logic — pure, host-free, unit-testable.
//!
//! This is a deliberate line-for-line mirror of `src/lib/garim/scan.ts` and
//! `src/lib/garim/agent.ts`. Both are checked against the same hand-written
//! goldens in `fixtures/golden/cases.json`, so the TEE result and the local
//! preview result cannot drift apart silently.

extern crate alloc;

use alloc::format;
use alloc::string::{String, ToString};
use alloc::vec::Vec;

use serde::{Deserialize, Serialize};

/// Hard cap: keeps a single invocation inside the enclave's fuel budget and
/// the node's request size. The app tells the user to split bigger files.
pub const MAX_CHARS: usize = 60_000;

pub const STATS_MAP_TAIL: &str = "garim_stats";

const MASK: char = '*';

/* ------------------------------------------------------------------ */
/* types                                                               */
/* ------------------------------------------------------------------ */

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Finding {
    pub category: String,
    pub start: usize,
    pub end: usize,
    pub masked: String,
    pub valid: bool,
    pub length: usize,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CategoryCount {
    pub category: String,
    pub count: u64,
    pub weight: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Scan {
    pub chars: usize,
    pub findings: Vec<Finding>,
    pub by_category: Vec<CategoryCount>,
    pub risk: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Redact {
    #[serde(flatten)]
    pub scan: Scan,
    pub masked_text: String,
    pub passes: u32,
    pub residual: usize,
    pub masked_chars: usize,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Verdict {
    pub status: String,
    pub score: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Report {
    pub doc_kind: String,
    pub policy: String,
    pub scan: Scan,
    pub redact: Redact,
    pub verdict: Verdict,
}

#[derive(Debug)]
pub enum GarimError {
    InvalidInput(String),
    TooLarge(usize),
}

impl core::fmt::Display for GarimError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        match self {
            GarimError::InvalidInput(s) => write!(f, "invalid_input: {s}"),
            GarimError::TooLarge(n) => write!(f, "too_large: {n} chars (limit {MAX_CHARS})"),
        }
    }
}

/* ------------------------------------------------------------------ */
/* tokenizer                                                           */
/* ------------------------------------------------------------------ */

#[derive(Clone, Debug)]
pub struct Token {
    pub text: String,
    pub start: usize,
    pub end: usize,
    pub line: usize,
}

fn is_token_char(c: char) -> bool {
    match c {
        ' ' | '\t' | '\n' | '\r' | ':' | ';' | ',' | '(' | ')' | '[' | ']' | '{' | '}' | '<'
        | '>' | '"' | '\'' | '`' | '|' | '/' | '\\' | '*' | '=' | '~' | '^' | '&' | '!' | '?'
        | '…' | '·' | '•' | '「' | '」' | '『' | '』' | '“' | '”' | '‘' | '’' => false,
        '-' | '_' | '.' | '@' | '+' | '#' | '%' => true,
        c if c.is_ascii_alphanumeric() => true,
        c if ('\u{AC00}'..='\u{D7A3}').contains(&c) => true,
        c if ('\u{3131}'..='\u{318E}').contains(&c) => true,
        _ => false,
    }
}

pub fn tokenize(chars: &[char]) -> Vec<Token> {
    let mut tokens = Vec::new();
    let mut line = 0usize;
    let mut i = 0usize;
    while i < chars.len() {
        if chars[i] == '\n' {
            line += 1;
            i += 1;
            continue;
        }
        if !is_token_char(chars[i]) {
            i += 1;
            continue;
        }
        let start = i;
        while i < chars.len() && is_token_char(chars[i]) && chars[i] != '\n' {
            i += 1;
        }
        let text: String = chars[start..i].iter().collect();
        tokens.push(Token { text, start, end: i, line });
    }
    tokens
}

/* ------------------------------------------------------------------ */
/* validators                                                          */
/* ------------------------------------------------------------------ */

pub fn digits_of(s: &str) -> String {
    s.chars().filter(|c| c.is_ascii_digit()).collect()
}

pub fn luhn(digits: &str) -> bool {
    let bytes = digits.as_bytes();
    if bytes.len() < 13 {
        return false;
    }
    let mut sum = 0u32;
    let mut double = false;
    for i in (0..bytes.len()).rev() {
        let mut d = (bytes[i] as char).to_digit(10).unwrap_or(99);
        if d > 9 {
            return false;
        }
        if double {
            d *= 2;
            if d > 9 {
                d -= 9;
            }
        }
        sum += d;
        double = !double;
    }
    sum % 10 == 0
}

pub fn rrn_checksum(digits: &str) -> bool {
    let d: Vec<u32> = digits.chars().filter_map(|c| c.to_digit(10)).collect();
    if d.len() != 13 {
        return false;
    }
    let w = [2u32, 3, 4, 5, 6, 7, 8, 9, 2, 3, 4, 5];
    let mut sum = 0u32;
    for i in 0..12 {
        sum += d[i] * w[i];
    }
    let check = (11 - (sum % 11)) % 10;
    check == d[12]
}

pub fn bizno_checksum(digits: &str) -> bool {
    let d: Vec<u32> = digits.chars().filter_map(|c| c.to_digit(10)).collect();
    if d.len() != 10 {
        return false;
    }
    let w = [1u32, 3, 7, 1, 3, 7, 1, 3, 5];
    let mut sum = 0u32;
    for i in 0..9 {
        sum += d[i] * w[i];
    }
    sum += (d[8] * 5) / 10;
    let check = (10 - (sum % 10)) % 10;
    check == d[9]
}

fn valid_yymmdd(s: &str) -> bool {
    if s.len() != 6 || !s.is_ascii() {
        return false;
    }
    let mm: u32 = s[2..4].parse().unwrap_or(0);
    let dd: u32 = s[4..6].parse().unwrap_or(0);
    (1..=12).contains(&mm) && (1..=31).contains(&dd)
}

/* ------------------------------------------------------------------ */
/* masking                                                             */
/* ------------------------------------------------------------------ */

fn digit_positions(token: &str) -> Vec<usize> {
    token
        .chars()
        .enumerate()
        .filter(|(_, c)| c.is_ascii_digit())
        .map(|(i, _)| i)
        .collect()
}

fn mask_middle_digits(token: &str, prefix: usize, suffix: usize) -> String {
    let positions = digit_positions(token);
    let mut out: Vec<char> = token.chars().collect();
    let total = positions.len();
    for (k, pos) in positions.iter().enumerate() {
        if k < prefix || k + suffix >= total {
            continue;
        }
        out[*pos] = MASK;
    }
    out.into_iter().collect()
}

fn keep_last_digits(token: &str, keep: usize) -> String {
    mask_middle_digits(token, 0, keep)
}

fn mask_email(token: &str) -> String {
    let mut chars = token.chars();
    let at = match token.find('@') {
        Some(at) if at > 0 => at,
        _ => return token.to_string(),
    };
    let local: String = token[..at].to_string();
    let domain = &token[at + 1..];
    let labels: Vec<&str> = domain.split('.').collect();
    let tld = if labels.len() >= 3 {
        format!(".{}", labels[labels.len() - 2..].join("."))
    } else if labels.len() == 2 {
        format!(".{}", labels[1])
    } else {
        String::new()
    };
    let _ = chars.next();
    let local_head: String = local.chars().take(1).collect();
    let host_head: String = labels[0].chars().take(1).collect();
    format!("{local_head}***@{host_head}***{tld}")
}

fn mask_rrn(token: &str) -> String {
    let mut out: Vec<char> = token.chars().collect();
    for c in out.iter_mut().skip(8) {
        if *c != '-' {
            *c = MASK;
        }
    }
    out.into_iter().collect()
}

fn mask_vehicle(token: &str) -> String {
    let mut out: Vec<char> = token.chars().collect();
    let mut masked = 0;
    for i in (0..out.len()).rev() {
        if masked >= 4 {
            break;
        }
        if out[i].is_ascii_digit() {
            out[i] = MASK;
            masked += 1;
        }
    }
    out.into_iter().collect()
}

fn mask_passport(token: &str) -> String {
    let mut out: Vec<char> = token.chars().collect();
    let len = out.len();
    for i in 1..len.saturating_sub(2) {
        out[i] = MASK;
    }
    out.into_iter().collect()
}

fn mask_driver(token: &str) -> String {
    let groups: Vec<&str> = token.split('-').collect();
    if groups.len() == 4 {
        format!("{}-**-******-{}", groups[0], groups[3])
    } else {
        keep_last_digits(token, 0)
    }
}

const ADMIN1_SUFFIX: [&str; 5] = ["특별시", "광역시", "특별자치시", "특별자치도", "도"];

fn mask_address(addr: &str, policy: &str) -> String {
    let words: Vec<&str> = addr.split_whitespace().collect();
    if words.is_empty() {
        return "***".to_string();
    }
    let first = words[0];
    let top_level = if ADMIN1_SUFFIX.iter().any(|s| first.ends_with(s)) {
        first.to_string()
    } else {
        first.chars().take(2).collect()
    };
    if policy == "strict" {
        return format!("{top_level} ***");
    }
    if words.len() >= 2 && (words[1].ends_with('구') || words[1].ends_with('군') || words[1].ends_with('시')) {
        return format!("{top_level} {} ***", words[1]);
    }
    format!("{top_level} ***")
}

/* ------------------------------------------------------------------ */
/* matchers                                                            */
/* ------------------------------------------------------------------ */

struct Matched {
    category: &'static str,
    masked: String,
    valid: bool,
}

fn all_digits_or_dash(s: &str) -> bool {
    s.chars().all(|c| c.is_ascii_digit() || c == '-')
}

fn strict_digit_groups(s: &str, lens: &[usize]) -> bool {
    if !s.is_ascii() {
        return false;
    }
    let groups: Vec<&str> = s.split('-').collect();
    if groups.len() != lens.len() {
        return false;
    }
    for (g, want) in groups.iter().zip(lens.iter()) {
        if g.len() != *want || !g.chars().all(|c| c.is_ascii_digit()) {
            return false;
        }
    }
    true
}

fn is_phone(digits: &str) -> bool {
    let n = digits.len();
    let b = digits.as_bytes();
    if (10..=11).contains(&n) && digits.starts_with("01") && b"016789".contains(&b[2]) {
        return true;
    }
    if (9..=10).contains(&n) && digits.starts_with("02") {
        return true;
    }
    if (9..=10).contains(&n) && b[0] == b'0' && (b'3'..=b'6').contains(&b[1]) {
        return true;
    }
    if (10..=11).contains(&n) && digits.starts_with("070") {
        return true;
    }
    if n == 8 && b[0] == b'1' && (b'5'..=b'8').contains(&b[1]) {
        return true;
    }
    false
}

fn is_vehicle(s: &str) -> bool {
    let chars: Vec<char> = s.chars().collect();
    if chars.len() != 7 && chars.len() != 8 {
        return false;
    }
    let head = chars.len() - 5;
    if !chars[..head].iter().all(|c| c.is_ascii_digit()) {
        return false;
    }
    let hangul = chars[head];
    if !(('\u{AC00}'..='\u{D7A3}').contains(&hangul)) {
        return false;
    }
    chars[head + 1..].iter().all(|c| c.is_ascii_digit())
}

fn match_token(token: &str, policy: &str) -> Option<Matched> {
    let char_len = token.chars().count();
    if char_len < 4 {
        return None;
    }

    if token.contains('@') {
        let at = token.find('@')?;
        let local = &token[..at];
        let domain = &token[at + 1..];
        if at > 0
            && !local.is_empty()
            && domain.contains('.')
            && !domain.starts_with('.')
            && !domain.ends_with('.')
            && domain.chars().count() >= 3
        {
            return Some(Matched { category: "email", masked: mask_email(token), valid: true });
        }
        return None;
    }

    let digits = digits_of(token);
    if digits.is_empty() {
        return None;
    }

    // 주민등록번호 / 외국인등록번호
    if strict_digit_groups(token, &[6, 7]) {
        return Some(Matched {
            category: "rrn",
            masked: mask_rrn(token),
            valid: valid_yymmdd(&digits[..6]) && rrn_checksum(&digits),
        });
    }

    // 운전면허번호
    if strict_digit_groups(token, &[2, 2, 6, 2]) {
        return Some(Matched { category: "driver", masked: mask_driver(token), valid: true });
    }

    // 여권번호
    if token.is_ascii() {
        let chars: Vec<char> = token.chars().collect();
        let mut idx = 0;
        while idx < chars.len() && idx < 2 && chars[idx].is_ascii_alphabetic() {
            idx += 1;
        }
        let tail = &chars[idx..];
        if idx >= 1 && (tail.len() == 7 || tail.len() == 8) && tail.iter().all(|c| c.is_ascii_digit()) {
            return Some(Matched { category: "passport", masked: mask_passport(token), valid: true });
        }
    }

    // 사업자등록번호
    if strict_digit_groups(token, &[3, 2, 5]) {
        return Some(Matched {
            category: "bizno",
            masked: format!("{}-**-*****", &token[..3]),
            valid: bizno_checksum(&digits),
        });
    }

    // 카드번호
    if all_digits_or_dash(token)
        && (14..=19).contains(&digits.len())
        && token.contains('-')
        && luhn(&digits)
    {
        return Some(Matched { category: "card", masked: keep_last_digits(token, 4), valid: true });
    }

    // 전화번호
    if all_digits_or_dash(token) && (8..=11).contains(&digits.len()) && is_phone(&digits) {
        return Some(Matched { category: "phone", masked: mask_middle_digits(token, 3, 4), valid: true });
    }

    // 차량번호
    if is_vehicle(token) {
        return Some(Matched { category: "vehicle", masked: mask_vehicle(token), valid: true });
    }

    // 계좌번호
    if all_digits_or_dash(token) && token.contains('-') && (10..=16).contains(&digits.len()) {
        let groups: Vec<&str> = token.split('-').filter(|g| !g.is_empty()).collect();
        if groups.len() >= 2 && groups.iter().all(|g| g.chars().all(|c| c.is_ascii_digit())) {
            return Some(Matched { category: "account", masked: keep_last_digits(token, 4), valid: false });
        }
    }

    let _ = policy;
    None
}

/* ------------------------------------------------------------------ */
/* addresses                                                           */
/* ------------------------------------------------------------------ */

const ADMIN1: [&str; 17] = [
    "서울", "부산", "대구", "인천", "광주", "대전", "울산", "세종", "경기", "강원", "충북", "충남",
    "전북", "전남", "경북", "경남", "제주",
];

fn is_admin1(t: &str) -> bool {
    for a in ADMIN1 {
        if t.starts_with(a) && ADMIN1_SUFFIX.iter().any(|s| t.ends_with(s)) {
            return true;
        }
        if t == a {
            return true;
        }
    }
    false
}

fn is_admin2(t: &str) -> bool {
    t.chars().count() >= 2 && (t.ends_with('구') || t.ends_with('군') || t.ends_with('시'))
}

fn is_detail(t: &str) -> bool {
    if t.chars().count() < 2 {
        return false;
    }
    // A token that starts with a digit is only a number (번지/호), never a road
    // name — this keeps "12가****" from being read as a 동/가 suffix.
    if t.chars().next().map(|c| c.is_ascii_digit()).unwrap_or(false) {
        let mut parts = t.split('-');
        let mut any = false;
        let mut ok = true;
        for p in parts.by_ref() {
            any = true;
            if p.is_empty() || !p.chars().all(|c| c.is_ascii_digit()) {
                ok = false;
            }
        }
        return any && ok;
    }
    for suf in ["로", "길", "동", "읍", "면", "가"] {
        if t.ends_with(suf) {
            return true;
        }
    }
    false
}

fn find_addresses(chars: &[char], tokens: &[Token], policy: &str, claimed: &mut Vec<(usize, usize)>) -> Vec<Finding> {
    let mut out = Vec::new();
    // Group by line, preserving line order.
    let mut lines: Vec<(usize, Vec<usize>)> = Vec::new();
    for (idx, t) in tokens.iter().enumerate() {
        match lines.last_mut() {
            Some((line, v)) if *line == t.line => v.push(idx),
            _ => lines.push((t.line, alloc::vec![idx])),
        }
    }
    for (_line, ids) in lines {
        let n = ids.len();
        let mut i = 0usize;
        while i < n {
            let tok = &tokens[ids[i]];
            if !is_admin1(&tok.text) {
                i += 1;
                continue;
            }
            let mut j = i + 1;
            let mut admin2 = 0;
            while j < n && admin2 < 2 && is_admin2(&tokens[ids[j]].text) {
                admin2 += 1;
                j += 1;
            }
            if admin2 >= 1 && j < n && is_detail(&tokens[ids[j]].text) {
                let mut end = tokens[ids[j]].end;
                let mut k = j + 1;
                while k < n && is_detail(&tokens[ids[k]].text) {
                    end = tokens[ids[k]].end;
                    k += 1;
                }
                let start = tok.start;
                if !claimed.iter().any(|(s, e)| start < *e && end > *s) {
                    let raw: String = chars[start..end].iter().collect();
                    out.push(Finding {
                        category: "address".to_string(),
                        start,
                        end,
                        masked: mask_address(&raw, policy),
                        valid: true,
                        length: end - start,
                    });
                    claimed.push((start, end));
                }
                i = j;
                continue;
            }
            i += 1;
        }
    }
    out
}

/* ------------------------------------------------------------------ */
/* names                                                               */
/* ------------------------------------------------------------------ */

const NAME_LABELS: [&str; 10] = [
    "성명", "이름", "수신인", "담당자", "대표자", "근로자", "신청인", "예금주", "성함", "고객명",
];
const NAME_HEADER: [&str; 8] = ["고객명", "성명", "이름", "담당자", "수신인", "예금주", "대표자", "성함"];

fn is_hangul_name(s: &str) -> bool {
    let chars: Vec<char> = s.chars().collect();
    if chars.len() < 2 || chars.len() > 10 {
        return false;
    }
    chars.iter().all(|c| ('\u{AC00}'..='\u{D7A3}').contains(c))
}

fn mask_name(s: &str) -> String {
    let chars: Vec<char> = s.chars().collect();
    let mut out = String::new();
    if let Some(first) = chars.first() {
        out.push(*first);
    }
    for _ in 1..chars.len().max(2) {
        out.push(MASK);
    }
    out
}

/// Names are taken only where the document itself says it is a name: after a
/// label (성명:, 담당자:) or in a table whose header names the column.
fn find_names(chars: &[char], tokens: &[Token], claimed: &mut Vec<(usize, usize)>) -> Vec<Finding> {
    let mut out: Vec<Finding> = Vec::new();

    // 1) table pass
    let mut line_spans: Vec<(usize, usize)> = Vec::new();
    {
        let mut s = 0usize;
        for (i, c) in chars.iter().enumerate() {
            if *c == '\n' {
                line_spans.push((s, i));
                s = i + 1;
            }
        }
        line_spans.push((s, chars.len()));
    }

    let mut header_cols: Vec<(usize, usize)> = Vec::new();
    for (ls, le) in line_spans {
        let raw = &chars[ls..le];
        let commas: Vec<usize> = raw.iter().enumerate().filter(|(_, c)| **c == ',').map(|(i, _)| i).collect();
        if commas.is_empty() {
            continue;
        }
        let mut cells: Vec<(usize, usize)> = Vec::new();
        let mut cs = 0usize;
        for c in &commas {
            cells.push((cs, *c));
            cs = c + 1;
        }
        cells.push((cs, raw.len()));

        let has_digit = raw.iter().any(|c| c.is_ascii_digit()) || raw.contains(&'@');
        let mut header: Option<usize> = None;
        for (idx, (a, b)) in cells.iter().enumerate() {
            let t: String = raw[*a..*b].iter().collect();
            let t = t.trim();
            if NAME_HEADER.contains(&t) {
                header = Some(idx);
                break;
            }
        }
        if let Some(h) = header {
            if !has_digit {
                match header_cols.iter_mut().find(|(n, _)| *n == commas.len()) {
                    Some(row) => row.1 = h,
                    None => header_cols.push((commas.len(), h)),
                }
                continue;
            }
        }
        let col = header_cols.iter().find(|(n, _)| *n == commas.len()).map(|(_, c)| *c);
        let col = match col {
            Some(c) if c < cells.len() => c,
            _ => continue,
        };
        let (mut a, mut b) = cells[col];
        while a < b && (raw[a] == ' ' || raw[a] == '\t') {
            a += 1;
        }
        while b > a && (raw[b - 1] == ' ' || raw[b - 1] == '\t') {
            b -= 1;
        }
        let text: String = raw[a..b].iter().collect();
        let (start, end) = (ls + a, ls + b);
        if is_hangul_name(&text) && !claimed.iter().any(|(s, e)| start < *e && end > *s) {
            out.push(Finding {
                category: "name".to_string(),
                start,
                end,
                masked: mask_name(&text),
                valid: true,
                length: text.chars().count(),
            });
            claimed.push((start, end));
        }
    }

    // 2) label pass — 성명: 홍길동 (a gap of space/colon, never a comma)
    for i in 0..tokens.len() {
        let label = &tokens[i];
        if !NAME_LABELS.contains(&label.text.as_str()) {
            continue;
        }
        let next = match tokens.get(i + 1) {
            Some(t) if t.line == label.line => t,
            _ => continue,
        };
        let gap: String = chars[label.end..next.start].iter().collect();
        let gap_len = gap.chars().count();
        if gap_len == 0 || gap_len > 3 {
            continue;
        }
        if !gap.chars().all(|c| c == ' ' || c == ':' || c == '\t' || c == '：') {
            continue;
        }
        let text = next.text.clone();
        if is_hangul_name(&text) && !claimed.iter().any(|(s, e)| next.start < *e && next.end > *s) {
            out.push(Finding {
                category: "name".to_string(),
                start: next.start,
                end: next.end,
                masked: mask_name(&text),
                valid: true,
                length: text.chars().count(),
            });
            claimed.push((next.start, next.end));
        }
    }

    out
}

/* ------------------------------------------------------------------ */
/* scan / mask / agent                                                 */
/* ------------------------------------------------------------------ */

pub fn risk_weight(category: &str) -> u64 {
    match category {
        "rrn" => 40,
        "passport" => 28,
        "driver" => 24,
        "card" => 24,
        "account" => 16,
        "name" => 10,
        "bizno" => 8,
        "phone" => 8,
        "email" => 6,
        "vehicle" => 6,
        "address" => 4,
        _ => 0,
    }
}

pub fn scan(text: &str, policy: &str) -> Result<Scan, GarimError> {
    let chars: Vec<char> = text.chars().collect();
    if chars.len() > MAX_CHARS {
        return Err(GarimError::TooLarge(chars.len()));
    }
    let tokens = tokenize(&chars);
    let mut findings: Vec<Finding> = Vec::new();
    let mut claimed: Vec<(usize, usize)> = Vec::new();

    for token in &tokens {
        if let Some(m) = match_token(&token.text, policy) {
            if claimed.iter().any(|(s, e)| token.start < *e && token.end > *s) {
                continue;
            }
            findings.push(Finding {
                category: m.category.to_string(),
                start: token.start,
                end: token.end,
                masked: m.masked,
                valid: m.valid,
                length: token.text.chars().count(),
            });
            claimed.push((token.start, token.end));
        }
    }

    findings.extend(find_addresses(&chars, &tokens, policy, &mut claimed));
    findings.extend(find_names(&chars, &tokens, &mut claimed));
    findings.sort_by(|a, b| a.start.cmp(&b.start).then(a.end.cmp(&b.end)));

    // Preserve first-seen order, then stable sort — same as the TS Map + sort.
    let mut counts: Vec<CategoryCount> = Vec::new();
    for f in &findings {
        if let Some(row) = counts.iter_mut().find(|c| c.category == f.category) {
            row.count += 1;
        } else {
            counts.push(CategoryCount {
                category: f.category.clone(),
                count: 1,
                weight: risk_weight(&f.category),
            });
        }
    }
    counts.sort_by(|a, b| {
        let la = b.weight * b.count;
        let ra = a.weight * a.count;
        la.cmp(&ra).then(b.count.cmp(&a.count))
    });

    let risk = risk_of(&counts);
    Ok(Scan { chars: chars.len(), findings, by_category: counts, risk: risk.to_string() })
}

fn risk_of(by: &[CategoryCount]) -> &'static str {
    if by.is_empty() {
        return "none";
    }
    if by.iter().any(|c| c.category == "rrn" || c.category == "passport" || c.category == "driver") {
        return "critical";
    }
    if by.iter().any(|c| c.category == "card" || c.category == "account") {
        return "high";
    }
    if by.iter().any(|c| c.category == "phone" || c.category == "email" || c.category == "bizno") {
        return "medium";
    }
    if by.iter().any(|c| c.category == "name") {
        return "medium";
    }
    "low"
}

pub fn apply_masks(text: &str, findings: &[Finding]) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut sorted: Vec<&Finding> = findings.iter().collect();
    sorted.sort_by(|a, b| a.start.cmp(&b.start));
    let mut out = String::with_capacity(text.len());
    let mut cursor = 0usize;
    for f in sorted {
        if f.start < cursor {
            continue;
        }
        for c in &chars[cursor..f.start] {
            out.push(*c);
        }
        out.push_str(&f.masked);
        cursor = f.end;
    }
    for c in &chars[cursor..] {
        out.push(*c);
    }
    out
}

const KIND_KEYWORDS: [(&str, &[&str]); 6] = [
    ("payroll", &["급여", "급여명세", "실수령", "4대보험", "소득세", "원천징수"]),
    ("contract", &["계약", "갑", "을", "계약서", "체결", "당사자"]),
    ("invoice", &["세금계산서", "공급가액", "부가세", "청구서", "결제금액", "입금"]),
    ("csv", &["고객명", "연락처", "주소", "이메일", "주문번호", "회원번호"]),
    ("message", &["카톡", "문자", "발신", "수신", "안내드립니다", "연락주세요"]),
    ("resume", &["이력서", "경력", "학력", "자격증", "지원동기"]),
];

pub fn classify_doc(text: &str) -> &'static str {
    let lower = text.to_lowercase();
    let commas = text.matches(',').count();
    let mut best = "unknown";
    let mut best_score = 0;
    for (kind, words) in KIND_KEYWORDS {
        let mut s = 0;
        for w in words {
            if lower.contains(&w.to_lowercase()) {
                s += 1;
            }
        }
        // CSV needs actual columns, not one sentence that mentions 연락처.
        if kind == "csv" && commas < 2 {
            s = 0;
        }
        if s > best_score {
            best_score = s;
            best = kind;
        }
    }
    if best_score >= 1 {
        return best;
    }
    let newlines = text.matches('\n').count();
    if commas > newlines && newlines >= 1 {
        return "csv";
    }
    "unknown"
}

fn score_of(findings: &[Finding]) -> u64 {
    let mut s = 0u64;
    for f in findings {
        s += risk_weight(&f.category);
    }
    s.min(100)
}

pub fn run(text: &str, policy: &str) -> Result<Report, GarimError> {
    if text.chars().count() > MAX_CHARS {
        return Err(GarimError::TooLarge(text.chars().count()));
    }
    let doc_kind = classify_doc(text).to_string();
    let first = scan(text, policy)?;
    let original = first.clone();

    let mut current = text.to_string();
    let mut findings = first.findings.clone();
    let mut passes = 0u32;
    let mut residual = findings.len();
    let max_passes = 3u32;

    while passes < max_passes {
        passes += 1;
        current = apply_masks(&current, &findings);
        let re = scan(&current, policy)?;
        residual = re.findings.len();
        findings = re.findings.clone();
        if residual == 0 {
            break;
        }
        findings = findings
            .into_iter()
            .map(|f| {
                let len = f.end.saturating_sub(f.start).max(3);
                Finding { masked: core::iter::repeat(MASK).take(len).collect(), ..f }
            })
            .collect();
    }

    let score = score_of(&original.findings);
    let status = if original.findings.is_empty() {
        "safe"
    } else if residual > 0 {
        "blocked"
    } else {
        "masked"
    };

    let masked_chars = current.chars().count();
    Ok(Report {
        doc_kind,
        policy: policy.to_string(),
        scan: original,
        redact: Redact {
            scan: Scan { chars: text.chars().count(), findings: first.findings, by_category: first.by_category, risk: first.risk },
            masked_text: current,
            passes,
            residual,
            masked_chars,
        },
        verdict: Verdict { status: status.to_string(), score },
    })
}

/// Log-safe one-liner. Never contains a raw value.
pub fn audit_summary(report: &Report) -> String {
    let cats: Vec<String> = report
        .scan
        .by_category
        .iter()
        .map(|c| format!("{}={}", c.category, c.count))
        .collect();
    format!(
        "kind={} policy={} findings={} residual={} passes={} score={} cats=[{}]",
        report.doc_kind,
        report.policy,
        report.scan.findings.len(),
        report.redact.residual,
        report.redact.passes,
        report.verdict.score,
        cats.join(",")
    )
}

/* ------------------------------------------------------------------ */
/* stats rows                                                          */
/* ------------------------------------------------------------------ */

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Stats {
    pub docs: u64,
    pub findings: u64,
    pub chars: u64,
    pub masked_chars: u64,
    pub blocked: u64,
    pub last_ts: u64,
    pub kinds: Vec<(String, u64)>,
}

impl Stats {
    pub fn add(&mut self, report: &Report, ts: u64) {
        self.docs += 1;
        self.findings += report.scan.findings.len() as u64;
        self.chars += report.scan.chars as u64;
        self.masked_chars += report.redact.masked_chars as u64;
        if report.verdict.status == "blocked" {
            self.blocked += 1;
        }
        self.last_ts = ts;
        if let Some(row) = self.kinds.iter_mut().find(|(k, _)| *k == report.doc_kind) {
            row.1 += 1;
        } else {
            self.kinds.push((report.doc_kind.clone(), 1));
        }
    }
}

pub fn parse_stats(bytes: Option<&[u8]>) -> Stats {
    match bytes {
        Some(b) => serde_json::from_slice(b).unwrap_or_default(),
        None => Stats::default(),
    }
}
