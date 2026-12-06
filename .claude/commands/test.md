Run `npm test` from the project root. This runs vitest unit tests followed by Playwright E2E tests. Report the pass/fail count for each suite.

The E2E tests run in two browsers: Chromium (Chrome) and WebKit (the engine behind Safari). If WebKit tests fail with "Executable doesn't exist", run `npx playwright install webkit` once and re-run. Report failures per browser.
