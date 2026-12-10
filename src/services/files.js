import { parseManifest, MAX_MANIFEST_BYTES } from "../domain/import.js";

export async function readImport(files, isDirectory) {
  const list = [...files];
  if (list.length > 20000)
    throw new Error("当前浏览器版本每次最多登记 20,000 个文件，请拆分目录。");
  const inventory = new Map();
  if (isDirectory)
    for (const f of list)
      inventory.set(f.webkitRelativePath.split("/").slice(1).join("/"), f);
  const manifest = isDirectory ? inventory.get("manifest.json") : list[0];
  if (!manifest)
    throw new Error("所选目录根部需要 manifest.json。可以先下载清单模板。");
  if (manifest.size > MAX_MANIFEST_BYTES)
    throw new Error("清单超过 2 MB，请缩小输入范围；视频不会读入内存。");
  let parsed;
  try {
    parsed = JSON.parse(await manifest.text());
  } catch {
    throw new Error("清单不是有效的 JSON 文件。");
  }
  return {
    dataset: parseManifest(parsed, isDirectory ? inventory : null),
    inventory,
  };
}

export function download(name, content, type = "application/json") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
