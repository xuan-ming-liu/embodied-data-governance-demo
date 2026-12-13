import { readFile, writeFile, mkdir, rm, copyFile } from 'node:fs/promises';
import { dirname, resolve, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const root = process.cwd(), out = resolve('dist');
await rm(out, {
  recursive: true,
  force: true
});
await mkdir(out, {
  recursive: true
});
const files = new Set(['index.html', 'src/styles.css']);
// Explicitly reviewed public documentation. Do not copy the docs directory.
const publicFiles = new Map([
  ['README.md', 'docs/pages-readme.md'],
  ['assets/readme/catalog.jpg', 'docs/images/catalog.jpg'],
  ['assets/readme/episode.jpg', 'docs/images/episode.jpg'],
  ['assets/readme/quality.jpg', 'docs/images/quality.jpg'],
  ['assets/readme/processing.jpg', 'docs/images/processing.jpg'],
]);

async function collect(file) {
  if (files.has(file)) {
    return;
  }
  files.add(file);
  const source = await readFile(file, 'utf8');
  for (const match of source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) {
    if (!match[1].startsWith('.')) {
      throw new Error(`发布产物不能依赖未打包的模块：${match[1]}`);
    }
    const imported = relative(root, resolve(dirname(file), match[1]));
    if (!imported.startsWith('src/')) {
      throw new Error(`禁止发布范围外导入：${imported}`);
    }
    await collect(imported);
  }
}
await collect('src/app.js');
for (const file of publicFiles.keys()) files.add(file);
const manifest = [];
for (const file of [...files].sort()) {
  const destination = resolve(out, file);
  await mkdir(dirname(destination), {
    recursive: true
  });
  await copyFile(publicFiles.get(file) || file, destination);
  manifest.push({
    path: file,
    sha256: createHash('sha256').update(await readFile(destination)).digest('hex')
  });
}
let revision = 'uncommitted';
let sourceDirty = null;
try {
  revision = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
    encoding: 'utf8'
  }).trim();
  sourceDirty = Boolean(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim());
} catch {
  /* Archives may have no Git metadata. */
}
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
await writeFile(resolve(out, 'build-info.json'), JSON.stringify({
  version: pkg.version,
  sourceRevision: revision,
  sourceDirty,
  generatedAt: new Date().toISOString(),
  files: manifest
}, null, 2) + '\n');
await writeFile(resolve(out, '.nojekyll'), '');
console.log(`Built ${manifest.length} release files including public README and screenshots. No internal docs, fixtures, tests or source maps.`);
