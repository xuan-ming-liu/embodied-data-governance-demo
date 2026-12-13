import { createBackup, restoreBackup } from "../server/backup.mjs";

const [command, source, destination, ...extra] = process.argv.slice(2);
if (
  !["create", "restore"].includes(command) ||
  !source ||
  !destination ||
  extra.length
) {
  console.error(
    "用法：npm run service:backup -- create <数据库路径> <新的备份目录>\n      npm run service:backup -- restore <备份目录> <新的数据库路径>",
  );
  process.exitCode = 1;
} else {
  try {
    const result =
      command === "create"
        ? await createBackup(source, destination)
        : await restoreBackup(source, destination);
    console.log(JSON.stringify(result, null, 2));
    console.log(
      "不包含原始媒体。恢复后需核对数据源配置，再切换配置中的 database 路径并重启服务。",
    );
  } catch (error) {
    console.error(`操作失败，未覆盖现有目标：${error.message}`);
    process.exitCode = 1;
  }
}
