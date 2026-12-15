// Runs only unsigned local simulations; it neither signs nor broadcasts transactions.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { LiteSVM, FailedTransactionMetadata } = require('litesvm');
const { getTransactionDecoder } = require('@solana/kit');
const { PublicKey, SystemProgram, Transaction, TransactionInstruction, ComputeBudgetProgram } = require('@solana/web3.js');
const { AccountLayout, TOKEN_PROGRAM_ID } = require('@solana/spl-token');
const { quoteRaydiumSnapshot, RAYDIUM_CPMM_COMPARISON } = require('../../mobile/src/raydiumQuote.ts');
const { DEVNET_USDC } = require('../../mobile/src/devnetTokens.ts');
const [fixturePath, programPath] = process.argv.slice(2);
if (process.argv.length !== 4) throw Error('Usage: node tests/vault/simulate-comparison.cjs POOL_JSON PROGRAM_SO');
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
const bytes = readFileSync(programPath);
if (fixture.program !== RAYDIUM_CPMM_COMPARISON.toBase58() || createHash('sha256').update(bytes).digest('hex') !== fixture.programSha256 || !Array.isArray(fixture.items) || fixture.items.length !== 7) throw Error('Invalid capture');
const svm = new LiteSVM().withSigverify(false);
svm.addProgram(RAYDIUM_CPMM_COMPARISON.toBase58(), bytes);
for (const item of fixture.items) { const data = Buffer.from(item.data, 'base64'); svm.setAccount({ address: item.address, programAddress: item.owner, lamports: BigInt(item.lamports), executable: item.executable, data, space: BigInt(data.length) }); }
const [pool, config, pool0, pool1, mint0, mint1, observation] = fixture.items.map(item => new PublicKey(item.address));
const infos = fixture.items.map(item => ({ owner: new PublicKey(item.owner), executable: item.executable, data: Buffer.from(item.data, 'base64') }));
assert.ok(mint0.equals(DEVNET_USDC) || mint1.equals(DEVNET_USDC));
const native = new PublicKey('So11111111111111111111111111111111111111112');
assert.ok(mint0.equals(native) || mint1.equals(native));
const owner = new PublicKey(new Uint8Array(32).fill(91)), source = new PublicKey(new Uint8Array(32).fill(92)), destination = new PublicKey(new Uint8Array(32).fill(93));
const authority = PublicKey.findProgramAddressSync([Buffer.from('vault_and_lp_mint_auth_seed')], RAYDIUM_CPMM_COMPARISON)[0];
svm.setAccount({ address: owner.toBase58(), programAddress: SystemProgram.programId.toBase58(), lamports: 10000000000n, executable: false, data: Buffer.alloc(0), space: 0n });
const clock = svm.getClock(); clock.unixTimestamp = BigInt(fixture.capturedUnixSeconds); clock.slot = BigInt(fixture.slot); svm.setClock(clock);
const snapshot = { pool, poolAccount: infos[0], configAddress: config, config: infos[1], vaultAddresses: [pool0,pool1], vaults: [infos[2],infos[3]], mintAddresses: [mint0,mint1], mints: [infos[4],infos[5]], chainTime: clock.unixTimestamp, slot: fixture.slot };
const meta = (pubkey, isSigner, isWritable) => ({ pubkey, isSigner, isWritable });
function tokenAccount(address, mint, balance) {
 const data = Buffer.alloc(AccountLayout.span), nativeAccount = mint.equals(native), rent = svm.minimumBalanceForRentExemption(BigInt(data.length));
 AccountLayout.encode({ mint, owner, amount: balance, delegateOption: 0, delegate: PublicKey.default, state: 1, isNativeOption: nativeAccount ? 1 : 0, isNative: nativeAccount ? rent : 0n, delegatedAmount: 0n, closeAuthorityOption: 0, closeAuthority: PublicKey.default }, data);
 svm.setAccount({ address: address.toBase58(), programAddress: TOKEN_PROGRAM_ID.toBase58(), lamports: rent + (nativeAccount ? balance : 0n), executable: false, data, space: BigInt(data.length) });
}
function simulate(inputMint, outputMint, amount, minimum) {
 tokenAccount(source, inputMint, amount * 2n); tokenAccount(destination, outputMint, 0n);
 const inputIs0 = inputMint.equals(mint0), data = Buffer.alloc(24);
 Buffer.from([143,190,90,218,196,30,51,222]).copy(data); data.writeBigUInt64LE(amount,8); data.writeBigUInt64LE(minimum,16);
 const ix = new TransactionInstruction({ programId: RAYDIUM_CPMM_COMPARISON, keys: [meta(owner,true,false),meta(authority,false,false),meta(config,false,false),meta(pool,false,true),meta(source,false,true),meta(destination,false,true),meta(inputIs0 ? pool0 : pool1,false,true),meta(inputIs0 ? pool1 : pool0,false,true),meta(TOKEN_PROGRAM_ID,false,false),meta(TOKEN_PROGRAM_ID,false,false),meta(inputMint,false,false),meta(outputMint,false,false),meta(observation,false,true)], data });
 const tx = new Transaction({ feePayer: owner, recentBlockhash: svm.latestBlockhash() }).add(ComputeBudgetProgram.setComputeUnitLimit({units:400000}), ix);
 const serialized = tx.serialize({ requireAllSignatures: false, verifySignatures: false });
 assert.equal(serialized[0], 1); assert.ok(serialized.subarray(1,65).every(byte => byte === 0), 'Simulation must remain unsigned');
 return svm.simulateTransaction(getTransactionDecoder().decode(serialized));
}
for (const [input, output, amount] of [[DEVNET_USDC,native,1000000n],[DEVNET_USDC,native,10000000n],[DEVNET_USDC,native,25000000n],[DEVNET_USDC,native,50000000n],[native,DEVNET_USDC,10000000n],[native,DEVNET_USDC,100000000n],[native,DEVNET_USDC,1000000000n]]) {
 const expected = quoteRaydiumSnapshot(snapshot, input, amount, 100, RAYDIUM_CPMM_COMPARISON);
 const result = simulate(input, output, amount, expected.minimumOut);
 if (result instanceof FailedTransactionMetadata) throw Error(`Simulation failed: ${result.err()} ${result.meta().logs().join(' | ')}`);
 const post = result.postAccounts().find(account => account.address === destination.toBase58());
 assert.ok(post, 'Missing simulated destination account');
 const actual = AccountLayout.decode(Buffer.from(post.data)).amount;
 assert.equal(actual, expected.estimatedOut, 'Simulated output differs from provisional quote');
 const rejected = simulate(input, output, amount, expected.estimatedOut + 1n);
 assert.ok(rejected instanceof FailedTransactionMetadata, 'Unattainable minimum must fail');
 console.log(JSON.stringify({ input: input.toBase58(), amount: amount.toString(), output: output.toBase58(), simulatedOutput: actual.toString(), priceImpactBps: expected.priceImpactBps, minimumGuard: 'rejected' }));
}
assert.ok(Buffer.from(svm.getAccount(pool.toBase58()).data).equals(infos[0].data), 'Simulation must not change the captured pool state');
console.log(`PASS: unsigned local simulations matched both directions at captured slot ${fixture.slot}; no transaction was signed or broadcast.`);
