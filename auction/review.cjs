// Local review only. The public auction has its own static root.
const { createServer } = require('node:http');
const { readFileSync, readdirSync } = require('node:fs');
const { join, extname } = require('node:path');
const allowed = new Map();
const types = {
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
};
for (const folder of ['review', 'review/stages', 'public/art', 'public/type']) {
  for (const name of readdirSync(join(__dirname, folder))) {
    if (types[extname(name)]) allowed.set('/' + folder + '/' + name, join(__dirname, folder, name));
  }
}
const app = createServer((req, res) => {
  if (!['localhost:4198', '127.0.0.1:4198'].includes(req.headers.host) || req.method !== 'GET')
    return res.writeHead(403).end();
  if (req.url === '/') return res.writeHead(302, { Location: '/review/index.html' }).end();
  const path = allowed.get(req.url);
  if (!path) return res.writeHead(404).end();
  res.writeHead(200, {
    'Content-Type': types[extname(path)],
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy':
      "default-src 'self'; frame-ancestors 'none'; connect-src 'none'; base-uri 'none'",
  });
  res.end(readFileSync(path));
});
app.listen(4198, '127.0.0.1', () => console.log('Komodo · concept review at http://127.0.0.1:4198/'));
