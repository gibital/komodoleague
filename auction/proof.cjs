const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const binary = join(__dirname, 'prover/target/release/komodo-proof');
function prove(input) {
  return JSON.parse(
    execFileSync(binary, [], { input: JSON.stringify(input), encoding: 'utf8', stdio: 'pipe' }),
  );
}
const verifier = 'ZkE1Gama1Proof11111111111111111111111111111';
const blank = '00'.repeat(32);
module.exports = { prove, verifier, blank };
