# Checks

Run `npm test` from the repository root on Node.js 22+. The 13 backend tests use recorded provider fixtures and mock transport; they make no live provider requests and need no key.

An optional browser smoke uses Python 3 with Playwright and Chromium installed. Start `npm run dev` in another terminal, then run:

```sh
python3 -m venv /tmp/passage-qa
/tmp/passage-qa/bin/pip install playwright
/tmp/passage-qa/bin/python -m playwright install chromium
PASSAGE_URL=http://127.0.0.1:4173 /tmp/passage-qa/bin/python tests/browser-smoke.py
```

The smoke opens the recorded example, selects three candles using keyboard controls, saves a passage, and compares the recipient's reopened data, selection and note in a fresh browser context. Temporary files are removed after the run. It calls no fresh market endpoint.

Broader development checks also covered fragment links, corrections, gaps, malformed imports, cross-pool annotation isolation and tiny-price formatting. These local technical checks do not establish screen-reader compatibility or human usability.
