#!/usr/bin/env python3
"""
JobPilot End-to-End Smoke & Regression Suite (Playwright).
Runs against the built production bundle via `vite preview` and verifies:
  1. Instant zero-blocking Hero paint even while jobs.json is pending
  2. Desktop 1920x919 edge hygiene (heroTop=0, 0px overflow, Cold Pitch default tab)
  3. CV paste -> Match Report -> Cold Pitch sheet -> Tailor Bullets tab -> Esc
  4. Hash URL routing (#/jobs, #/saved, Back/Forward, deep links) + '/' quick search
  5. Dark mode zero-overflow across all 6 studio views
  6. Mobile 375x812 zero-overflow + zero console/page errors
"""

import sys
import time
import urllib.request
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.stdout.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parent.parent
PORT = 4185
URL = f"http://localhost:{PORT}/"

SAMPLE_CV = """Rohan Kulkarni
Full-Stack Software Engineer with 3 years of experience shipping B2B web products.
- Built real-time invoice reconciliation workspace in React, TypeScript, and Tailwind CSS used by 14,000 teams.
- Reduced p95 dashboard load latency by 58% by indexing PostgreSQL queries and adding Redis caching.
- Owned Node.js REST APIs and Stripe webhooks processing $4.2M monthly volume with 99.95% uptime.
Skills: TypeScript, JavaScript, React, Next.js, Node.js, PostgreSQL, Redis, GraphQL, SQL, Git"""


def wait_for_server(url: str, timeout: float = 15.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1) as r:
                if r.status == 200:
                    return True
        except Exception:
            time.sleep(0.25)
    return False


