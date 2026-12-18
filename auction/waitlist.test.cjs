const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { DatabaseSync } = require('node:sqlite');
const { createServer } = require('./server.cjs');

const signup = { handle: 'https://x.com/Komodo_2', email: 'TEST+1@example.com' };
const wallet = '11111111111111111111111111111111';
test('hosted signup stays closed until both mail and persistent storage are configured', async t => {
  for (const [waitlistDirectory, waitlistTransport, closed] of [
    ['', {send: async () => {}}, true], ['/data/beta-waitlist', null, true],
    ['/data/beta-waitlist', {send: async () => {}}, false],
  ]) {
    const server = createServer({ domain: 'komodoleague.com', x: {}, waitlistDirectory, waitlistTransport });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    for (const path of ['/demo', '/waitlist', '/waitlist/']) {
      const page = await new Promise((resolve, reject) => {
        require('node:http').get({ hostname:'127.0.0.1', port:server.address().port, path,
          headers:{host:'komodoleague.com'} }, response => {
          let body = '';
          response.setEncoding('utf8');
          response.on('data', chunk => body += chunk);
          response.on('end', () => resolve(body));
        }).on('error', reject);
      });
      assert.match(page, /<html lang="en"/);
      assert.equal(page.includes('data-waitlist="closed"'), closed);
    }
  }
});

async function fixture(t, options = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'komodo-optin-'));
  const inbox = [];
  let now = 1700000000, server, url;
  async function close() {
    if (server) await new Promise(resolve => server.close(resolve));
  }
  t.after(async () => { await close(); rmSync(directory, { recursive: true, force: true }); });
  async function restart() {
    await close();
    server = createServer({
      x: {}, clock: () => now, waitlistDirectory: directory,
      waitlistTransport: { send: async message => inbox.push(message) }, ...options,
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    url = 'http://127.0.0.1:' + server.address().port;
  }
  await restart();
  async function post(data, path = '', origin = url) {
    const res = await fetch(url + '/api/waitlist' + path, { method: 'POST', headers: {
      origin, 'content-type': 'application/json',
    }, body: typeof data === 'string' ? data : JSON.stringify(data) });
    assert.equal(res.headers.get('set-cookie'), null);
    return { status: res.status, body: await res.json() };
  }
  const file = join(directory, 'signups.sqlite');
  return {
    inbox, restart, post, file, advance: seconds => now += seconds,
    get: path => fetch(url + path),
    verify: token => post({ token }, '/confirm'),
    token: (n = 0) => inbox[n].text.match(/#confirm=([a-f0-9]{64})/)[1],
    rows(table) {
      const db = new DatabaseSync(file, { readOnly: true });
      try { return db.prepare('SELECT * FROM ' + table).all().map(row => ({ ...row })); }
      finally { db.close(); }
    },
  };
}

test('signup survives a restart, requires explicit confirmation, consumes all links once and never replaces details', async t => {
  const f = await fixture(t);
  for (const path of ['/waitlist','/waitlist/','/waitlist.js','/waitlist.css','/art/arena.webp']) {
    const res = await f.get(path);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('set-cookie'), null);
    await res.arrayBuffer();
  }
  const accepted = { status: 200, body: { ok: true } };
  assert.deepEqual(await f.post(signup), accepted);
  assert.equal(f.inbox[0].to, 'test+1@example.com');
  assert.match(f.inbox[0].html, /@Komodo_2/);
  const token = f.token();
  assert.equal(readFileSync(f.file).includes(token), false);
  await f.get('/waitlist#confirm=' + token);
  assert.equal(f.rows('confirmed').length, 0);
  assert.deepEqual(await f.post(signup), accepted);
  assert.equal(f.inbox.length, 1);
  f.advance(61);
  assert.deepEqual(await f.post({ ...signup, handle: 'other', wallet }), accepted);
  await f.restart();
  assert.equal((await f.verify('f'.repeat(64))).status, 400);
  assert.deepEqual(await f.verify(token), accepted);
  assert.equal((await f.verify(token)).status, 400);
  assert.equal((await f.verify(f.token(1))).status, 400);
  assert.deepEqual(await f.post({ ...signup, handle: 'other', wallet }), accepted);
  assert.equal(f.inbox.length, 2);
  assert.deepEqual(f.rows('pending'), []);
  assert.deepEqual(f.rows('confirmed'), [{ email:'test+1@example.com', handle:'Komodo_2', wallet:null,
    requested:1700000000, confirmed:1700000061 }]);
});

test('validates each field and origin, does not leak requests, tokens or signups', async t => {
  const f = await fixture(t);
  assert.equal((await f.post(signup, '', 'https://evil.example')).status, 400);
  assert.equal((await f.post('private value')).body.error, 'Invalid signup request.');
  for (const [field, value] of [['handle','@'],['handle','@bad name'],['email','bad@'],['email','a..b@test.com'],['wallet','22222222222222222222222222222222'],['wallet',{}]]) {
    assert.equal((await f.post({ ...signup, [field]:value })).body.field, field);
  }
  for (const path of ['/api/waitlist','/api/waitlist/confirm','/signups.sqlite','/../signups.sqlite'])
    assert.equal((await f.get(path)).status, 404);
  await f.post({ ...signup, website: 'spam' });
  assert.equal(f.inbox.length, 0);
  await f.post({ ...signup, handle: '@dragon', wallet });
  assert.equal((await f.verify(f.token())).status, 200);
  assert.equal(f.rows('confirmed')[0].wallet, wallet);
});

test('limits requests per address, expires pending data and rejects stale links', async t => {
  const f = await fixture(t);
  for (let i=0; i<4; i++) {
    await f.post(signup);
    f.advance(61);
  }
  assert.equal(f.inbox.length, 3);
  f.advance(86400);
  assert.equal((await f.verify(f.token(2))).status, 400);
  assert.deepEqual(f.rows('pending'), []);
  for (let i=0; i<11; i++) await f.post({});
  assert.equal((await f.post(signup)).status, 429);
  f.advance(301);
  assert.equal((await f.post(signup)).status, 200);
});

test('missing SMTP or storage and rejected delivery cannot create a signup', async t => {
  for (const opts of [{ waitlistTransport: null }, { waitlistDirectory: '' }]) {
    const f = await fixture(t, opts);
    assert.equal((await f.post(signup)).status, 503);
  }
  const f = await fixture(t, { waitlistTransport: { send: async () => { throw Error('failed'); } } });
  assert.equal((await f.post(signup)).status, 503);
  assert.deepEqual(f.rows('pending'), []);
  assert.deepEqual(f.rows('confirmed'), []);
});
