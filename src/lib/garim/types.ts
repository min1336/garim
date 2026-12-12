/**
 * Garim (가림) — shared types.
 *
 * These types are the contract between three implementations:
 *   1. the TypeScript engine (local / preview mode, CLI, tests)
 *   2. the Rust TEE contract (`tee/contract/src/logic.rs`)
 *   3. the web UI and the API responses
 *
 * JSON field names are snake_case on purpose: they cross the T3N contract
 * boundary verbatim, so the Rust side stays a one-to-one mirror.
 */

export type Category =
  | "rrn" // 주민등록번호 / 외국인등록번호
  | "card" // 신용·체크카드 번호
  | "phone" // 휴대폰·유선·대표번호
  | "email"
  | "bizno" // 사업자등록번호
  | "account" // 계좌번호
  | "passport" // 여권번호
  | "driver" // 운전면허번호
  | "vehicle" // 차량번호
  | "name" // 성명 (라벨 또는 표의 이름 열이 있을 때만)
  | "address"; // 주소

export type Policy = "strict" | "standard";

export type DocKind =
  | "contract"
  | "payroll"
  | "invoice"
  | "csv"
  | "message"
  | "resume"
  | "unknown";

export interface Finding {
  category: Category;
  /** Byte-agnostic character offsets into the ORIGINAL text (UTF-16 code units). */
  start: number;
  end: number;
  /** The masked form of this occurrence. Never contains the raw value. */
  masked: string;
  /** Structural validity of the identifier (checksum / date / Luhn). */
  valid: boolean;
  /** How many digits/characters the original spanned — safe, non-identifying. */
  length: number;
}

export interface CategorySummary {
  category: Category;
  count: number;
  /** Risk weight per occurrence for the verdict (see RISK_WEIGHTS). */
  weight: number;
}

export interface ScanResult {
  /** Total characters examined. */
  chars: number;
  findings: Finding[];
  by_category: CategorySummary[];
  /** Highest legal exposure among the categories found. */
  risk: "none" | "low" | "medium" | "high" | "critical";
}

export interface RedactResult extends ScanResult {
  /** The safe text with every finding masked. */
  masked_text: string;
  /** Verification passes the agent needed (1 = clean on the first pass). */
  passes: number;
  /** Findings still detectable in the masked text (must be 0). */
  residual: number;
  /** Masked-text character count, for the "did it stay readable" check. */
  masked_chars: number;
}

export interface Verdict {
  /** "safe" = nothing to hide, "masked" = masked copy is safe to share, "blocked" = do not share. */
  status: "safe" | "masked" | "blocked";
  headline: string;
  reason: string;
  /** 0-100. Higher = more sensitive material in the document. */
  score: number;
}

export interface AgentReport {
  doc_kind: DocKind;
  policy: Policy;
  scan: ScanResult;
  redact: RedactResult;
  verdict: Verdict;
  /** Human-readable notes the agent produced while working (no PII). */
  steps: string[];
}

export const RISK_WEIGHTS: Record<Category, number> = {
  rrn: 40,
  passport: 28,
  driver: 24,
  card: 24,
  account: 16,
  name: 10,
  bizno: 8,
  phone: 8,
  email: 6,
  vehicle: 6,
  address: 4,
};

export const CATEGORY_LABELS: Record<Category, string> = {
  rrn: "주민등록번호",
  passport: "여권번호",
  driver: "운전면허번호",
  card: "카드번호",
  account: "계좌번호",
  name: "성명",
  bizno: "사업자등록번호",
  phone: "전화번호",
  email: "이메일",
  vehicle: "차량번호",
  address: "주소",
};

/** Categories that Korean PIPA treats as 고유식별정보 (separate legal basis required). */
export const UNIQUE_ID_CATEGORIES: Category[] = ["rrn", "passport", "driver"];
