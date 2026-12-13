import { startServiceFixture } from "./service-fixture.mjs";
const fixture = await startServiceFixture(
  Number(process.env.E2E_SERVICE_PORT || 8011),
);
console.log(
  `独立浏览器测试服务：${fixture.base}\n人工夹具目录：run-1、run-2；数据库与现有工作区隔离。Ctrl+C 关闭并清理本次夹具。`,
);
let closing = false;
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, async () => {
    if (closing) return;
    closing = true;
    await fixture.close();
  });
