import test from "node:test";
import assert from "node:assert/strict";
import { setUsageDecision } from "../src/domain/usage-decision.js";
import { createEditGuard } from "../web-service/edit-guard.js";

test("人工决定独立于检查事实，撤销保留完整操作依据，不修改输入对象", () => {
  const source = {
    id: "E",
    revision: 3,
    excludedReason: "",
    report: { items: [{ rule: "Q01", status: "fail" }] },
  };
  const excluded = setUsageDecision(
    source,
    { excluded: true, reason: "  缺失不可恢复  " },
    "T1",
  );
  const restored = setUsageDecision(
    excluded,
    { excluded: false, reason: "撤销误选" },
    "T2",
  );
  assert.equal(source.excludedReason, "");
  assert.equal(excluded.excludedReason, "缺失不可恢复");
  assert.equal(restored.excludedReason, "");
  assert.equal(restored.revision, 3);
  assert.deepEqual(restored.report, source.report);
  assert.deepEqual(restored.decisionAudit, [
    {
      at: "T1",
      action: "exclude",
      reason: "缺失不可恢复",
      before: "",
      after: "缺失不可恢复",
    },
    {
      at: "T2",
      action: "restore",
      reason: "撤销误选",
      before: "缺失不可恢复",
      after: "",
    },
  ]);
  for (const body of [
    { excluded: "true", reason: "r" },
    { excluded: true, reason: "" },
    { excluded: false, reason: " ".repeat(10) },
    { excluded: true, reason: "x".repeat(501) },
  ])
    assert.throws(() => setUsageDecision(source, body, "T"));
});

test("编辑保护按表单基线判断，取消离开保留草稿，恢复原值不误报", async () => {
  let values = ["原值"],
    answer = false,
    prompts = 0;
  const guard = createEditGuard({
    values: () => values,
    confirmLeave: async () => {
      prompts++;
      return answer;
    },
  });
  guard.reset();
  assert.equal(await guard.allowLeave(), true);
  assert.equal(prompts, 0);
  values = ["修改"];
  assert.equal(guard.dirty(), true);
  assert.equal(await guard.allowLeave(), false);
  assert.equal(guard.dirty(), true);
  answer = true;
  assert.equal(await guard.allowLeave(), true);
  values = ["原值"];
  assert.equal(guard.dirty(), false);
  assert.equal(await guard.allowLeave(), true);
  values = ["已保存"];
  guard.reset();
  assert.equal(guard.dirty(), false);
  assert.equal(prompts, 2);
});
