"""Exercise only a freshly built local release with a disposable database."""
import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import zipfile
from contextlib import contextmanager
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

archive = Path("dist/Mabishion-OS.zip").resolve()


@contextmanager
def server(app, data):
    env = dict(os.environ, MABISHION_DATA=str(data), PORT="0")
    child = subprocess.Popen(["node", "local.mjs"], cwd=app, env=env,
                             stdout=subprocess.PIPE, text=True)
    try:
        url = child.stdout.readline().strip().split()[-1]
        assert url.startswith("http://127.0.0.1:")
        yield url, json.loads((data / "access.json").read_text())
    finally:
        child.terminate()
        child.wait(timeout=10)


with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
    root = Path(tmp)
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None
        assert not any(n.endswith((".vars", ".sqlite", "access.json")) for n in z.namelist())
        z.extractall(root)
    app = root / "Mabishion-OS"
    data = root / "trial"
    browser = p.chromium.launch(executable_path=shutil.which("chromium"))
    errors = []

    def login(role, width=1280):
        page = browser.new_page(viewport={"width": width, "height": 850})
        page.set_default_timeout(6000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url)
        page.fill("#token", keys[role + "_TOKEN"])
        page.click("#auth button")
        expect(page.locator("main")).to_be_visible()
        return page

    def click(label):
        page.get_by_role("button", name=label).first.click()

    def download(label):
        with page.expect_download() as receipt:
            click(label)
        return Path(receipt.value.path()).read_bytes()

    with server(app, data) as (url, keys):
        page = login("FOUNDER")
        page.check("input[type=checkbox]")
        click("Create task")
        expect(page.locator("#msg")).to_have_text("Task saved.")
        click("Review")
        click("Save new revision")
        click("Approve plan")
        click("Approve build")
        expect(page.locator("#stage")).to_contain_text("Awaiting QA")
        click("Lock")
        expect(page.locator("#token")).to_be_visible()
        page.close()
        print("Founder intake, plan, approval, build and lock passed")

    with server(app, data) as (url, keys):
        page = login("QA", 390)
        click("Review")
        click("Record PASS")
        expect(page.locator("#feedback")).to_contain_text("Download and test")
        artifact = download("Download ZIP")
        digest = hashlib.sha256(artifact).hexdigest()
        expect(page.locator("#checksum")).to_contain_text(digest)
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        folder = root / "qa"
        (root / "workflow.zip").write_bytes(artifact)
        with zipfile.ZipFile(root / "workflow.zip") as z:
            z.extractall(folder)
        actual = json.loads(subprocess.check_output(["node", "run.mjs"], cwd=folder, timeout=8))
        assert actual == json.loads((folder / "expected.json").read_text())
        assert len(actual) == 1 and actual[0]["status"] == "Open"
        page.fill("#report", "Automated release test: one open task after replay.")
        click("Record PASS")
        expect(page.locator("#stage")).to_contain_text("QA passed")
        page.close()
        print("Restart, mobile QA, checksum and extracted workflow execution passed")
        page = login("FOUNDER")
        click("Review")
        expect(page.locator("#verdict")).to_contain_text("one open task")
        click("Accept export")
        expect(page.locator("#stage")).to_contain_text("Accepted")
        history = json.loads(download("Decision history"))["history"]
        assert [s["action"] for s in history] == ["plan","approve","build","qa","accept"]
        assert history[-1]["checksum"] == digest
        page.close()
        snapshot = subprocess.check_output(["node","local.mjs","backup"], cwd=app,
            env=dict(os.environ,MABISHION_DATA=str(data)), text=True).strip()

    restored = root / "restored"
    restored.mkdir()
    shutil.copyfile(snapshot, restored / "office.sqlite")
    with server(app, restored) as (url, keys):
        page = login("FOUNDER")
        click("Review")
        expect(page.locator("#stage")).to_contain_text("Accepted")
        assert artifact == download("Download ZIP")
        print("Acceptance, decision history, backup and clean restore passed")
    browser.close()
    assert not errors, errors
    print("Release SHA-256", hashlib.sha256(archive.read_bytes()).hexdigest())
