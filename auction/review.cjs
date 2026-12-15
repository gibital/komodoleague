// Local review only. The public auction has its own static root.
const { createServer } = require('node:http');
const { readFile } = require('node:fs');
const { join, extname } = require('node:path');
const types = {
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
};
// Resolve each request against a fixed set of public paths. New revisions
// can be added while the reviewer is running.
const allowed = /^\/(?:review\/(?:index\.html|catalog\.js|review\.(?:css|js)|stages\/[a-z0-9-]+\.webp)|public\/(?:art\/[a-zA-Z0-9-]+\.(?:png|webp)|type\/[a-z-]+\.woff2))$/;
const app = createServer((req, res) => {
  if (!['localhost:4198', '127.0.0.1:4198'].includes(req.headers.host) || req.method !== 'GET')
    return res.writeHead(403).end();
  if (req.url === '/') return res.writeHead(302, { Location: '/review/index.html' }).end();
  const path = req.url.split('?', 1)[0];
  if (!allowed.test(path)) return res.writeHead(404).end();
  readFile(join(__dirname, path), (error, data) => {
    if (error) return res.writeHead(404).end();
    res.writeHead(200, {
      'Content-Type': types[extname(path)],
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "default-src 'self'; frame-ancestors 'none'; connect-src 'none'; base-uri 'none'",
    });
    res.end(data);
  });
});
app.listen(4198, '127.0.0.1', () => console.log('Komodo · concept review at http://127.0.0.1:4198/'));
