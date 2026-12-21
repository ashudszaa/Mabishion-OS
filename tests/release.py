"""Browser acceptance check against an isolated Workers/D1 simulator."""
from pathlib import Path
import os
import secrets
import shutil
import socket
import subprocess
import tempfile
import time
import urllib.request
from playwright.sync_api import sync_playwright, expect

with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
    root = Path(tmp)
    keys = {role: secrets.token_hex(32) for role in ("FOUNDER", "QA")}
    vars_file = root / "test.env"
    vars_file.write_text("".join(f"{k}_TOKEN={v}\n" for k, v in keys.items()))
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = str(sock.getsockname()[1])
    url = "http://127.0.0.1:" + port
    cli = ["node_modules/.bin/wrangler"]
    flags = ["--local", "--persist-to", str(root / "state")]
    subprocess.run(cli + ["d1", "migrations", "apply", "DB"] + flags, check=True, stdin=subprocess.DEVNULL)
    server = subprocess.Popen(cli + ["dev", "--ip", "127.0.0.1", "--port", port,
                                     "--env-file", str(vars_file)] + flags,
                              stdout=subprocess.DEVNULL, start_new_session=True)
    try:
        for _ in range(100):
            try:
                with urllib.request.urlopen(url,timeout=1):
                    break
            except OSError:
                if server.poll() is not None:
                    raise RuntimeError("Worker startup failed")
                time.sleep(.25)
        browser = p.chromium.launch(executable_path=shutil.which("chromium"))
        errors = []

        def login(role, width=1280):
            page = browser.new_page(viewport={"width": width, "height": 850})
            page.set_default_timeout(6500)
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("download", lambda _: errors.append("Unexpected download"))
            page.goto(url)
            page.fill("#token", keys[role])
            page.click("#auth button")
            expect(page.locator("main")).to_be_visible()
            return page

        def click(label):
            page.get_by_role("button", name=label).first.click()

        page = login("FOUNDER")
        page.check("input[type=checkbox]")
        click("Create task")
        expect(page.locator("#msg")).to_have_text("Task saved.")
        click("Review")
        click("Save new revision")
        click("Approve plan")
        click("Approve build")
        expect(page.locator("#stage")).to_contain_text("Awaiting QA")
        page.close()
        page = login("QA", 390)
        click("Review")
        click("Record PASS")
        expect(page.locator("#feedback")).to_contain_text("Run verification first")
        click("Run verification")
        expect(page.locator("#feedback")).to_contain_text("2 submissions → 1 task")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.fill("#report", "Synthetic test of the browser flow")
        click("Record PASS")
        expect(page.locator("#stage")).to_contain_text("QA passed")
        page.close()
        page = login("FOUNDER")
        click("Review")
        expect(page.locator("#verdict")).to_contain_text("Synthetic test")
        click("Accept export")
        expect(page.locator("#stage")).to_contain_text("Accepted")
        browser.close()
        assert not errors, errors
        print("Browser workflow passed with zero downloads")
    finally:
        if server.poll() is None:
            os.killpg(server.pid, 15)
        server.wait(timeout=15)
