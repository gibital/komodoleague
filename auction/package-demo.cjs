// Stage only runtime inputs. No repository metadata, operator settings, saved rooms or signers.
const { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync, lstatSync, renameSync, mkdtempSync } = require('node:fs');
const { gzipSync } = require('node:zlib');
const { resolve, join, dirname } = require('node:path');
const { execFileSync } = require('node:child_process');
process.chdir(resolve(__dirname, '..'));
if (!require('./history.cjs').pickHistory(require('./coins.cjs').catalog()))
  throw Error('No complete historical season. Run npm --prefix auction run history after screening markets.');
const out = mkdtempSync(resolve('artifacts/league-package-'));
const copy = (path, target = path) => {
  if (!lstatSync(path).isFile()) throw Error('Expected a regular file at ' + path);
  const dest = join(out, target);
  mkdirSync(dirname(dest), {recursive:true});
  copyFileSync(path, dest);
};
for(const folder of ['auction','tests/vault','tools/winner-render'])
  for (const file of ['package.json','package-lock.json']) copy(folder+'/'+file);
for (const component of ['chain','coins','equities','history','identity','jupiter-fixtures','jupiter','market','perps','portfolio',
  'prices','proof','referendum','operator','rehearsal-store','rivals','seats','server','standings','token-policy','trading',
  'trophies','waitlist','waitlist-domain','waitlist-mail','whirlpool','x','mpc/index']) copy('auction/'+component+'.cjs');
for (const file of ['auction/practice-coins.json','auction/review/catalog.js','auction/review/package.json',
  'auction/review/build/league.mjs','auction/prover/Cargo.lock','auction/prover/Cargo.toml','auction/prover/src/main.rs',
  'auction/prover/target/wasm32-wasip1/release/komodo-proof.wasm','artifacts/mpl-core.so',
  'artifacts/jupiter/whirlpool.so','artifacts/jupiter/orca_v2.so','artifacts/jupiter/jupiter_v6.so',
  'tests/vault/fixtures/devnet-mints.json','tests/vault/program-file.cjs','mobile/src/stageProgress.ts',
  'programs/komodo-auction/target/deploy/komodo_auction.so','programs/komodo-vault/target/deploy/komodo_vault.so',
  'artifacts/auction-history.json','artifacts/auction-markets.json']) copy(file);
if (require('node:fs').existsSync('artifacts/auction-equities.json')) copy('artifacts/auction-equities.json');
for(const file of ['trophy','review-roster','review-growth','review-cpu','shared-surface','surface-repair','habitat-face','stage-face'])
  copy('tools/mesh-lab/'+file+'.mjs');
for(const folder of ['auction/public','auction/review/stages']) for(const filename of readdirSync(folder,{recursive:true}))
  if (/^[a-zA-Z0-9_/-]+\.(js|mjs|css|html|woff2|txt|jpg|png|webp)$/.test(filename)) copy(folder+'/'+filename);
for (const {name} of require('./review/catalog.js')) copy('auction/review/build/'+name.toLowerCase()+'.glb');
execFileSync(process.execPath,['tools/mesh-lab/game-thumbnails.mjs',out]);
execFileSync(process.execPath,['tools/mesh-lab/game-pack.mjs',join(out,'auction/review/build')]);
// Compress the shared habitat once, off the request path. Keep the original
// alongside it for clients that do not advertise gzip support.
const builds = join(out, 'auction/review/build');
for (const file of readdirSync(builds)) {
  if (!file.endsWith('.glb') && file !== 'league.mjs') continue;
  const path = join(builds, file);
  writeFileSync(path + '.gz', gzipSync(readFileSync(path), { level: 9 }));
}
copy('auction/Dockerfile.demo','Dockerfile');
writeFileSync(join(out,'railway.json'),JSON.stringify({
  build:{builder:'DOCKERFILE',dockerfilePath:'Dockerfile'},
  deploy:{healthcheckPath:'/health',healthcheckTimeout:120,restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:3}
}));
console.log(out);
