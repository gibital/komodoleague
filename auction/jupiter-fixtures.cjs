// Test binaries from Jupiter's public AMM repository. Only load pinned hashes into LiteSVM.
const { createHash } = require('node:crypto');
const { existsSync, readFileSync } = require('node:fs');
const { mkdir, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const directory = join(__dirname, '../artifacts/jupiter');
const revision = 'cc068c9d1df0060c62f9a8a4fc37ea13ea7b9b39';
const hashes = {
  'whirlpool.so': '219b75e84661e6011dd12f7dbfc9e06357c45751f7d4641fc8bddd3bf829d3c4',
  'jupiter_v6.so': 'a34a851815fa90fc17d65e3417e8ef5debe45ca46b0c9cd5613e2d1f8f87a25f',
  'orca_v2.so': '86bf92b3e6c73fd0c30019d23f4b55457bf6e61a31563c545a0893d2897b4e52',
};
function check(name, bytes) {
  if (createHash('sha256').update(bytes).digest('hex') !== hashes[name])
    throw Error('Unexpected test binary ' + name);
  return bytes;
}
function defaultDirectory() {
  return Object.keys(hashes).some((name) => name !== 'whirlpool.so' && existsSync(join(directory, name))) ? directory : null;
}
function load(dir, name) {
  return check(name, readFileSync(join(dir, name)));
}
async function fetchFixtures() {
  await mkdir(directory, { recursive: true });
  for (const name of Object.keys(hashes)) {
    if (name === 'whirlpool.so') {
      const response = await fetch('https://api.devnet.solana.com',{
        method:'POST',headers:{'content-type':'application/json'},signal:AbortSignal.timeout(30000),
        body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getAccountInfo',params:[
          'CtXfPzz36dH5Ws4UYKZvrQ1Xqzn42ecDW6y8NKuiN8nD',{encoding:'base64'}]})});
      const account = (await response.json()).result?.value;
      if (!account?.data?.[0]) throw Error('Whirlpool program data unavailable');
      // Upgradeable loader ProgramData header.
      await writeFile(join(directory,name),check(name,Buffer.from(account.data[0],'base64').subarray(45)));
      console.log('Verified '+name);
      continue;
    }
    const url =
      'https://raw.githubusercontent.com/jup-ag/jupiter-amm-implementation/' +
      revision +
      '/jupiter-core/tests/fixtures/' +
      name;
    const response = await fetch(url, { signal: AbortSignal.timeout(30000), redirect: 'error' });
    if (!response.ok) throw Error('Fixture unavailable: ' + name);
    const bytes = check(name, Buffer.from(await response.arrayBuffer()));
    await writeFile(join(directory, name), bytes);
    console.log('Verified ' + name);
  }
}
if (require.main === module)
  fetchFixtures().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
module.exports = { defaultDirectory, load };
