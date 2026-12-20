from playwright.sync_api import sync_playwright
import time
with sync_playwright() as p:
    b = p.chromium.launch(headless=True, args=["--autoplay-policy=no-user-gesture-required"])
    pg = b.new_page(viewport={"width":1440,"height":900})
    logs=[]
    pg.on("console", lambda m: logs.append(f"[{m.type}] {m.text}"))
    pg.on("pageerror", lambda e: logs.append(f"[PAGEERROR] {e}"))
    pg.goto("http://127.0.0.1:5173/", wait_until="networkidle")
    time.sleep(1.5)
    print("TITLE", pg.title())
    print("BODY TEXT----")
    print(pg.inner_text("body")[:2000])
    print("CANVAS", pg.locator("canvas").count(), "SVG", pg.locator("svg").count())
    print("LOGS", logs)
    pg.screenshot(path="tests/qa-audit/screenshots/explore_initial.png", full_page=True)
    b.close()
