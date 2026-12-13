import { mkdir, readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { startServiceFixture } from "./service-fixture.mjs";
import {
  serviceScenario,
  verifyOtherDraftProtection,
} from "./service-scenario.mjs";

const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
const fixture = await startServiceFixture();
let browser;
const evidence = "test-results/service-e2e";
await mkdir(evidence, { recursive: true });
try {
  browser = await chromium.launch({
    headless: true,
    ...(process.env.E2E_BROWSER_PATH
      ? { executablePath: process.env.E2E_BROWSER_PATH }
      : {}),
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    acceptDownloads: true,
  });
  const page = await context.newPage(),
    errors = [],
    checkpoints = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const run of [1, 2]) {
    await page.goto(fixture.base);
    for await (const result of serviceScenario(page, {
      run,
      reload: () => page.reload(),
      download: async (link) => {
        const pending = page.waitForEvent("download");
        await link.click();
        const path = await (await pending).path();
        const content = await readFile(path, "utf8");
        await writeFile(`${evidence}/output-${run}.jsonl`, content);
        return content.trim().split("\n").map(JSON.parse);
      },
    })) {
      checkpoints.push(result);
      console.log(JSON.stringify(result));
    }
    await page.screenshot({
      path: `${evidence}/result-${run}.png`,
      fullPage: true,
    });
  }
  checkpoints.push(await verifyOtherDraftProtection(page));
  assert.deepEqual(errors, []);
  await writeFile(
    `${evidence}/results.json`,
    JSON.stringify({ passed: true, checkpoints, errors }, null, 2),
  );
} catch (error) {
  await writeFile(`${evidence}/failure.txt`, error.stack || String(error));
  throw error;
} finally {
  await writeFile(`${evidence}/server.log`, fixture.log());
  await browser?.close();
  await fixture.close();
}
