import asyncio, os
from playwright.async_api import async_playwright
OUT="stills2"; URL="https://garim-theta.vercel.app/"
async def main():
    os.makedirs(OUT, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={"width":1152,"height":648}, device_scale_factor=2,
                                  permissions=["clipboard-read","clipboard-write"])
        pg = await ctx.new_page()
        await pg.goto(URL, wait_until="networkidle"); await pg.wait_for_timeout(2200)
        await pg.evaluate("()=>{const h=document.querySelector('header'); if(h) h.style.display='none';}")
        await pg.wait_for_timeout(300)
        async def el(name, sel, nth=0):
            await pg.locator(sel).nth(nth).screenshot(path=f"{OUT}/{name}.png")
            print(name)
        await el("original_panel", ".panel", 0)
        await el("result_panel", ".panel", 1)
        await el("masked_contract", "pre[aria-label]", 0)
        await el("proof", ".proof", 0)
        await el("verdict", ".verdict", 0)
        # CSV
        await pg.locator("button.chip").filter(has_text="CSV").first.click(); await pg.wait_for_timeout(2500)
        await el("masked_csv", "pre[aria-label]", 0)
        await el("verdict_csv", ".verdict", 0)
        await el("result_panel_csv", ".panel", 1)
        await el("rules_table", "table", 0)
        await pg.evaluate("()=>{const h=document.querySelector('header'); if(h) h.style.display='';}")
        await b.close()
asyncio.run(main())
