const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { Connection, Keypair, PublicKey, SystemProgram, SYSVAR_RENT_PUBKEY, SYSVAR_CLOCK_PUBKEY, Transaction, TransactionInstruction, sendAndConfirmTransaction } = require('@solana/web3.js');
const { MintLayout, TOKEN_PROGRAM_ID, getOrCreateAssociatedTokenAccount, mintTo, getAccount } = require('@solana/spl-token');
const mobileVault = require('../../mobile/src/vault.ts');
const recovery = require('../../mobile/src/vaultRecovery.ts');
const vaultContext = require('../../mobile/src/vaultContext.ts');

const program = new PublicKey('8KGy694nPSYTrA3Pw2iH29KkzHGBBC4S3x7JEeVTEUBS');
const mint = new PublicKey('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU');
const programFile = path.resolve(__dirname, '../../programs/komodo-vault/target/deploy/komodo_vault.so');
const disc = name => createHash('sha256').update(`global:${name}`).digest().subarray(0, 8);
const meta = (pubkey, isSigner, isWritable) => ({ pubkey, isSigner, isWritable });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const clockSeconds = async connection => Number((await connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY)).data.readBigInt64LE(32));
const pda = (owner, id) => {
 const idBuffer = Buffer.alloc(8); idBuffer.writeBigUInt64LE(BigInt(id));
 const [entry] = PublicKey.findProgramAddressSync([Buffer.from('entry'), owner.toBuffer(), idBuffer], program);
 const [vault] = PublicKey.findProgramAddressSync([Buffer.from('vault'), entry.toBuffer()], program);
 return { entry, vault, idBuffer };
};
function tournamentPda(id) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(id)); return PublicKey.findProgramAddressSync([Buffer.from('tournament'), b], program)[0]; }
function createTournament(operator, id, start, end, bracket) {
 const idBuffer = Buffer.alloc(8); idBuffer.writeBigUInt64LE(BigInt(id));
 const data = Buffer.alloc(32); idBuffer.copy(data); data.writeBigInt64LE(BigInt(start), 8); data.writeBigInt64LE(BigInt(end), 16); data.writeBigUInt64LE(BigInt(bracket), 24);
 return new TransactionInstruction({ programId: program, keys: [meta(operator, true, true), meta(tournamentPda(id), false, true), meta(SystemProgram.programId, false, false)], data: Buffer.concat([disc('create_tournament'), data]) });
}
function draft(owner, id) {
 return mobileVault.createDraftInstruction(owner, BigInt(id));
}
function append(owner, id, selections) {
 return mobileVault.appendAllocationsInstruction(owner, BigInt(id), selections.map(item => ({ mint: item.mint, basisPoints: item.bps })));
}
function deposit(owner, source, id) {
 return mobileVault.depositInstruction(owner, BigInt(id), source);
}
function withdraw(owner, destination, id) {
 return mobileVault.withdrawInstruction(owner, BigInt(id), destination);
}

