// Local review only. The public auction has its own static root.
const { createServer } = require('node:http');
const { readFile } = require('node:fs');
const { join, extname } = require('node:path');
function preview(path) {
  if (path === '/review/build/viewer.js') return true;
  if (!/^\/review\/build\/[a-z]+\.js$/.test(path)) return false;
  // New rigs are published in batches while the local reviewer stays open.
  delete require.cache[require.resolve('./review/catalog.js')];
  return require('./review/catalog.js').some(({ name, rigged }) =>
    rigged && path === '/review/build/' + name.toLowerCase() + '.js');
}
const { sites } = require('../tools/mesh-lab/habitat-roster.mjs');
const habitatPages = new Set(Object.keys(sites).map(name => '/review/' + name.toLowerCase() + '.html'));
const types = {
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
};
// Read the current artwork on each request so a refresh picks up replacements.
const allowed = /^\/(?:review\/(?:index\.html|habitat-nav\.css|catalog\.js|review\.(?:css|js)|stages\/[a-z0-9-]+\.webp)|public\/(?:forest\/[a-z-]+\.webp|clearing\/understory\.webp|coast\/(?:habitat\.css|[a-z_-]+\.webp)|art\/[a-zA-Z0-9-]+\.(?:png|webp)|type\/[a-z-]+\.woff2))$/;
const app = createServer((req, res) => {
  if (!['localhost:4198', '127.0.0.1:4198'].includes(req.headers.host) || req.method !== 'GET')
    return res.writeHead(403).end();
  if (req.url === '/') return res.writeHead(302, { Location: '/review/index.html' }).end();
  const path = req.url.split('?', 1)[0];
  // Chrome probes the reviewed origin for a workspace mapping. Offer none.
  if (path === '/.well-known/appspecific/com.chrome.devtools.json')
    return res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end('{}');
  if (!habitatPages.has(path) && !allowed.test(path) && !preview(path)) return res.writeHead(404).end();
  const file = habitatPages.has(path) ? '/review/habitat.html' : path;
  readFile(join(__dirname, file), (error, data) => {
    if (error) return res.writeHead(404).end();
    res.writeHead(200, {
      'Content-Type': types[extname(path)],
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "default-src 'self'; frame-ancestors 'none'; connect-src 'self' blob:; img-src 'self' blob:; base-uri 'none'",
    });
    res.end(data);
  });
});
app.listen(4198, '127.0.0.1', () => console.log('Komodo · concept review at http://127.0.0.1:4198/'));