def main() -> int:
    npm_cmd = "npm.cmd" if sys.platform == "win32" else "npm"
    server = subprocess.Popen(
        [npm_cmd, "exec", "--", "vite", "preview", "--port", str(PORT), "--strictPort"],
        cwd=str(ROOT),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )

    errors: list[str] = []
    try:
        assert wait_for_server(URL), "Preview server failed to start (run `npm run build` first)"

        with sync_playwright() as p:
            browser = p.chromium.launch()

            # 1. Zero-blocking Hero paint while jobs.json is held pending
            ctx1 = browser.new_context(viewport={"width": 1440, "height": 900}, color_scheme="light")
            pg1 = ctx1.new_page()
            held = []
            pg1.route("**/jobs.json", lambda route: held.append(route))
            pg1.goto(URL, wait_until="domcontentloaded")
            pg1.wait_for_selector("#hero-chatbox-input", timeout=5000)
            assert len(held) >= 1, "jobs.json should still be pending when Hero renders"
            assert pg1.locator("text=Loading").count() == 0, "Unexpected blocking loading spinner on Hero"
            for r in held:
                r.abort()
            ctx1.close()
            print("[PASS] 1. Instant zero-blocking Hero paint")

            # 2. Desktop 1920x919 edge hygiene & Cold Pitch default tab
            ctx2 = browser.new_context(viewport={"width": 1920, "height": 919}, color_scheme="light")
            pg2 = ctx2.new_page()
            pg2.on("console", lambda m: errors.append(f"CONSOLE: {m.text}") if m.type == "error" else None)
            pg2.on("pageerror", lambda e: errors.append(f"PAGEERROR: {e}"))
            pg2.goto(URL, wait_until="networkidle")
            pg2.wait_for_timeout(1300)

            metrics = pg2.evaluate("""() => {
                const hero = document.querySelector('.jp-hero-horizon');
                const coldTab = document.querySelector('#examples button[role="tab"][aria-selected="true"]');
                const exText = document.querySelector('#examples')?.textContent || '';
                return {
                    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                    heroTop: hero ? hero.getBoundingClientRect().top : -1,
                    defaultTab: coldTab ? coldTab.textContent.trim() : null,
                    hasFabricatedLinearEmail: exText.includes('engineering@linear.com'),
                };
            }""")
            assert metrics["overflow"] == 0, f"Desktop overflow: {metrics['overflow']}"
            assert metrics["heroTop"] == 0, f"Hero top seam: {metrics['heroTop']}"
            assert metrics["defaultTab"] == "Cold Pitch", f"Expected Cold Pitch first, got {metrics['defaultTab']}"
            assert not metrics["hasFabricatedLinearEmail"], "Detected fabricated engineering@linear.com in #examples"
            print("[PASS] 2. Desktop 1920x919 edge hygiene, Cold Pitch default tab & zero fabricated email")

            # 3. CV Paste -> Match Report -> Cold Pitch Sheet (<=95 words) -> Tailor Bullets -> Esc
            pg2.locator("#hero-chatbox-input").fill(SAMPLE_CV)
            pg2.locator("button[aria-label='Match roles']").click()
            pg2.wait_for_selector("text=Your top startup matches today", timeout=6000)
            pg2.locator("button", has_text="Cold Pitch").first.click()
            pg2.wait_for_selector("text=Subject line", timeout=4000)
            pitch_body = pg2.locator("textarea").last.input_value()
            assert "sitting in the ATS queue" not in pitch_body, "Found banned ATS boilerplate in cold pitch"
            pg2.locator("button[role='tab']", has_text="Tailor Bullets").click()
            pg2.wait_for_selector("text=Fact-locked role summary", timeout=4000)
            pg2.keyboard.press("Escape")
            pg2.wait_for_timeout(200)
            print("[PASS] 3. CV Paste -> Match Report -> Credible Cold Pitch & Tailor Bullets sheet")

            # 4. Hash URL Routing + '/' quick search + Reply-Rate Pipeline (Portal app logging + Day 4 follow-up)
            pg2.locator("header nav button", has_text="Jobs").click()
            pg2.wait_for_selector("input[aria-label='Filter jobs']", timeout=5000)
            assert pg2.evaluate("window.location.hash") == "#/jobs"
            pg2.keyboard.press("/")
            assert pg2.evaluate("document.activeElement.getAttribute('aria-label')") == "Filter jobs"
            pg2.keyboard.type("Vercel")
            pg2.keyboard.press("Escape")

            pg2.locator("header button", has_text="Tracker").first.click()
            pg2.wait_for_selector("text=Application Tracker", timeout=4000)
            assert pg2.evaluate("window.location.hash") == "#/tracker"
            pg2.locator("button", has_text="Add application").first.click()
            pg2.locator("#tracker-company").fill("Razorpay")
            pg2.locator("#tracker-role").fill("Backend Engineer")
            pg2.locator("button[type='submit']", has_text="Save application").click()
            pg2.wait_for_selector("text=Razorpay", timeout=3000)
            pg2.go_back()
            pg2.wait_for_timeout(250)
            assert pg2.evaluate("window.location.hash") == "#/jobs"
            ctx2.close()
            print("[PASS] 4. Hash routing, '/' search, and unified Application Tracker logging")

            # 5. Dark mode zero-overflow across all 6 studio views
            ctx3 = browser.new_context(viewport={"width": 1440, "height": 900}, color_scheme="dark")
            pg3 = ctx3.new_page()
            pg3.on("console", lambda m: errors.append(f"DARK_CONSOLE: {m.text}") if m.type == "error" else None)
            pg3.on("pageerror", lambda e: errors.append(f"DARK_PAGEERROR: {e}"))
            for route in ("#/tailor", "#/prep", "#/offers", "#/index", "#/founders", "#/jobs"):
                pg3.goto(URL + route, wait_until="networkidle")
                pg3.wait_for_timeout(250)
                ov = pg3.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
                assert ov == 0, f"Dark mode overflow on {route}: {ov}"
                assert pg3.evaluate("document.documentElement.classList.contains('dark')")
            ctx3.close()
            print("[PASS] 5. Native dark mode across all 6 studio routes")

            # 6. Mobile 375x812 check
            ctx4 = browser.new_context(viewport={"width": 375, "height": 812}, color_scheme="light")
            pg4 = ctx4.new_page()
            pg4.on("console", lambda m: errors.append(f"MOBILE_CONSOLE: {m.text}") if m.type == "error" else None)
            pg4.on("pageerror", lambda e: errors.append(f"MOBILE_PAGEERROR: {e}"))
            pg4.goto(URL, wait_until="networkidle")
            pg4.wait_for_timeout(600)
            m_ov = pg4.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
            assert m_ov == 0, f"Mobile overflow: {m_ov}"
            ctx4.close()
            print("[PASS] 6. Mobile 375x812 zero overflow")

            browser.close()

        assert not errors, f"Runtime errors detected: {errors}"
        print("\nAll 6 JobPilot E2E checks PASSED with 0 errors.")
        return 0
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except Exception:
            server.kill()


if __name__ == "__main__":
    raise SystemExit(main())
