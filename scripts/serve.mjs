import http from 'node:http';
import { readFile, stat, realpath } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
const value = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index < 0?fallback: process.argv[index + 1];
};
const root = await realpath(resolve(value('--root', '.'))), port = Number(value('--port', '8000'));
const prefix = value('--prefix', '/');
if (!prefix.startsWith('/') || !prefix.endsWith('/')) {
  throw new Error('--prefix 必须以 / 开头和结尾。');
}
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4'
};
const server = http.createServer(async(req, res) => {
  try {
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(405);
      res.end();
      return;
    }
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (!pathname.startsWith(prefix)) {
      throw new Error('Not found');
    }
    const relative = pathname.slice(prefix.length);
    if (relative.split('/').some(segment => segment.startsWith('.'))) {
      throw new Error('Invalid path');
    }
    let file = resolve(root, relative);
    if ((await stat(file)).isDirectory()) {
      file = resolve(file, 'index.html');
    }
    file = await realpath(file);
    if (!file.startsWith(root + sep)) {
      throw new Error('Invalid path');
    }
    const data = await readFile(file);
    res.writeHead(200, {
      'Content-Type': types[extname(file)] || 'application/octet-stream',
      'Content-Length': data.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(req.method === 'HEAD'?undefined: data);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});
server.on('error', error => {
  console.error(error.message);
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => console.log(`Local: http://127.0.0.1:${port}${prefix}`));
