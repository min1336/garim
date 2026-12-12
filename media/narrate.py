"""Generate the seven Korean narration tracks with edge-tts.

    python3 narrate.py        -> audio/s1.mp3 ... audio/s6.mp3

The text is the same as the burned-in subtitles' Korean source in DEMO_SCRIPT.md,
adapted for the honest local-engine badge (§3a). Timing is handled by assemble.sh,
which knows where each scene starts.
"""
import asyncio, subprocess

VOICE = "ko-KR-HyunsuMultilingualNeural"
RATE = "+4%"

LINES = {
    "s1": "회사에서는 고객 데이터를 AI에 붙여넣지 말라고 합니다. 그런데 업무는 그걸로 하라고 합니다. 그 둘 사이에 아무것도 없는 게 문제입니다.",
    "s2": "근로계약서입니다. 주민등록번호, 계좌번호, 주소, 연락처가 다 들어 있습니다. 세 초면 이렇게 됩니다. 카드는 끝 네 자리, 계좌도 끝 네 자리, 주민번호는 생년월일과 성별 한 자리만 남습니다. 사람이 확인해야 하는 부분만 남기고, 나머지는 되돌릴 수 없게 지웁니다. 복사한 사본에는 원문이 없습니다.",
    "s3a": "결과 아래에는 실제로 어디서 실행됐는지 찍힙니다. 지금은 T3N 키를 받기 전이라 로컬 엔진으로 돌았고, 배지가 그렇게 표시합니다.",
    "s3b": "이 계약은 HTTP 인터페이스를 아예 import하지 않습니다. 원문을 밖으로 보내는 코드가 애초에 로드될 수 없습니다. 그래서 키가 들어오는 순간, 같은 빌드가 그대로 enclave 안에서 돕니다.",
    "s4": "터미널에서는 CI 게이트로 씁니다. 개인정보가 들어간 파일이 커밋되면 빌드가 깨집니다. 에이전트는 MCP 도구로 같은 계약을 부릅니다. 모델에 들어가기 전에, 가린 사본만 넘어갑니다.",
    "s5": "실제로 이걸 먼저 쓰는 건 저희입니다. 매장 POS의 예약과 결제 데이터가 전부 이 모양입니다. 다섯 개 매장에 넣고, 다음 달에는 문서 파싱까지 계약 안으로 넣습니다.",
    "s6": "가림. AI에 넣기 전에, 개인정보부터 가립니다. garim-theta.vercel.app 입니다.",
}

async def main():
    import os
    os.makedirs("audio", exist_ok=True)
    import edge_tts
    for k, text in LINES.items():
        await edge_tts.Communicate(text, VOICE, rate=RATE).save(f"audio/{k}.mp3")
        d = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                            "-of", "csv=p=0", f"audio/{k}.mp3"], capture_output=True, text=True).stdout.strip()
        print(k, d)

asyncio.run(main())
