"""Build the Garim demo video: 1920x1080 / 30fps, real UI captures + real CLI output."""
import json, os, re, subprocess, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
W, H, FPS = 1920, 1080, 30
OUT = os.path.join(ROOT, "build")
os.makedirs(OUT, exist_ok=True)

KOR = "/usr/share/fonts/pickle-hwp/NotoSansCJKkr-Regular.ttf"
MONO = "/usr/share/fonts/pickle-hwp/NotoSansMonoCJKkr-Regular.ttf"

INK = (19, 23, 30)
SUBINK = (96, 102, 112)
ACCENT = (13, 116, 108)
ACCENT_SOFT = (223, 240, 235)
WHITE = (255, 255, 255)

_f = {}
def F(path, size):
    k = (path, size)
    if k not in _f:
        _f[k] = ImageFont.truetype(path, size)
    return _f[k]

def load(name):
    return Image.open(os.path.join(ROOT, name)).convert("RGB")

def shadow_paste(base, img, x, y, radius=18, blur=26, alpha=48, border=None, dy=10):
    w, h = img.size
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, w - 1, h - 1), radius=radius, fill=255)
    sh = Image.new("L", (w + 120, h + 120), 0)
    ImageDraw.Draw(sh).rounded_rectangle((60, 60 + dy, 60 + w, 60 + h + dy), radius=radius, fill=alpha)
    sh = sh.filter(ImageFilter.GaussianBlur(blur))
    base.paste((0, 0, 0), (x - 60, y - 60), sh)
    base.paste(img, (x, y), mask)
    if border:
        ImageDraw.Draw(base).rounded_rectangle((x, y, x + w - 1, y + h - 1), radius=radius, outline=border, width=1)

def cover(img, w, h, zoom=1.0, cx=0.5, cy=0.5):
    iw, ih = img.size
    s = max(w / iw, h / ih) * zoom
    im = img.resize((int(iw * s), int(ih * s)), Image.LANCZOS)
    nw, nh = im.size
    x, y = int((nw - w) * cx), int((nh - h) * cy)
    return im.crop((x, y, x + w, y + h))

def contain(img, w, h):
    iw, ih = img.size
    s = min(w / iw, h / ih)
    return img.resize((int(iw * s), int(ih * s)), Image.LANCZOS)

def textlen(d, s, font):
    return d.textlength(s, font=font)

