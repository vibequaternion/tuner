// A tiny static server for development and tests: node tools/serve.mjs [port]
// Serves the site both at / and at /guitar-tuner/, like GitHub Pages does.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BASE = '/guitar-tuner/';
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

const port = Number(process.argv[2] ?? 8080);

createServer(async (request, response) => {
  let path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  if (path.startsWith(BASE)) path = path.slice(BASE.length - 1);
  if (path.endsWith('/')) path += 'index.html';
  try {
    const body = await readFile(join(ROOT, normalize(path)));
    response.writeHead(200, {
      'content-type': TYPES[extname(path)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`http://localhost:${port}/ and http://localhost:${port}${BASE}`);
});
