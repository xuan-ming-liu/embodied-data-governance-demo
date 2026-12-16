import { parseManifest, safePath, MAX_MANIFEST_BYTES } from "../domain/import.js";

export async function readImport(files, isDirectory) {
  const list = [...files];
  if (list.length > 20000)
    throw new Error("当前浏览器版本每次最多登记 20,000 个文件，请拆分目录。");
  const inventory = new Map();
  if (isDirectory) {
    let directory;
    for (const file of list) {
      const [root, ...parts] = safePath(file.webkitRelativePath).split('/');
      if (!root || !parts.length || (directory && root !== directory)) {
        throw new Error('目录文件必须来自同一个根目录。');
      }
      directory = root;
      const path = parts.join('/');
      if (inventory.has(path)) throw new Error(`目录包含重复路径：${path}`);
      inventory.set(path, file);
    }
  } else if (list.length !== 1) {
    throw new Error('请选择一个 JSON 清单文件。');
  }
  const manifest = isDirectory ? inventory.get("manifest.json") : list[0];
  if (!manifest)
    throw new Error("所选目录根部需要 manifest.json。可以先下载清单模板。");
  if (manifest.size > MAX_MANIFEST_BYTES)
    throw new Error("清单超过 2 MB，请缩小输入范围；视频不会读入内存。");
  let source;
  try {
    source = await manifest.text();
  } catch {
    throw new Error('无法读取所选清单，请确认文件仍可访问并重新选择。原工作区未更新。');
  }
  let parsed;
  try {
    parsed = JSON.parse(source);
  } catch {
    throw new Error("清单不是有效的 JSON 文件。请检查引号、逗号和括号；不支持直接导入 HDF5、Parquet 或视频，请先转换为项目清单。");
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
