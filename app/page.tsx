import Playground from "./playground";

const CATEGORIES: Array<[string, string, string]> = [
  ["주민등록번호 / 외국인등록번호", "900101-1234567", "900101-1******"],
  ["카드번호 (Luhn 검증)", "4111-1111-1111-1111", "****-****-****-1111"],
  ["계좌번호", "110-123-456789", "***-***-**6789"],
  ["전화번호", "010-1234-5678", "010-****-5678"],
  ["이메일", "hong@example.co.kr", "h***@e***.co.kr"],
  ["사업자등록번호 (체크섬)", "123-45-67890", "123-**-*****"],
  ["여권번호", "M12345678", "M******78"],
  ["운전면허번호", "11-22-123456-78", "11-**-******-78"],
  ["성명 (라벨·표 헤더가 있을 때만)", "홍길동", "홍**"],
  ["차량번호", "12가3456", "12가****"],
  ["주소", "서울특별시 강남구 테헤란로 152", "서울특별시 강남구 ***"],
];

export default function Home() {
  return (
    <>
      <header className="site">
        <div className="wrap header-row">
          <div className="brand">
            <span className="han">가림</span>
            <small>Garim</small>
          </div>
          <nav className="nav">
            <a href="#how">작동 방식</a>
            <a href="#why">왜 enclave</a>
            <a href="#use">CLI · MCP</a>
            <a href="#rules">탐지 규칙</a>
          </nav>
        </div>
      </header>

      <main>
        <div className="wrap hero">
          <span className="eyebrow">Terminal 3 TEE contract · Apache-2.0</span>
          <h1>
            AI에 붙여넣기 전,
            <br />
            개인정보부터 <em>가린다</em>.
          </h1>
          <p className="lede">
            주민등록번호·카드·계좌·연락처·주소를 enclave 안에서 찾아 지우고, 공유해도 되는 사본만 돌려줍니다. 원문은
            저장하지 않고, 로그에도 남기지 않습니다.
          </p>
        </div>

        <div className="wrap">
          <Playground />
          <p className="note" style={{ marginBottom: 18 }}>
            결과 패널 아래 배지가 <b>실제로 어디서 실행됐는지</b> 알려줍니다. TEE 키가 없거나 크레딧이 떨어지면 로컬
            엔진으로 떨어지고, 그 사실을 숨기지 않습니다.
          </p>

          <div className="step" style={{ marginBottom: 32 }}>
            <span className="n">위협 모델</span>
            <h4 style={{ marginTop: 6 }}>원문이 어디를 거치는지 그대로 적었습니다</h4>
            <p style={{ marginTop: 6 }}>
              웹 데모에서는 원문이 요청 본문으로 <b>이 서버의 메모리</b>를 거쳐 enclave로 들어갑니다. 서버는 원문을
              저장하지도, 로그·분석 도구로 내보내지도 않습니다. 다만 “서버조차 믿지 않겠다”면 CLI·MCP로 내 PC에서
              enclave를 직접 호출하거나 이 앱을 자체 호스팅하면 됩니다. 저장소에는 DB도, 파일 쓰기도 없습니다.
            </p>
          </div>
        </div>

        <section id="how">
          <div className="wrap">
            <h2>탐지하고, 가리고, 스스로 검증한다</h2>
            <p className="sub">
              정규식 한 줄로 끝내지 않았습니다. 항목마다 구조 검증(체크섬·Luhn·생년월일)을 하고, 마스킹한 결과를 다시
              스캔해서 남은 것이 0이 될 때까지 반복합니다.
            </p>
            <div className="grid3">
              <div className="step">
                <span className="n">01</span>
                <h4>탐지</h4>
                <p>
                  손으로 쓴 스캐너가 토큰 단위로 훑습니다. 주민번호·사업자번호는 체크섬으로, 카드는 Luhn으로, 생년월일은
                  월·일 범위로 확인합니다. 정규식 엔진에 기대지 않아 TypeScript와 Rust가 같은 답을 냅니다.
                </p>
              </div>
              <div className="step">
                <span className="n">02</span>
                <h4>가림</h4>
                <p>
                  사람이 확인해야 하는 부분은 남기고 나머지만 지웁니다. 카드는 끝 4자리, 계좌는 끝 4자리, 주민번호는
                  생년월일과 성별 한 자리. 가린 값은 되돌릴 수 없습니다.
                </p>
              </div>
              <div className="step">
                <span className="n">03</span>
                <h4>자기 검증</h4>
                <p>
                  가린 사본을 다시 스캔합니다. 남은 항목이 있으면 더 강하게 지우고 다시 확인합니다. 결과에 “잔여 0건”이
                  찍혀야만 공유용 사본으로 인정합니다.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section id="why">
          <div className="wrap">
            <h2>왜 enclave에서 도나</h2>
            <p className="sub">
              개인정보를 다루는 코드는 결국 “믿어 달라”는 말로 끝나기 쉽습니다. 가림은 그 말을 구조로 바꿨습니다.
            </p>
            <div className="grid3">
              <div className="step">
                <span className="n">구조</span>
                <h4>나갈 통로가 없다</h4>
                <p>
                  계약은 <code>tenant-context</code>, <code>logging</code>, <code>kv-store</code>만 import합니다. 외부
                  HTTP 인터페이스가 없어서, 원문을 밖으로 보내려는 코드는 애초에 로드되지 않습니다.
                </p>
              </div>
              <div className="step">
                <span className="n">응답</span>
                <h4>원문이 응답에 없다</h4>
                <p>
                  계약이 돌려주는 것은 마스킹된 사본과 항목별 건수뿐입니다. 로그에도 값 대신{" "}
                  <code>phone=1,card=1</code> 같은 요약만 남습니다.
                </p>
              </div>
              <div className="step">
                <span className="n">삭제</span>
                <h4>지울 권리를 코드로</h4>
                <p>
                  카운터는 enclave 안에 DID별로 저장되고, 본인만 <code>forget</code>으로 지울 수 있습니다. 삭제 요청도
                  감사 이벤트로 남습니다.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section id="use">
          <div className="wrap">
            <h2>터미널에서, 또는 에이전트 도구로</h2>
            <p className="sub">
              사람이 쓰는 화면과 AI 에이전트가 쓰는 도구가 같은 계약을 호출합니다. 에이전트에게는 “말하기 전에
              가려주는” 도구가 필요합니다.
            </p>
            <div className="two">
              <div>
                <div className="code">
                  <div>
                    <span className="c"># 내 키로(enclave) 검사 — 없으면 로컬로 떨어짐</span>
                  </div>
                  <div>
                    <span className="k">$</span> npx tsx cli/garim.ts doctor
                  </div>
                  <div>
                    <span className="k">$</span> npx tsx cli/garim.ts scan 계약서.txt
                  </div>
                  <div>
                    <span className="k">$</span> npx tsx cli/garim.ts redact 계약서.txt
                  </div>
                  <div>
                    <span className="k">$</span> npx tsx cli/garim.ts check ./docs/*.txt
                  </div>
                  <div>
                    <span className="c"># 개인정보가 있으면 종료코드 1 → CI/pre-commit 게이트</span>
                  </div>
                </div>
                <p className="note">한 번에 6만 자까지 enclave에서 처리하고, 넘으면 로컬로 떨어져 이유를 알려줍니다.</p>
              </div>
              <div>
                <div className="code">
                  <div>
                    <span className="c">// MCP: 에이전트가 직접 부르는 도구</span>
                  </div>
                  <div>{"{"}</div>
                  <div>{'  "mcpServers": {'}</div>
                  <div>{'    "garim": {'}</div>
                  <div>{'      "command": "npx",'}</div>
                  <div>{'      "args": ["tsx", "mcp/server.ts"]'}</div>
                  <div>{"    }"}</div>
                  <div>{"  }"}</div>
                  <div>{"}"}</div>
                  <div className="c">// tools: garim_scan, garim_redact</div>
                </div>
                <p className="note">
                  에이전트는 <code>garim_scan</code>으로 먼저 확인하고, 결과를 로그·프롬프트·외부 API에 쓰기 전에{" "}
                  <code>garim_redact</code>로 가린 사본을 받습니다.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section id="rules">
          <div className="wrap">
            <h2>무엇을 어떻게 가리나</h2>
            <p className="sub">항목별로 “남기는 것”을 정해 뒀습니다. 검증에 필요한 최소한만 남깁니다.</p>
            <div className="step" style={{ padding: 0, overflow: "hidden" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ background: "#f4f2ec", textAlign: "left" }}>
                    <th style={{ padding: "10px 14px", fontWeight: 700 }}>항목</th>
                    <th style={{ padding: "10px 14px", fontWeight: 700 }}>원본 예시</th>
                    <th style={{ padding: "10px 14px", fontWeight: 700 }}>가린 결과</th>
                  </tr>
                </thead>
                <tbody>
                  {CATEGORIES.map(([label, raw, masked]) => (
                    <tr key={label} style={{ borderTop: "1px solid var(--line)" }}>
                      <td style={{ padding: "9px 14px" }}>{label}</td>
                      <td style={{ padding: "9px 14px", fontFamily: "var(--mono)", color: "var(--ink-3)" }}>{raw}</td>
                      <td style={{ padding: "9px 14px", fontFamily: "var(--mono)" }}>{masked}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </main>

      <footer className="site wrap">
        <div>
          가림 Garim · Terminal 3 Build+Scale Agent Micro Grant 출품작 · Apache-2.0
        </div>
        <div style={{ display: "flex", gap: 18 }}>
          <a href="https://docs.terminal3.io" target="_blank" rel="noreferrer">
            Terminal 3 문서
          </a>
          <a href="https://dorahacks.io/hackathon/t3-build-scale-grant" target="_blank" rel="noreferrer">
            그랜트 페이지
          </a>
        </div>
      </footer>
    </>
  );
}
