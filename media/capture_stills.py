"""Capture the real stills used by build.py from the live Garim site.

Writes into ./stills (2x device pixels, i.e. crisp at 1080p after downscale):
  hero, hero_close            full viewport, 16:9
  original_panel, result_panel  the two playground panels (sticky header hidden)
  masked_contract, masked_csv   the masked copy <pre>
  verdict, verdict_csv          the verdict banner
  proof                         the execution-proof strip (badge + audit)
  rules_table                   the detection-rules table
  playground, csv_result, rules_view, how, enclave, cli   full viewport shots

Run:  python3 capture_stills.py
Needs: playwright + a chromium build (LD_LIBRARY_PATH may need the system libs).
"""
import asyncio, os
from playwright.async_api import async_playwright

OUT = "stills"
URL = "https://garim-theta.vercel.app/"

async def main():
    os.makedirs(OUT, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={"width": 1152, "height": 648}, device_scale_factor=2,
                                  permissions=["clipboard-read", "clipboard-write"])
        pg = await ctx.new_page()
        await pg.goto(URL, wait_until="networkidle")
        await pg.wait_for_timeout(2200)

        async def shot(name, scroll=None):
            if scroll is not None:
                await pg.evaluate("y => window.scrollTo(0,y)", scroll)
                await pg.wait_for_timeout(700)
            await pg.screenshot(path=f"{OUT}/{name}.png")
            print(name)

        async def el(name, sel, nth=0):
            await pg.locator(sel).nth(nth).screenshot(path=f"{OUT}/{name}.png")
            print(name)

        await shot("hero", scroll=0)
        await shot("hero_close", scroll=0)

        # the element shots must not catch the sticky header on top of the panel
        await pg.evaluate("()=>{const h=document.querySelector('header'); if(h) h.style.display='none';}")
        await pg.wait_for_timeout(300)
        await el("original_panel", ".panel", 0)
        await el("result_panel", ".panel", 1)
        await el("masked_contract", "pre[aria-label]", 0)
        await el("proof", ".proof", 0)
        await el("verdict", ".verdict", 0)
        await el("rules_table", "table", 0)

        # CSV sample through the site's own handler
        await pg.locator("button.chip").filter(has_text="CSV").first.click()
        await pg.wait_for_timeout(2500)
        await el("masked_csv", "pre[aria-label]", 0)
        await el("verdict_csv", ".verdict", 0)

        await pg.evaluate("()=>{const h=document.querySelector('header'); if(h) h.style.display='';}")
        await shot("playground", scroll=760)
        await shot("rules_view", scroll=2740)
        await shot("how", scroll=1360)
        await shot("enclave", scroll=1832)
        await shot("cli", scroll=2261)
        await b.close()

asyncio.run(main())