test('isolated validator: devnet-mint deposit, cancellation and active lock', { timeout: 90000 }, async () => {
 assert.ok(existsSync(programFile), 'Build the SBF program first');
 const dir = mkdtempSync(path.join(tmpdir(), 'komodo-validator-'));
 const wallet = Keypair.generate(), operator = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(process.env.KOMODO_TEST_OPERATOR_KEYPAIR || path.resolve(__dirname, '../../.local-keys/komodo-devnet-operator-keypair.json'), 'utf8')))), mintData = Buffer.alloc(MintLayout.span);
 assert.equal(operator.publicKey.toBase58(), 'AEdMc3oyj4KzqZBdisr1DMkqM1xqj1pzjJbsdxvyK1uf');
 MintLayout.encode({ mintAuthorityOption: 1, mintAuthority: wallet.publicKey, supply: 0n, decimals: 6, isInitialized: true, freezeAuthorityOption: 0, freezeAuthority: PublicKey.default }, mintData);
 const fixture = path.join(dir, 'mint.json');
 writeFileSync(fixture, JSON.stringify({ pubkey: mint.toBase58(), account: { lamports: 1461600, data: [mintData.toString('base64'), 'base64'], owner: TOKEN_PROGRAM_ID.toBase58(), executable: false, rentEpoch: 0, space: mintData.length } }));
 const validator = spawn('solana-test-validator', ['--reset', '--ledger', path.join(dir, 'ledger'), '--rpc-port', '18899', '--faucet-port', '19900', '--account', mint.toBase58(), fixture, '--bpf-program', program.toBase58(), programFile, '--quiet'], { stdio: ['ignore', 'ignore', 'pipe'] });
 let errorLog = ''; validator.stderr.on('data', chunk => { errorLog += chunk.toString().slice(0, 1000); });
 try {
  const connection = new Connection('http://127.0.0.1:18899', 'confirmed');
  let ready = false;
  for (let i = 0; i < 60; i++) { if (validator.exitCode !== null) throw new Error(`Validator exited: ${errorLog}`); try { await connection.getLatestBlockhash(); ready = true; break; } catch { await delay(500); } }
  assert.ok(ready, `Validator did not start: ${errorLog}`);
  const airdrop = await connection.requestAirdrop(wallet.publicKey, 5_000_000_000); await connection.confirmTransaction(airdrop, 'confirmed');
  const operatorAirdrop = await connection.requestAirdrop(operator.publicKey, 5_000_000_000); await connection.confirmTransaction(operatorAirdrop, 'confirmed');
  const ata = await getOrCreateAssociatedTokenAccount(connection, wallet, mint, wallet.publicKey);
  const stranger = Keypair.generate();
  const strangerAta = await getOrCreateAssociatedTokenAccount(connection, wallet, mint, stranger.publicKey);
  await mintTo(connection, wallet, mint, ata.address, wallet, 150_000_000n);
  const now = await clockSeconds(connection), start = now + 35, end = start + 30 * 86400;
  const send = instruction => sendAndConfirmTransaction(connection, new Transaction().add(instruction), [wallet]);
  const operatorSend = instruction => sendAndConfirmTransaction(connection, new Transaction().add(instruction), [operator]);
  await assert.rejects(send(createTournament(wallet.publicKey, 99, start, end, 50)));
  await operatorSend(createTournament(operator.publicKey, 1, start, end, 50));
  await operatorSend(createTournament(operator.publicKey, 2, start, end, 50));
  await operatorSend(createTournament(operator.publicKey, 3, start, end, 10000));
  // The local validator has its own genesis; substitute only that check while
  // exercising the real RPC account read and on-chain clock.
  const localReader = { getGenesisHash: async () => vaultContext.DEVNET_GENESIS, getMultipleAccountsInfoAndContext: (...args) => connection.getMultipleAccountsInfoAndContext(...args) };
  const initialContext = await vaultContext.readVaultContext(localReader, wallet.publicKey, 1n, 50, [{ mint, basisPoints: 10000 }]);
  assert.equal(initialContext.step, 'create-draft'); assert.equal(initialContext.tournament.startsAt, BigInt(start));
  await send(draft(wallet.publicKey, 1));
  const emptyEntry = recovery.decodeVaultEntry(await connection.getAccountInfo(pda(wallet.publicKey, 1).entry), pda(wallet.publicKey, 1).entry, wallet.publicKey, 1n);
  assert.equal(recovery.nextVaultStep(wallet.publicKey, 1n, 50, [{ mint, basisPoints: 10000 }], emptyEntry).kind, 'append');
  await send(append(wallet.publicKey, 1, [{ mint, bps: 10000 }]));
  const readyEntry = recovery.decodeVaultEntry(await connection.getAccountInfo(pda(wallet.publicKey, 1).entry), pda(wallet.publicKey, 1).entry, wallet.publicKey, 1n);
  assert.equal(recovery.nextVaultStep(wallet.publicKey, 1n, 50, [{ mint, basisPoints: 10000 }], readyEntry).kind, 'ready-to-deposit');
  await send(deposit(wallet.publicKey, ata.address, 1));
  const depositedContext = await vaultContext.readVaultContext(localReader, wallet.publicKey, 1n, 50, [{ mint, basisPoints: 10000 }]);
  assert.equal(depositedContext.step, 'withdraw-available');
  const fundedEntry = recovery.decodeVaultEntry(await connection.getAccountInfo(pda(wallet.publicKey, 1).entry), pda(wallet.publicKey, 1).entry, wallet.publicKey, 1n);
  assert.equal(recovery.nextVaultStep(wallet.publicKey, 1n, 50, [{ mint, basisPoints: 10000 }], fundedEntry).kind, 'funded');
  assert.equal((await getAccount(connection, pda(wallet.publicKey, 1).vault)).amount, 50_000_000n);
  const redirect = withdraw(wallet.publicKey, ata.address, 1);
  redirect.keys[4].pubkey = strangerAta.address;
  await assert.rejects(send(redirect));
  await assert.rejects(send(append(wallet.publicKey, 1, [{ mint, bps: 10000 }])));
  assert.equal((await getAccount(connection, pda(wallet.publicKey, 1).vault)).amount, 50_000_000n);
  await send(withdraw(wallet.publicKey, ata.address, 1));
  assert.equal((await getAccount(connection, ata.address)).amount, 150_000_000n);
  assert.equal(await connection.getAccountInfo(pda(wallet.publicKey, 1).entry), null);
  await send(draft(wallet.publicKey, 2));
  await assert.rejects(send(deposit(wallet.publicKey, ata.address, 2)));
  await send(append(wallet.publicKey, 2, [{ mint, bps: 10000 }]));
  await send(deposit(wallet.publicKey, ata.address, 2));
  await send(draft(wallet.publicKey, 3));
  const choices = [mint, ...Array.from({ length: 99 }, () => Keypair.generate().publicKey)].sort((a, b) => Buffer.compare(a.toBuffer(), b.toBuffer())).map(key => ({ mint: key, bps: 100 }));
  assert.throws(() => append(wallet.publicKey, 3, choices.slice(0, 21)));
  const oversized = Buffer.alloc(4 + 21 * 34); oversized.writeUInt32LE(21);
  choices.slice(0, 21).forEach((item, index) => { item.mint.toBuffer().copy(oversized, 4 + index * 34); oversized.writeUInt16LE(item.bps, 36 + index * 34); });
  await assert.rejects(send(new TransactionInstruction({ programId: program, keys: [meta(wallet.publicKey, true, false), meta(pda(wallet.publicKey, 3).entry, false, true)], data: Buffer.concat([disc('append_allocations'), oversized]) })));
  const chunks = mobileVault.prepareVaultAllocations(10000, choices.map(item => ({ mint: item.mint, basisPoints: item.bps })));
  for (const chunk of chunks) {
   await send(mobileVault.appendAllocationsInstruction(wallet.publicKey, 3n, chunk));
   const partial = recovery.decodeVaultEntry(await connection.getAccountInfo(pda(wallet.publicKey, 3).entry), pda(wallet.publicKey, 3).entry, wallet.publicKey, 3n);
   const step = recovery.nextVaultStep(wallet.publicKey, 3n, 10000, chunks.flat(), partial);
   assert.equal(step.kind, partial.allocations.length === 100 ? 'ready-to-deposit' : 'append');
  }
  const storedDraft = await connection.getAccountInfo(pda(wallet.publicKey, 3).entry);
  assert.equal(storedDraft.data.readUInt32LE(74), 100);
  await mintTo(connection, wallet, mint, ata.address, wallet, 10_000_000_000n);
  await send(deposit(wallet.publicKey, ata.address, 3));
  assert.equal((await getAccount(connection, pda(wallet.publicKey, 3).vault)).amount, 10_000_000_000n);
  for (let i = 0; i < 100 && await clockSeconds(connection) < start; i++) await delay(500);
  assert.ok(await clockSeconds(connection) >= start, 'Validator clock did not advance');
  await assert.rejects(send(withdraw(wallet.publicKey, ata.address, 2)));
  assert.equal((await getAccount(connection, pda(wallet.publicKey, 2).vault)).amount, 50_000_000n);
 } finally {
  validator.kill('SIGTERM');
  await Promise.race([new Promise(resolve => validator.once('exit', resolve)), delay(5000)]);
  if (validator.exitCode === null) validator.kill('SIGKILL');
  rmSync(dir, { recursive: true, force: true });
 }
});
