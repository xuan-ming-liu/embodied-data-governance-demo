import { readFile, readdir } from 'node:fs/promises';
import { resolve, relative, dirname } from 'node:path';
const graph = new Map();

async function walk(directory) {
  for (const item of await readdir(directory, {
    withFileTypes: true
  })) {
    const file = `${directory}/${item.name}`;
    if (item.isDirectory()) {
      await walk(file);
    } else
    if (/\.(js|mjs)$/.test(file)) {
      const source = await readFile(file, 'utf8');
      const imports = [...source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map(m => m[1]);
      const edges = imports.filter(p => p.startsWith('.')).map(p => relative(process.cwd(), resolve(dirname(file), p)));
      if (file.startsWith('src/domain/') && (edges.some(p => p.startsWith('src/ui/') || p.startsWith('src/application/') || p.startsWith('src/services/')) || /\b(?:document|window|localStorage|fetch)\b/.test(source.replace(/\/\*[^]*?\*\/|\/\/[^\n]*/g, '')))) {
        throw new Error(`领域层违反依赖边界：${file}`);
      }
      if (file.startsWith('src/ui/') && /\b(?:localStorage|indexedDB|fetch)\s*[.(]/.test(source)) {
        throw new Error(`视图直接访问存储／网络：${file}`);
      }
      if (/\beval\s*\(|new\s+Function\s*\(/.test(source)) {
        throw new Error(`禁止动态执行：${file}`);
      }
      graph.set(file, edges);
    }
  }
}
await walk('src');
await walk('server');
await walk('web-service');
const done = new Set();

function visit(file, path = []) {
  if (path.includes(file)) {
    throw new Error(`循环依赖：${[...path,file].join(' → ')}`);
  }
  if (done.has(file)) {
    return;
  }
  for (const edge of graph.get(file) || []) {
    visit(edge, [...path, file]);
  }
  done.add(file);
}
for (const file of graph.keys()) {
  visit(file);
}
console.log(`Architecture boundaries and dependency cycles checked (${graph.size} modules).`);
