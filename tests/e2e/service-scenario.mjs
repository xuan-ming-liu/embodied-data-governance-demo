import assert from "node:assert/strict";

/** Shared by the headless runner and interactive CUA validation. No API shortcuts. */
export async function* serviceScenario(page, { run, reload, download }) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const heading = (name) => page.getByRole("heading", { name, exact: true });
  const description = page.getByRole("textbox", {
    name: "任务说明",
    exact: true,
  });
  const value = (locator) => locator.evaluate((element) => element.value);
  const text = () => page.locator("#content").innerText();
  const ids = ["G-001", "G-002", "G-003", "G-004"];
  const name = `服务端闭环验收 ${run}`;
  await page
    .getByRole("combobox", { name: "数据源", exact: true })
    .selectOption("e2e");
  await page
    .getByRole("textbox", { name: "相对目录（根目录留空）", exact: true })
    .fill(`run-${run}`);
  await button("登记并检查").click();
  await page
    .getByRole("heading", { name: `已登记 ${run} 个数据集`, exact: true })
    .waitFor({ state: "visible" });
  await page.locator(`[data-open="service-e2e-${run}"]`).click();
  await button("G-001").waitFor({ state: "visible" });
  assert.equal(await page.locator("tbody tr").count(), 4);
  await page
    .getByRole("textbox", { name: "搜索轨迹", exact: true })
    .fill("G-002");
  await button("查询").click();
  await page
    .getByText("1 条 · 2.0 秒 · 通过 0 · 问题 1", { exact: true })
    .waitFor({ state: "visible" });
  assert.equal(await page.locator("tbody tr").count(), 1);
  await page.getByRole("textbox", { name: "搜索轨迹", exact: true }).fill("");
  await button("查询").click();
  await button("G-001").waitFor({ state: "visible" });
  yield { step: "登记和筛选", rows: 4 };

  await button("G-001").click();
  await heading("G-001").waitFor({ state: "visible" });
  await page
    .getByRole("spinbutton", { name: "定位秒数", exact: true })
    .fill("1");
  await button("定位").click();
  assert.equal(await page.locator("video").count(), 2);
  await button("播放").click();
  await button("暂停").waitFor({ state: "visible" });
  await button("暂停").click();
  const media = await page.locator("video").evaluateAll((videos) =>
    videos.map((v) => ({
      ready: v.readyState,
      time: v.currentTime,
      error: !!v.error,
    })),
  );
  assert.ok(media.every((v) => v.ready >= 2 && !v.error && v.time >= 0.9));
  assert.ok(Math.abs(media[0].time - media[1].time) < 0.25);
  yield { step: "真实测试视频播放与同步定位", media };

  await button("返回目录").click();
  await button("G-002").click();
  await description.fill("尚未保存的说明");
  await button("返回目录").click();
  await heading("有未保存的修改").waitFor({ state: "visible" });
  await button("继续编辑").click();
  assert.equal(await value(description), "尚未保存的说明");
  await button("返回目录").click();
  await button("放弃修改并离开").click();
  await button("G-002").click();
  assert.equal(await value(description), "");
  await description.fill("人工核对测试夹具任务");
  await page
    .getByRole("textbox", { name: "修改依据", exact: true })
    .fill("独立夹具验收");
  await button("保存修改").click();
  await heading("检查证据 · 待复查").waitFor({ state: "visible" });
  await button("返回目录").click();
  await button("重新检查目录").click();
  await page
    .getByText("4 条 · 8.0 秒 · 通过 2 · 问题 2", { exact: true })
    .waitFor({ state: "visible" });
  yield { step: "未保存保护、人工说明和复查", expectedPassed: 2 };

  await button("G-001").click();
  await page
    .getByRole("textbox", { name: "操作依据", exact: true })
    .fill("暂不用于本次整理");
  await button("排除此轨迹").click();
  await heading("使用决定 · 已人工排除").waitFor({ state: "visible" });
  await heading("检查证据 · 规则通过").waitFor({ state: "visible" });
  await button("返回目录").click();
  for (const id of ids)
    await page
      .getByRole("checkbox", { name: `选择 ${id}`, exact: true })
      .check();
  await button("整理选中 4 条").click();
  await page
    .getByText("预计保留 1 条 / 排除 3 条", { exact: true })
    .waitFor({ state: "visible" });
  await button("返回目录").click();
  await button("G-001").click();
  await page
    .getByRole("textbox", { name: "操作依据", exact: true })
    .fill("确认撤销排除");
  await button("撤销人工排除").click();
  await heading("使用决定 · 未人工排除").waitFor({ state: "visible" });
  await heading("检查证据 · 规则通过").waitFor({ state: "visible" });
  await button("返回目录").click();
  await button("G-004").click();
  await button("定位 0.50 s").click();
  assert.equal(
    await value(
      page.getByRole("spinbutton", { name: "定位秒数", exact: true }),
    ),
    "0.5",
  );
  yield {
    step: "人工排除与撤销、质量问题定位",
    manualPlan: "1+3",
    problemTime: 0.5,
  };

  await button("返回目录").click();
  await button("整理选中 4 条").click();
  await page
    .getByText("预计保留 2 条 / 排除 2 条", { exact: true })
    .waitFor({ state: "visible" });
  await page.getByRole("textbox", { name: "名称", exact: true }).fill(name);
  await button("返回目录").click();
  await button("继续编辑").click();
  assert.equal(
    await value(page.getByRole("textbox", { name: "名称", exact: true })),
    name,
  );
  await button("提交后台任务").click();
  await heading("任务详情").waitFor({ state: "visible" });
  // Poll the user's refresh control; bounded attempts fail explicitly instead of hiding failures.
  for (
    let i = 0;
    i < 30 &&
    !(await page
      .getByRole("link", { name: "下载 JSONL", exact: true })
      .count());
    i++
  )
    await button("刷新状态").click();
  await page
    .getByRole("link", { name: "下载 JSONL", exact: true })
    .waitFor({ state: "visible" });
  assert.match(await text(), /保留 2 条 \/ 排除 2 条 · 4 秒/);
  const rows = await download(
    page.getByRole("link", { name: "下载 JSONL", exact: true }),
  );
  assert.deepEqual(
    rows.map((r) => r.episode_id),
    ["G-001", "G-002"],
  );
  assert.equal(
    rows.reduce((sum, r) => sum + r.duration_seconds, 0),
    4,
  );
  assert.equal(rows[1].source.revision, 2);
  assert.ok(rows.every((r) => r.source.dataset_id === `service-e2e-${run}`));
  assert.match(await text(), /G-003/);
  assert.match(await text(), /G-004/);
  yield {
    step: "后台任务与实际下载",
    ids: rows.map((r) => r.episode_id),
    duration: 4,
  };

  await reload();
  await page.locator(`[data-open="service-e2e-${run}"]`).click();
  await button("G-002").click();
  assert.equal(await value(description), "人工核对测试夹具任务");
  await heading("检查证据 · 规则通过").waitFor({ state: "visible" });
  await button("处理任务").click();
  await button(name).click();
  await page
    .getByRole("link", { name: "下载 JSONL", exact: true })
    .waitFor({ state: "visible" });
  yield { step: "页面刷新后恢复元数据和任务结果", run };
}