def subtitle(base, lines, y=962, size=31):
    """Composite a dark subtitle pill onto an RGBA base."""
    font = F(KOR, size)
    ov = Image.new("RGBA", base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    widths = [textlen(d, l, font) for l in lines]
    pad_x, pad_y, gap = 32, 16, 9
    bw = max(widths) + pad_x * 2
    bh = len(lines) * size + (len(lines) - 1) * gap + pad_y * 2
    x = (W - bw) // 2
    d.rounded_rectangle((x, y, x + bw, y + bh), radius=14, fill=(15, 19, 25, 226))
    yy = y + pad_y
    for l, wl in zip(lines, widths):
        d.text(((W - wl) // 2, yy), l, font=font, fill=(249, 248, 244, 255))
        yy += size + gap
    base.alpha_composite(ov)

def kicker(base, text, x, y, size=19, color=None):
    d = ImageDraw.Draw(base)
    font = F(KOR, size)
    w = textlen(d, text, font)
    d.rounded_rectangle((x, y, x + w + 26, y + size + 16), radius=(size + 16) // 2, fill=(238, 235, 227))
    d.text((x + 13, y + 7), text, font=font, fill=color or SUBINK)

# ------------------------------------------------------------------ terminal
COL = {"dim": (130, 138, 148), "red": (255, 123, 114), "green": (126, 231, 135),
       "yellow": (240, 200, 110), "blue": (121, 192, 255), "cyan": (120, 220, 220),
       "bold": (245, 248, 252), None: (226, 232, 240)}

def parse_ansi(text):
    out = []
    for line in text.split("\n"):
        runs, i, style = [], 0, None
        for m in re.finditer(r"\x1b\[([0-9;]*)m", line):
            if m.start() > i:
                runs.append((line[i:m.start()], style))
            for code in m.group(1).split(";"):
                if code == "1": style = "bold"
                elif code == "2": style = "dim"
                elif code in ("31", "32", "33", "34", "36"): style = {"31": "red", "32": "green", "33": "yellow", "34": "blue", "36": "cyan"}[code]
                elif code in ("0", ""): style = None
            i = m.end()
        if i < len(line):
            runs.append((line[i:], style))
        out.append(runs)
    return out

def term_card(base, x, y, w, h, title=None):
    d = ImageDraw.Draw(base)
    sh = Image.new("L", (w + 120, h + 120), 0)
    ImageDraw.Draw(sh).rounded_rectangle((60, 68, 60 + w, 60 + h + 10), radius=18, fill=78)
    base.paste((0, 0, 0), (x - 60, y - 60), sh.filter(ImageFilter.GaussianBlur(28)))
    ov = Image.new("RGBA", base.size, (0, 0, 0, 0))
    do = ImageDraw.Draw(ov)
    do.rounded_rectangle((x, y, x + w, y + h), radius=18, fill=(12, 16, 22, 255))
    for i, c in enumerate([(255, 95, 86), (255, 189, 46), (39, 201, 63)]):
        do.ellipse((x + 22 + i * 22, y + 18, x + 32 + i * 22, y + 28), fill=c)
    if title:
        do.text((x + 104, y + 12), title, font=F(MONO, 16), fill=(118, 126, 136))
    base.alpha_composite(ov)

def render_terminal(base, x, y, w, h, events, t, title=None, fsize=23, lh_ratio=1.45):
    term_card(base, x, y, w, h, title)
    d = ImageDraw.Draw(base)
    font = F(MONO, fsize)
    fnote = F(KOR, 19)
    lh = int(fsize * lh_ratio)
    cx, cy = x + 30, y + 56
    for e in [e for e in events if e["t"] <= t]:
        if e["kind"] == "cmd":
            dur = e.get("dur", 0.0)
            cmd = e["text"]
            typing = dur > 0 and t < e["t"] + dur
            if typing:
                cmd = cmd[: max(1, int(len(cmd) * (t - e["t"]) / dur))]
            d.text((cx, cy), "$", font=font, fill=(110, 200, 160))
            xx = cx + textlen(d, "$", font) + 12
            d.text((xx, cy), cmd, font=font, fill=(243, 246, 251))
            if not typing:
                cy += lh
        elif e["kind"] == "out":
            for runs in parse_ansi(e["text"]):
                if not runs:
                    cy += int(lh * 0.55); continue
                xx = cx
                for txt, style in runs:
                    d.text((xx, cy), txt, font=font, fill=COL.get(style, COL[None]))
                    xx += textlen(d, txt, font=font)
                cy += lh
        elif e["kind"] == "runs":
            xx = cx
            for txt, style in e["runs"]:
                d.text((xx, cy), txt, font=font, fill=COL.get(style, COL[None]))
                xx += textlen(d, txt, font=font)
            cy += lh
        elif e["kind"] == "note":
            wln = textlen(d, e["text"], font=fnote)
            d.rounded_rectangle((cx, cy + 10, cx + wln + 26, cy + 44), radius=9, fill=(23, 42, 44))
            d.text((cx + 13, cy + 15), e["text"], font=fnote, fill=(126, 224, 200))
            cy += 56
        elif e["kind"] == "gap":
            cy += int(lh * e.get("n", 0.6))
    if int(t * 2) % 2 == 0:
        d.rrect = None
        d.rectangle((cx + 1, cy + 4, cx + 12, cy + 4 + fsize), fill=(150, 214, 194))

# ------------------------------------------------------------------ scenes
S1 = 13.0
S2 = 28.0
S3A = 12.0
S3B = 16.5
S4 = 22.0
S5 = 18.0
S6 = 9.0
DUR = {"s1": S1, "s2": S2, "s3a": S3A, "s3b": S3B, "s4": S4, "s5": S5, "s6": S6}
START = {}
_acc = 0.0
for k in ["s1", "s2", "s3a", "s3b", "s4", "s5", "s6"]:
    START[k] = _acc
    _acc += DUR[k]
TOTAL = _acc

hero = load("stills/hero.png")   # captured by capture_stills.py
hero_close = load("stills/hero_close.png")
orig_panel = load("stills/original_panel.png")
res_panel = load("stills/result_panel.png")
masked = load("stills/masked_contract.png").crop((0, 0, 948, 612))
proof = load("stills/proof.png")
masked_csv = load("stills/masked_csv.png")
verdict_csv = load("stills/verdict_csv.png")
rules = load("stills/rules_table.png")
playground = load("stills/playground.png")

check_out = open(os.path.join(ROOT, "logs/check.ansi")).read()
world = open(os.path.join(ROOT, "logs/world.txt")).read().rstrip("\n")

# ---- s1: hero
def sc_s1(t, base):
    im = cover(hero, W, H, zoom=1.0 + 0.045 * (t / S1), cy=0.42)
    base.paste(im, (0, 0))
    return base

# ---- s2: playground -> masked copy
def sc_s2(t, base):
    d = ImageDraw.Draw(base)
    if t < 9.2:
        # two panels side by side
        hgt = 760
        l = contain(orig_panel, 520, hgt)
        r = contain(res_panel, 520, hgt)
        gap = 34
        tot = l.width + r.width + gap
        x0 = (W - tot) // 2
        y0 = 120
        kicker(base, "원본", x0, 78)
        kicker(base, "결과", x0 + l.width + gap, 78)
        shadow_paste(base, l, x0, y0, radius=14)
        shadow_paste(base, r, x0 + l.width + gap, y0, radius=14)
        # highlight the run button in the original panel
        bx, by = x0 + int(l.width * 0.72), y0 + int(l.height * 0.955)
        d.rounded_rectangle((bx - 10, by - 16, bx + 172, by + 30), radius=10, outline=ACCENT, width=3)
        d.text((bx - 4, by + 38), "검사하고 가리기", font=F(KOR, 20), fill=ACCENT)
    elif t < 22.0:
        m = contain(masked, 900, 700)
        x0, y0 = 150, 150
        shadow_paste(base, m, x0, y0, radius=14)
        # right column: what survives
        cx = x0 + m.width + 90
        d.text((cx, 150), "남는 것만 남긴다", font=F(KOR, 40), fill=INK)
        d.text((cx, 208), "확인에 필요한 최소한, 나머지는 되돌릴 수 없게", font=F(KOR, 22), fill=SUBINK)
        rows = [("주민등록번호", "900101-1******", "생년월일 · 성별 1자리"),
                ("카드번호", "****-****-****-1111", "끝 4자리"),
                ("계좌번호", "***-***-**6789", "끝 4자리"),
                ("연락처", "010-****-5678", "끝 4자리"),
                ("성명", "홍**", "첫 글자")]
        yy = 268
        for label, masked_v, keep in rows:
            a = min(1.0, max(0.0, (t - 10.5 - 0.45 * rows.index((label, masked_v, keep))) / 0.5))
            if a <= 0:
                continue
            d.rounded_rectangle((cx, yy, cx + 720, yy + 62), radius=12, fill=(255, 255, 255))
            d.text((cx + 22, yy + 9), label, font=F(KOR, 20), fill=SUBINK)
            d.text((cx + 22, yy + 33), masked_v, font=F(MONO, 20), fill=INK)
            d.text((cx + 470, yy + 20), keep, font=F(KOR, 19), fill=ACCENT)
            yy += 72
        d.text((150, 780), "감사 기록에도 값이 아니라 건수만 남습니다 — 전화=1, 카드=1.", font=F(KOR, 23), fill=SUBINK)
    else:
        m = contain(masked, 1000, 720)
        x0 = (W - m.width) // 2
        sh = Image.new("RGB", (W, H), (0, 0, 0))
        shadow_paste(base, m, x0, 130, radius=16)
        d.text((x0, 86), "복사한 사본 · 원문은 여기에 없다", font=F(KOR, 26), fill=SUBINK)
        d.text((x0, 810), "지운 값은 되돌릴 수 없습니다. 되살릴 원본은 enclave 밖에 저장하지 않습니다.", font=F(KOR, 23), fill=SUBINK)
    return base

# ---- s3a: where it ran
def sc_s3a(t, base):
    d = ImageDraw.Draw(base)
    panel = contain(res_panel, 470, 690)
    x0, y0 = 150, 200
    kicker(base, "결과 패널 · 아래쪽 실행 증거", x0, 140)
    shadow_paste(base, panel, x0, y0, radius=14)
    # ring around the proof row inside the panel
    ny = y0 + int(panel.height * 0.775)
    nh = int(panel.height * 0.075)
    a = min(1.0, max(0.0, (t - 0.8) / 0.6))
    if a > 0:
        d.rounded_rectangle((x0 + 6, ny, x0 + panel.width - 6, ny + nh), radius=8, outline=ACCENT, width=3)
        d.line((x0 + panel.width - 2, ny + nh // 2, x0 + panel.width + 56, ny + nh // 2), fill=ACCENT, width=2)
    cx = x0 + panel.width + 90
    d.text((cx, ny - 96), "실행 위치", font=F(KOR, 22), fill=SUBINK)
    d.text((cx, ny - 62), "TEE enclave 실행", font=F(KOR, 42), fill=INK)
    d.text((cx, ny + 4), "Terminal 3 testnet의 등록된 계약 안에서 실행 — 실제 호출", font=F(KOR, 21), fill=SUBINK)
    d.text((cx, ny + 42), "마스킹 검증 1회 · 잔여 0건 · 8개 항목 제거", font=F(KOR, 21), fill=SUBINK)
    rows = [("contract id 1298", "z:d3215f1…:garim (wasm 262 KB)"),
            ("감사 기록", "값이 아니라 건수만 — enclave가 직접 남깁니다")]
    yy = ny + 92
    for head, body in rows:
        d.text((cx, yy), head, font=F(KOR, 21), fill=ACCENT)
        d.text((cx, yy + 30), body, font=F(KOR, 21), fill=SUBINK)
        yy += 76
    return base

# ---- s3b: terminal (world.wit + npm test)
def sc_s3b(t, base):
    ev = [
        {"t": 0.5, "kind": "cmd", "text": "sed -n '/^world/,/^}/p' tee/contract/wit/world.wit", "dur": 1.5},
        {"t": 2.1, "kind": "out", "text": world},
        {"t": 2.6, "kind": "note", "text": "host:interfaces/http 없음 — 나갈 통로가 애초에 로드되지 않습니다"},
        {"t": 6.4, "kind": "cmd", "text": "npm test", "dur": 0.7},
        {"t": 7.3, "kind": "out", "text": "\x1b[2m# tests 17 · pass 17 · fail 0\x1b[0m"},
        {"t": 7.5, "kind": "out", "text": "\x1b[32mok 17 - wasm: the built contract imports no egress interface\x1b[0m"},
        {"t": 8.4, "kind": "note", "text": "소스가 아니라 실제로 등록되는 .wasm(268 KB)을 검사합니다"},
    ]
    render_terminal(base, 240, 170, 1440, 600, ev, t, title="~/garim — tee/contract", fsize=26, lh_ratio=1.34)
    return base

# ---- s4: CLI gate + MCP
MCP_REQ = [
    [("\u25b8 tools/call  ", "cyan"), ("garim_redact", "bold")],
    [('  {"text":"홍길동 고객님 연락처 010-1234-5678, 카드 4111-1111-1111-1111"}', None)],
]
MCP_RES = [
    [("\u25c2 result  ", "cyan"), ("(agent 가 받은 것)", "dim")],
    [('  {"text":"홍길동 고객님 연락처 ', None), ("010-****-5678", "green"), (", 카드 ", None), ("****-****-****-1111", "green"), ('"}', None)],
    [('  audit: ', "dim"), ("findings=2 residual=0 passes=1", "dim")],
]

def sc_s4(t, base):
    if t < 13.0:
        ev = [
            {"t": 0.4, "kind": "cmd", "text": "npx tsx cli/garim.ts check ./docs/*.txt", "dur": 1.6},
            {"t": 2.2, "kind": "out", "text": check_out.split("__EXIT__")[0].rstrip("\n")},
            {"t": 9.0, "kind": "note", "text": "파일 3개 중 2개도 같은 게이트 — 개인정보가 있으면 종료코드 1"},
            {"t": 10.2, "kind": "cmd", "text": 'echo "exit=$?"', "dur": 0.6},
            {"t": 11.0, "kind": "out", "text": "\x1b[33mexit=1\x1b[0m"},
        ]
        render_terminal(base, 210, 70, 1500, 850, ev, t, title="~/garim — CI gate", fsize=18.5, lh_ratio=1.32)
    else:
        ev = [
            {"t": 13.4, "kind": "runs", "runs": MCP_REQ[0]},
            {"t": 14.0, "kind": "runs", "runs": MCP_REQ[1]},
            {"t": 15.4, "kind": "gap", "n": 0.8},
            {"t": 15.8, "kind": "runs", "runs": MCP_RES[0]},
            {"t": 16.4, "kind": "runs", "runs": MCP_RES[1]},
            {"t": 17.0, "kind": "runs", "runs": MCP_RES[2]},
            {"t": 18.4, "kind": "note", "text": "에이전트는 모델에 쓰기 전에 같은 계약을 도구로 부릅니다"},
        ]
        render_terminal(base, 300, 300, 1320, 400, ev, t, title="~/garim — MCP (stdio)", fsize=24)
    return base

# ---- s5: CSV + rules table
rules_top = rules.crop((0, 0, 2060, 470))

def sc_s5(t, base):
    d = ImageDraw.Draw(base)
    if t < 8.5:
        m = contain(masked_csv, 1150, 512)
        v = contain(verdict_csv, 760, 150)
        x0 = 180
        kicker(base, "고객 목록 CSV · 3행", x0, 150)
        shadow_paste(base, v, x0, 200, radius=12)
        shadow_paste(base, m, x0, 200 + v.height + 24, radius=12)
        d.text((x0, 200 + v.height + 24 + m.height + 26),
               "매장 POS의 예약·결제 데이터가 이 모양입니다.", font=F(KOR, 24), fill=SUBINK)
    else:
        tb = contain(rules_top, 1420, 560)
        x0, y0 = 170, 190
        kicker(base, "탐지 규칙 · 무엇을 남기는가", x0, 128)
        shadow_paste(base, tb, x0, y0, radius=12)
        # callout on the 주민등록번호 row (header + 1st data row)
        rh = tb.height / 6.0
        a = min(1.0, max(0.0, (t - 8.9) / 0.5))
        if a > 0:
            ov = Image.new("RGBA", base.size, (0, 0, 0, 0))
            do = ImageDraw.Draw(ov)
            do.rounded_rectangle((x0 - 4, y0 + rh * 1.0, x0 + tb.width + 4, y0 + rh * 2.0),
                                 radius=8, fill=(13, 116, 108, 26), outline=ACCENT, width=3)
            base.alpha_composite(ov)
    return base

# ---- s6: end card
def sc_s6(t, base):
    im = cover(hero, W, H, zoom=1.0 + 0.02 * (t / S6), cy=0.42).filter(ImageFilter.GaussianBlur(16))
    base.paste(im, (0, 0))
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    d.rectangle((0, 0, W, H), fill=(10, 13, 18, 205))
    base.alpha_composite(ov)
    d = ImageDraw.Draw(base)
    name = "가림 · Garim"
    fn = F(KOR, 68)
    d.text(((W - textlen(d, name, fn)) // 2, 400), name, font=fn, fill=(250, 249, 245))
    tag = "AI에 넣기 전에, 개인정보부터 가립니다."
    ft = F(KOR, 30)
    d.text(((W - textlen(d, tag, ft)) // 2, 492), tag, font=ft, fill=(196, 200, 206))
    url = "garim-theta.vercel.app"
    f = F(MONO, 38)
    wl = textlen(d, url, f)
    d.rounded_rectangle(((W - wl) // 2 - 26, 576, (W + wl) // 2 + 26, 640), radius=12, fill=(16, 46, 44))
    d.text(((W - wl) // 2, 588), url, font=f, fill=(136, 230, 208))
    return base

SCENES = {"s1": sc_s1, "s2": sc_s2, "s3a": sc_s3a, "s3b": sc_s3b, "s4": sc_s4, "s5": sc_s5, "s6": sc_s6}

SUBTITLES = {
    "s1": [[(0.4, 11.0), ["Every company says “don’t paste customer data into AI.”",
                          "Every job requires it. Nothing sits in between."]]],
    "s2": [[(1.0, 9.0), ["A real employment contract — resident number, account, address, phone."]],
           [(9.6, 21.4), ["Only what a human needs to verify survives.",
                          "The rest cannot be recovered."]],
           [(22.2, 27.4), ["The copy carries no original text."]]],
    "s3a": [[(0.6, 11.2), ["Where it actually ran is printed under the result —",
                           "inside a registered Terminal 3 TEE contract, id 1298."]]],
    "s3b": [[(1.2, 8.4), ["The contract imports tenant-context, logging, kv-store —",
                           "and no HTTP interface at all."]],
            [(8.8, 15.9), ["A component that cannot import HTTP cannot make an outbound call. 268 KB."]]],
    "s4": [[(0.6, 12.4), ["In CI, it is a gate: a file with personal data fails the build."]],
           [(13.2, 21.5), ["Agents call the same contract as a tool —",
                           "the model only ever sees the masked copy."]]],
    "s5": [[(0.6, 8.2), ["Our own POS and reservation data look exactly like this."]],
           [(8.8, 17.5), ["Same rules in TypeScript and Rust, checked against shared goldens."]]],
    "s6": [[(0.5, 8.6), ["Garim — mask it before the model sees it."]]],
}

def render_scene(name):
    dur = DUR[name]
    n = int(round(dur * FPS))
    path = os.path.join(OUT, f"{name}.mp4")
    cmd = ["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
           "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
           "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
           "-movflags", "+faststart", path]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for i in range(n):
        t = i / FPS
        base = Image.new("RGBA", (W, H), (246, 244, 238, 255))
        img = SCENES[name](t, base)
        for (t0, t1), lines in SUBTITLES[name]:
            if t0 <= t <= t1:
                fade = min(1.0, (t - t0) / 0.35, (t1 - t) / 0.35)
                subtitle(img, lines)
        p.stdin.write(img.convert("RGB").tobytes())
    p.stdin.close()
    p.wait()
    print(name, "rendered", n, "frames", flush=True)

if __name__ == "__main__":
    which = sys.argv[1:] or list(DUR.keys())
    for name in which:
        render_scene(name)
    json.dump({"durations": DUR, "starts": START, "total": TOTAL},
              open(os.path.join(OUT, "timeline.json"), "w"), indent=1)
    print("timeline", START, TOTAL)
