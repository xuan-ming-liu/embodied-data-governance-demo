import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const info = JSON.parse(await readFile('dist/build-info.json', 'utf8'));
const expected = new Set([...info.files.map(f => f.path), '.nojekyll', 'build-info.json']);
if (!expected.has('README.md')) {
  throw new Error('发布仓库缺少 README.md。');
}
const readme = await readFile('dist/README.md', 'utf8');
for (const match of readme.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) {
  if (!expected.has(match[1])) {
    throw new Error(`公开 README 引用的图片未打包：${match[1]}`);
  }
}

async function walk(path = '') {
  for (const entry of await readdir(`dist/${path}`, {
    withFileTypes: true
  })) {
    const file = path + entry.name;
    if (entry.isDirectory()) {
      await walk(file + '/');
    } else {
      if (!expected.delete(file)) {
        throw new Error(`非白名单发布文件：${file}`);
      }
      if (/\.map$|(?:^|\/)(?:tests|docs|scripts|\.git|node_modules|\.env)(?:\/|$)/.test(file)) {
        throw new Error(`禁止发布文件：${file}`);
      }
      const record = info.files.find(f => f.path === file);
      if (record && record.sha256 !== createHash('sha256').update(await readFile(`dist/${file}`)).digest('hex')) {
        throw new Error(`构建文件已变更：${file}`);
      }
    }
  }
}
await walk();
if (expected.size) {
  throw new Error(`发布文件缺失：${[...expected].join(', ')}`);
}
console.log('Release whitelist and content hashes verified.');
