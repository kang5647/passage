"""Optional portable browser smoke: PASSAGE_URL=http://127.0.0.1:4173 python3 tests/browser-smoke.py.

Requires Python Playwright and an installed Chromium. Uses only the recorded example endpoint;
does not call the live market endpoint, require a credential, or depend on private QA folders.
"""
import json, os, pathlib, tempfile
from playwright.sync_api import sync_playwright

url = os.environ.get('PASSAGE_URL', 'http://127.0.0.1:4173/').rstrip('/') + '/'
checks = []
with tempfile.TemporaryDirectory(prefix='passage-smoke-') as temporary, sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True)
    context = browser.new_context(accept_downloads=True)
    page = context.new_page(); errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(url); page.locator('#workspace').wait_for(state='visible')
    assert 'RECORDED' in page.locator('#source-kind').inner_text()
    checks.append('explicit recorded source')
    page.locator('#find-volume').focus(); page.keyboard.press('Enter')
    page.locator('#mark-start').focus(); page.keyboard.press('Enter')
    page.locator('#next').focus(); page.keyboard.press('Enter')
    page.locator('#next').focus(); page.keyboard.press('Enter')
    page.locator('#mark-end').focus(); page.keyboard.press('Enter')
    page.locator('#note').fill('Portable smoke: exact saved rows and note.')
    with page.expect_download() as pending:
        page.locator('#export').focus(); page.keyboard.press('Enter')
    saved = pathlib.Path(temporary) / 'passage.json'; pending.value.save_as(saved)
    project = json.loads(saved.read_text()); original = project['versions'][project['activeVersion']]
    assert len(original['selection']) == 2 and original['selection'][1]-original['selection'][0] == 2
    checks.append('keyboard three-row selection and JSON save')
    recipient = browser.new_context(accept_downloads=True)
    receiver = recipient.new_page(); receiver.goto(url); receiver.locator('#workspace').wait_for(state='visible')
    receiver.on('dialog', lambda dialog: dialog.accept())
    receiver.locator('#reset').click(); receiver.locator('#import-file').set_input_files(saved)
    receiver.wait_for_function("() => document.querySelector('#note').value.startsWith('Portable smoke')")
    assert receiver.locator('#note').input_value() == original['note']
    with receiver.expect_download() as pending:
        receiver.locator('#export').click()
    reopened = pathlib.Path(temporary) / 'reopened.json'; pending.value.save_as(reopened)
    restored = json.loads(reopened.read_text()); active = restored['versions'][restored['activeVersion']]
    assert active['data'] == original['data'] and active['selection'] == original['selection']
    checks.append('fresh-context file recipient preserves source, selection and note')
    assert not errors
    checks.append('no uncaught script errors')
    browser.close()
print(json.dumps({'passed': True, 'checks': checks, 'limits': 'Technical browser smoke, not assistive-technology or user-comprehension validation.'}))
