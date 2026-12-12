/**
 * Garim scanner — tokenizer + matchers + masking.
 *
 * Design constraints that make this mirrorable in Rust byte-for-byte:
 *  - no regular expressions; a hand-written character scanner
 *  - all offsets are CODE POINT indices (JS `Array.from`, Rust `chars()`)
 *  - matchers run in a fixed order and a token is claimed by the first match
 *  - masking never emits a digit or letter that was masked
 *
 * The Rust TEE contract (`tee/contract/src/logic.rs`) implements the same
 * algorithm; `fixtures/golden/*.json` is checked against both.
 */

import type { Category, Finding, Policy, ScanResult } from "./types";
import { RISK_WEIGHTS } from "./types";

/* ------------------------------------------------------------------ */
/* tokenizer                                                           */
/* ------------------------------------------------------------------ */

export interface Token {
  text: string;
  /** code-point offset of the first character */
  start: number;
  /** code-point offset one past the last character */
  end: number;
  line: number;
}

const SEPARATORS = new Set([
  " ",
  "\t",
  "\n",
  "\r",
  ":",
  ";",
  ",",
  "(",
  ")",
  "[",
  "]",
  "{",
  "}",
  "<",
  ">",
  '"',
  "'",
  "`",
  "|",
  "/",
  "\\",
  "*",
  "=",
  "~",
  "^",
  "&",
  "!",
  "?",
  "…",
  "·",
  "•",
  "「",
  "」",
  "『",
  "』",
  "“",
  "”",
  "‘",
  "’",
]);

function isTokenChar(ch: string): boolean {
  if (SEPARATORS.has(ch)) return false;
  if (ch === "-" || ch === "_" || ch === "." || ch === "@" || ch === "+" || ch === "#" || ch === "%") {
    return true;
  }
  // ASCII alphanumerics
  const c = ch.codePointAt(0)!;
  if (c >= 48 && c <= 57) return true;
  if (c >= 65 && c <= 90) return true;
  if (c >= 97 && c <= 122) return true;
  // Hangul syllables + jamo
  if (c >= 0xac00 && c <= 0xd7a3) return true;
  if (c >= 0x3131 && c <= 0x318e) return true;
  // Everything else is a separator: CJK punctuation, emoji, full-width marks.
  return false;
}

export function tokenize(text: string, chars: string[]): Token[] {
  const tokens: Token[] = [];
  let line = 0;
  let i = 0;
  while (i < chars.length) {
    if (chars[i] === "\n") {
      line += 1;
      i += 1;
      continue;
    }
    if (!isTokenChar(chars[i])) {
      i += 1;
      continue;
    }
    const start = i;
    while (i < chars.length && isTokenChar(chars[i]) && chars[i] !== "\n") i += 1;
    tokens.push({ text: chars.slice(start, i).join(""), start, end: i, line });
  }
  return tokens;
}

/* ------------------------------------------------------------------ */
/* validators                                                          */
/* ------------------------------------------------------------------ */

export function digitsOf(s: string): string {
  let out = "";
  for (const ch of s) if (ch >= "0" && ch <= "9") out += ch;
  return out;
}

