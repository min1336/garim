# Demo video — 가림 (Garim)

**File:** `video/garim-demo-1m58.mp4` — 118.6 s (1:58), 1920×1080, 30 fps,
H.264 (CRF 18) + AAC 192 kbps stereo, 6.7 MB. **Published (unlisted):** <https://youtu.be/BGg62t4kB_U>

**What is in it:** every UI frame is a real capture of
<https://garim-theta.vercel.app> (the deployed build, now running inside the registered
Terminal 3 TEE contract — the badge reads `TEE enclave 실행` and names the contract id), and every
terminal line is real output from this repository — `sed`/`grep` on `tee/contract/wit/world.wit`,
`npm test` (17/17, including `ok 17 - wasm: the built contract imports no egress interface`),
`npx tsx cli/garim.ts check ./docs/*.txt` (exit 1, captured with ANSI colours), and a
real MCP `tools/call garim_redact` round-trip over stdio. Two on-screen
presentations are abridged for legibility and labelled as such: the MCP block shows the
request text and the `content[0].text` / `audit` values pulled out of the real
JSON-RPC response, and the CI scene notes that two of the three files behave the same
way instead of printing all 31 output lines.

| Time | Scene | Source |
| --- | --- | --- |
| 0:00–0:13 | Hero, the problem in one line | live site, viewport capture |
| 0:13–0:41 | Employment contract → masked copy; "what survives" legend | live site run of the 근로계약서 sample |
| 0:41–0:53 | Where it ran: `TEE enclave 실행` badge, contract id 1298, calling DID | live site result panel |
| 0:53–1:09 | `world.wit` has no HTTP import, then the wasm test | real terminal |
| 1:09–1:31 | CI gate `exit=1`, then the MCP tool call | real terminal (`logs/check.ansi`, live MCP round-trip) |
| 1:31–1:50 | CSV customers, then the detection-rules table | live site |
| 1:50–1:58 | End card, `garim-theta.vercel.app` | live site |

**Narration:** Korean, AI voice (edge-tts `ko-KR-HyunsuMultilingualNeural`, +4%).
English subtitles are burned in. The event's rules do not restrict AI narration or
voice-over (checked 2026-12-13; the only submission requirements are a repository link
and a demo video), so nothing is misrepresented. `DEMO_SCRIPT.md` was written for the
presenter's own voice; if you would rather narrate it yourself, replace the seven
`audio/s*.mp3` tracks and re-run the assembly step below — the timings stay valid.

**Honesty rule from `DEMO_SCRIPT.md` ("do not fake the badge"):** the badge in the video is
the one the deployed site renders; it was re-shot on 2026-12-15 after the key was issued and the
contract registered, so it now reads `TEE enclave 실행`. The earlier local-engine cut is kept as
`video/garim-demo-1m58-localmode-backup.mp4` rather than overwritten.

**Rebuild (2026-12-15):** `python3 capture_stills.py` → `python3 narrate.py` →
`python3 build.py` → `sh assemble.sh`. Scene s3a (badge + caption) and its narration line were
rewritten for the TEE state; the other six scenes re-rendered from the same pipeline, so the whole
video is one consistent take of the current deployment.

## How it was produced (reproducible)

```
media/capture_stills.py   # Playwright: real screenshots of the live site at 2x
media/build.py            # 1920x1080 frames: cards, terminal animation, subtitles
media/assemble.sh         # concat + narration mix + loudnorm (-16 LUFS)
media/logs/check.ansi     # the exact CLI output used on screen
media/logs/world.txt      # the exact world.wit block
media/narrate.py          # the seven Korean narration lines
```

Requirements: `python3` with Pillow, Playwright + Chromium, ffmpeg, `edge-tts`.
Rendered frame-by-frame (no screen-recording capture), so text stays crisp at 1080p
and every take is deterministic.

To re-render after the TEE key is set:

```bash
cd media
python3 capture_stills.py        # fresh live-site screenshots (TEE badge included)
python3 narrate.py               # narration tracks (edge-tts)
python3 build.py                 # all seven scenes
sh assemble.sh                   # → ../video/garim-demo-1m58.mp4
```

## Notes for the submission form

DoraHacks takes the demo video as a **URL** (YouTube/Loom/Vimeo-style link); it is not
a file upload. The 7.1 MB MP4 is also small enough to attach anywhere. Hosting is the
account owner's call — see `DORAHACKS-SUBMIT.md` in the handoff folder for the three
options and what each one exposes.