/** Regression for independent forms on the same episode, without changing stored facts. */
export async function verifyOtherDraftProtection(page) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const description = page.getByRole("textbox", {
    name: "任务说明",
    exact: true,
  });
  await button("数据资产").click();
  await page.locator('[data-open="service-e2e-2"]').click();
  await button("G-001").click();
  const original = await description.evaluate((element) => element.value);
  await description.fill("另一表单中尚未保存的草稿");
  await page
    .getByRole("textbox", { name: "操作依据", exact: true })
    .fill("仅验证取消提交，不实际排除");
  await button("排除此轨迹").click();
  await page
    .getByRole("heading", { name: "有未保存的修改", exact: true })
    .waitFor({ state: "visible" });
  await button("继续编辑").click();
  assert.equal(
    await description.evaluate((element) => element.value),
    "另一表单中尚未保存的草稿",
  );
  await page
    .getByRole("heading", { name: "使用决定 · 未人工排除", exact: true })
    .waitFor({ state: "visible" });
  await description.fill(original);
  await page.getByRole("textbox", { name: "操作依据", exact: true }).fill("");
  await button("返回目录").click();
  await button("G-001").waitFor({ state: "visible" });
  assert.equal(await page.getByRole("dialog").count(), 0);
  return { step: "同页另一表单草稿保护、恢复原值后无误报", passed: true };
}