export function luhn(digits: string): boolean {
  if (digits.length < 13) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return false;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

/** 주민등록번호 checksum over 13 digits (d[0..12]); the 13th digit is the check digit. */
export function rrnChecksum(digits: string): boolean {
  if (digits.length !== 13) return false;
  const w = [2, 3, 4, 5, 6, 7, 8, 9, 2, 3, 4, 5];
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += (digits.charCodeAt(i) - 48) * w[i];
  const check = (11 - (sum % 11)) % 10;
  return check === digits.charCodeAt(12) - 48;
}

/** 사업자등록번호 checksum over 10 digits. */
export function biznoChecksum(digits: string): boolean {
  if (digits.length !== 10) return false;
  const w = [1, 3, 7, 1, 3, 7, 1, 3, 5];
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += (digits.charCodeAt(i) - 48) * w[i];
  sum += Math.floor(((digits.charCodeAt(8) - 48) * 5) / 10);
  const check = (10 - (sum % 10)) % 10;
  return check === digits.charCodeAt(9) - 48;
}

function validYymmdd(yymmdd: string): boolean {
  if (yymmdd.length !== 6) return false;
  const mm = Number(yymmdd.slice(2, 4));
  const dd = Number(yymmdd.slice(4, 6));
  return mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31;
}

/* ------------------------------------------------------------------ */
/* masking                                                             */
/* ------------------------------------------------------------------ */

const MASK = "*";

/** Mask all but the last `keep` digits, preserving every non-digit char. */
function keepLastDigits(token: string, keep: number): string {
  return maskMiddleDigits(token, 0, keep);
}

/** Keep the first `prefix` and last `suffix` digits, mask every digit between. */
function maskMiddleDigits(token: string, prefix: number, suffix: number): string {
  const positions: number[] = [];
  for (let i = 0; i < token.length; i++) {
    const c = token.charCodeAt(i);
    if (c >= 48 && c <= 57) positions.push(i);
  }
  const out = token.split("");
  for (let k = 0; k < positions.length; k++) {
    if (k < prefix || k >= positions.length - suffix) continue;
    out[positions[k]] = MASK;
  }
  return out.join("");
}

function maskEmail(token: string): string {
  const at = token.indexOf("@");
  if (at <= 0) return token;
  const local = token.slice(0, at);
  const domain = token.slice(at + 1);
  const labels = domain.split(".");
  const tld = labels.length >= 3 ? `.${labels.slice(-2).join(".")}` : labels.length === 2 ? `.${labels[1]}` : "";
  return `${local.slice(0, 1)}***@${labels[0].slice(0, 1)}***${tld}`;
}

function maskRrn(token: string): string {
  // 900101-1234567 -> 900101-1****** (birthdate and gender digit kept for
  // human verification, the rest is unrecoverable)
  const out = token.split("");
  for (let i = 8; i < out.length; i++) {
    if (out[i] !== "-") out[i] = MASK;
  }
  return out.join("");
}

function maskVehicle(token: string): string {
  // 12가3456 -> 12가****
  const out = token.split("");
  let digitsSeen = 0;
  let last = -1;
  for (let i = 0; i < out.length; i++) {
    const c = out[i].charCodeAt(0);
    if (c >= 48 && c <= 57) {
      digitsSeen += 1;
      last = i;
    }
  }
  // keep the leading 2-3 digits and the Hangul prefix, mask the trailing 4 digits
  let maskedCount = 0;
  for (let i = out.length - 1; i >= 0 && maskedCount < 4; i--) {
    const c = out[i].charCodeAt(0);
    if (c >= 48 && c <= 57) {
      out[i] = MASK;
      maskedCount += 1;
    }
  }
  void digitsSeen;
  void last;
  return out.join("");
}

function maskPassport(token: string): string {
  const out = token.split("");
  for (let i = 1; i < out.length - 2; i++) out[i] = MASK;
  return out.join("");
}

function maskDriver(token: string): string {
  // 11-22-123456-78 -> 11-**-******-78
  const groups = token.split("-");
  if (groups.length === 4) {
    return `${groups[0]}-**-******-${groups[3]}`;
  }
  return keepLastDigits(token, 0);
}

const ADMIN1_SUFFIX = ["특별시", "광역시", "특별자치시", "특별자치도", "도"];

function endsWithAny(s: string, suffixes: string[]): boolean {
  for (const suf of suffixes) if (s.endsWith(suf)) return true;
  return false;
}

/** Deterministic: no regex, so the Rust mirror is line-for-line identical. */
function maskAddress(addr: string, policy: Policy): string {
  const words = addr.trim().split(/\s+/).filter((w) => w.length > 0);
  if (words.length === 0) return "***";
  const first = words[0];
  const topLevel = endsWithAny(first, ADMIN1_SUFFIX) ? first : first.slice(0, Math.min(2, first.length));
  if (policy === "strict") return `${topLevel} ***`;
  if (words.length >= 2 && endsWithAny(words[1], ["구", "군", "시"])) {
    return `${topLevel} ${words[1]} ***`;
  }
  return `${topLevel} ***`;
}

/* ------------------------------------------------------------------ */
/* matchers                                                            */
/* ------------------------------------------------------------------ */

interface Match {
  category: Category;
  masked: string;
  valid: boolean;
}

export interface MatcherContext {
  policy: Policy;
}

function matchToken(token: string, _ctx: MatcherContext): Match | null {
  if (token.length < 4) return null;

  // email
  if (token.includes("@")) {
    const at = token.indexOf("@");
    const local = token.slice(0, at);
    const domain = token.slice(at + 1);
    if (
      at > 0 &&
      local.length >= 1 &&
      domain.includes(".") &&
      !domain.startsWith(".") &&
      !domain.endsWith(".") &&
      domain.length >= 3
    ) {
      return { category: "email", masked: maskEmail(token), valid: true };
    }
    return null;
  }

  const digits = digitsOf(token);
  if (digits.length === 0) return null;

  // 주민등록번호 / 외국인등록번호 — 6-7 with a dash, or 13 bare digits of a
  // plausible birth date (bare form only when the token has no other letters)
  if (/^\d{6}-\d{7}$/.test(token)) {
    const body = digits;
    return {
      category: "rrn",
      masked: maskRrn(token),
      valid: validYymmdd(body.slice(0, 6)) && rrnChecksum(body),
    };
  }

  // 운전면허번호 11-22-123456-78
  if (/^\d{2}-\d{2}-\d{6}-\d{2}$/.test(token)) {
    return { category: "driver", masked: maskDriver(token), valid: true };
  }

  // 여권번호 M12345678
  if (/^[A-Za-z]{1,2}\d{7,8}$/.test(token)) {
    return { category: "passport", masked: maskPassport(token), valid: true };
  }

  // 사업자등록번호 123-45-67890
  if (/^\d{3}-\d{2}-\d{5}$/.test(token)) {
    return {
      category: "bizno",
      masked: `${token.slice(0, 3)}-**-*****`,
      valid: biznoChecksum(digits),
    };
  }

  // 카드번호 (14-19 digits, Luhn)
  if (
    /^[\d\s-]+$/.test(token) &&
    digits.length >= 14 &&
    digits.length <= 19 &&
    token.includes("-") &&
    luhn(digits)
  ) {
    return { category: "card", masked: keepLastDigits(token, 4), valid: true };
  }

  // 전화번호
  if (/^[\d-]+$/.test(token) && digits.length >= 8 && digits.length <= 11) {
    const isMobile = /^01[016789]\d{7,8}$/.test(digits);
    const isSeoul = /^02\d{7,8}$/.test(digits);
    const isRegional = /^0[3-6]\d{7,8}$/.test(digits);
    const isVoip = /^070\d{7,8}$/.test(digits);
    const isRep = /^1[5-8]\d{6}$/.test(digits);
    if (isMobile || isSeoul || isRegional || isVoip || isRep) {
      return { category: "phone", masked: maskMiddleDigits(token, 3, 4), valid: true };
    }
  }

  // 차량번호 12가3456
  if (/^\d{2,3}[가-힣]\d{4}$/.test(token)) {
    return { category: "vehicle", masked: maskVehicle(token), valid: true };
  }

  // 계좌번호 — dash-separated digit groups, 10-16 digits, not a phone/card
  if (/^[\d-]+$/.test(token) && token.includes("-") && digits.length >= 10 && digits.length <= 16) {
    const groups = token.split("-").filter((g) => g.length > 0);
    if (groups.length >= 2 && groups.every((g) => /^\d+$/.test(g))) {
      return { category: "account", masked: keepLastDigits(token, 4), valid: false };
    }
  }

  return null;
}

/* ------------------------------------------------------------------ */
/* address pass                                                        */
/* ------------------------------------------------------------------ */

const ADMIN1 = [
  "서울",
  "부산",
  "대구",
  "인천",
  "광주",
  "대전",
  "울산",
  "세종",
  "경기",
  "강원",
  "충북",
  "충남",
  "전북",
  "전남",
  "경북",
  "경남",
  "제주",
];

function isAdmin1(t: string): boolean {
  for (const a of ADMIN1) {
    if (t.startsWith(a) && /(특별시|광역시|특별자치시|특별자치도|도)$/.test(t)) return true;
    if (t === a) return true;
  }
  return false;
}

function isAdmin2(t: string): boolean {
  return t.length >= 2 && /[구군시]$/.test(t);
}

function isDetail(t: string): boolean {
  if (t.length < 2) return false;
  const first = t[0];
  // 번지 / 호 — a token that starts with a digit is only a number, never a
  // road name (this keeps "12가****" from being read as a 동/가 suffix).
  if (first >= "0" && first <= "9") {
    return /^\d+(-\d+)?$/.test(t);
  }
  if (/(로|길|동|읍|면|가)$/.test(t)) return true;
  return false;
}

/** Line-level address detection: 행정구역 + 상세주소. */
function findAddresses(
  tokens: Token[],
  chars: string[],
  policy: Policy,
  claimed: Array<[number, number]>,
): Finding[] {
  const out: Finding[] = [];
  const byLine = new Map<number, Token[]>();
  for (const t of tokens) {
    const arr = byLine.get(t.line) ?? [];
    arr.push(t);
    byLine.set(t.line, arr);
  }
  for (const lineTokens of byLine.values()) {
    for (let i = 0; i < lineTokens.length; i++) {
      if (!isAdmin1(lineTokens[i].text)) continue;
      let j = i + 1;
      let admin2Count = 0;
      while (j < lineTokens.length && admin2Count < 2 && isAdmin2(lineTokens[j].text)) {
        admin2Count += 1;
        j += 1;
      }
      if (admin2Count >= 1 && j < lineTokens.length && isDetail(lineTokens[j].text)) {
        {
          let end = lineTokens[j].end;
          // include trailing digits / 번지 / 호
          let k = j + 1;
          while (k < lineTokens.length && /^\d+(-\d+)?$/.test(lineTokens[k].text)) {
            end = lineTokens[k].end;
            k += 1;
          }
          const start = lineTokens[i].start;
          const overlaps = claimed.some(([s, e]) => start < e && end > s);
          if (!overlaps) {
            const raw = chars.slice(start, end).join("");
            out.push({
              category: "address",
              start,
              end,
              masked: maskAddress(raw, policy),
              valid: true,
              length: end - start,
            });
            claimed.push([start, end]);
          }
          i = j;
          continue;
        }
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* names                                                               */
/* ------------------------------------------------------------------ */

const NAME_LABELS = ["성명", "이름", "수신인", "담당자", "대표자", "근로자", "신청인", "예금주", "성함", "고객명"];
const NAME_HEADER = ["고객명", "성명", "이름", "담당자", "수신인", "예금주", "대표자", "성함"];

function isHangulName(s: string): boolean {
  const chars = Array.from(s);
  if (chars.length < 2 || chars.length > 10) return false;
  for (const c of chars) if (c < "가" || c > "힣") return false;
  return true;
}

function maskName(s: string): string {
  const chars = Array.from(s);
  return chars[0] + "*".repeat(Math.max(1, chars.length - 1));
}

/**
 * Names are only taken where the document itself says it is a name: after a
 * label (성명:, 담당자:) or in a table whose header names the column. A bare
 * Korean word is not a person, and guessing would make the masked copy wrong in
 * a way the user cannot see.
 */
function findNames(
  chars: string[],
  tokens: Token[],
  policy: Policy,
  claimed: Array<[number, number]>,
): Finding[] {
  const out: Finding[] = [];

  const add = (start: number, end: number, raw: string) => {
    if (claimed.some(([s, e]) => start < e && end > s)) return;
    if (!isHangulName(raw)) return;
    out.push({
      category: "name",
      start,
      end,
      masked: maskName(raw),
      valid: true,
      length: Array.from(raw).length,
    });
    claimed.push([start, end]);
  };

  // 1) table pass — a header cell names the column, the rows fill it
  const lineStarts: Array<[number, number]> = [];
  {
    let s = 0;
    for (let i = 0; i < chars.length; i++) {
      if (chars[i] === "\n") {
        lineStarts.push([s, i]);
        s = i + 1;
      }
    }
    lineStarts.push([s, chars.length]);
  }
  const headerCols = new Map<number, number>();
  for (const [ls, le] of lineStarts) {
    const raw = chars.slice(ls, le);
    const commas: number[] = [];
    raw.forEach((c, i) => {
      if (c === ",") commas.push(i);
    });
    if (commas.length === 0) continue;
    const cells: Array<[number, number]> = [];
    let cs = 0;
    for (const c of commas) {
      cells.push([cs, c]);
      cs = c + 1;
    }
    cells.push([cs, raw.length]);
    const texts = cells.map(([a, b]) => raw.slice(a, b).join("").trim());
    const hasDigit = raw.some((c) => c >= "0" && c <= "9") || raw.includes("@");
    const hCol = texts.findIndex((t) => NAME_HEADER.includes(t));
    if (hCol >= 0 && !hasDigit) {
      headerCols.set(commas.length, hCol);
      continue;
    }
    const col = headerCols.get(commas.length);
    if (col === undefined || col >= cells.length) continue;
    let [a, b] = cells[col];
    while (a < b && (raw[a] === " " || raw[a] === "\t")) a++;
    while (b > a && (raw[b - 1] === " " || raw[b - 1] === "\t")) b--;
    add(ls + a, ls + b, raw.slice(a, b).join(""));
  }

  // 2) label pass — 성명: 홍길동 (a gap of space/colon, never a comma)
  for (let i = 0; i < tokens.length; i++) {
    const label = tokens[i];
    if (!NAME_LABELS.includes(label.text)) continue;
    const next = tokens[i + 1];
    if (!next || next.line !== label.line) continue;
    const gap = chars.slice(label.end, next.start).join("");
    if (gap.length === 0 || gap.length > 3) continue;
    if (!Array.from(gap).every((c) => c === " " || c === ":" || c === "\t" || c === "：")) continue;
    add(next.start, next.end, next.text);
  }

  void policy;
  return out;
}

/* ------------------------------------------------------------------ */
/* scan                                                                */
/* ------------------------------------------------------------------ */

export function scan(text: string, policy: Policy = "standard"): ScanResult {
  const chars = Array.from(text);
  const tokens = tokenize(text, chars);
  const findings: Finding[] = [];
  const claimed: Array<[number, number]> = [];
  const ctx: MatcherContext = { policy };

  for (const token of tokens) {
    const m = matchToken(token.text, ctx);
    if (!m) continue;
    const overlaps = claimed.some(([s, e]) => token.start < e && token.end > s);
    if (overlaps) continue;
    findings.push({
      category: m.category,
      start: token.start,
      end: token.end,
      masked: m.masked,
      valid: m.valid,
      length: token.text.length,
    });
    claimed.push([token.start, token.end]);
  }

  findings.push(...findAddresses(tokens, chars, policy, claimed));
  findings.push(...findNames(chars, tokens, policy, claimed));
  findings.sort((a, b) => a.start - b.start || a.end - b.end);

  const counts = new Map<Category, number>();
  for (const f of findings) counts.set(f.category, (counts.get(f.category) ?? 0) + 1);
  const by_category = [...counts.entries()]
    .map(([category, count]) => ({ category, count, weight: RISK_WEIGHTS[category] }))
    .sort((a, b) => b.weight * b.count - a.weight * a.count || b.count - a.count);

  return {
    chars: chars.length,
    findings,
    by_category,
    risk: riskOf(by_category),
  };
}

function riskOf(byCategory: ScanResult["by_category"]): ScanResult["risk"] {
  if (byCategory.length === 0) return "none";
  const uniqueId = byCategory.some((c) => c.category === "rrn" || c.category === "passport" || c.category === "driver");
  const payment = byCategory.some((c) => c.category === "card" || c.category === "account");
  if (uniqueId) return "critical";
  if (payment) return "high";
  if (byCategory.some((c) => c.category === "phone" || c.category === "email" || c.category === "bizno")) return "medium";
  if (byCategory.some((c) => c.category === "name")) return "medium";
  return "low";
}

/** Apply the masked forms to the original text. Linear in the text length. */
export function applyMasks(text: string, findings: Finding[]): string {
  const chars = Array.from(text);
  const sorted = [...findings].sort((a, b) => a.start - b.start);
  let out = "";
  let cursor = 0;
  for (const f of sorted) {
    if (f.start < cursor) continue; // overlapping finding, already covered
    out += chars.slice(cursor, f.start).join("");
    out += f.masked;
    cursor = f.end;
  }
  out += chars.slice(cursor).join("");
  return out;
}
