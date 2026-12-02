const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { LiteSVM, FailedTransactionMetadata } = require('litesvm');
const { getTransactionDecoder } = require('@solana/kit');
const { Keypair, PublicKey, SystemProgram, SYSVAR_RENT_PUBKEY, Transaction, TransactionInstruction } = require('@solana/web3.js');
const { MintLayout, AccountLayout, TOKEN_PROGRAM_ID } = require('@solana/spl-token');
const program = new PublicKey('8KGy694nPSYTrA3Pw2iH29KkzHGBBC4S3x7JEeVTEUBS');
const mint = new PublicKey('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU');
const disc = name => createHash('sha256').update(`global:${name}`).digest().subarray(0, 8);
const meta = (pubkey, isSigner, isWritable) => ({ pubkey, isSigner, isWritable });

test('SBF vault unlocks and returns devnet-style tokens exactly at tournament end', () => {
 const svm = new LiteSVM();
 svm.addProgramFromFile(program.toBase58(), path.resolve(__dirname, '../../programs/komodo-vault/target/deploy/komodo_vault.so'));
 const owner = Keypair.generate();
 const operator = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(process.env.KOMODO_TEST_OPERATOR_KEYPAIR || path.resolve(__dirname, '../../.local-keys/komodo-devnet-operator-keypair.json'), 'utf8'))));
 svm.airdrop(owner.publicKey.toBase58(), 5000000000n); svm.airdrop(operator.publicKey.toBase58(), 5000000000n);
 const mintData = Buffer.alloc(MintLayout.span);
 MintLayout.encode({ mintAuthorityOption: 1, mintAuthority: owner.publicKey, supply: 50000000n, decimals: 6, isInitialized: true, freezeAuthorityOption: 0, freezeAuthority: PublicKey.default }, mintData);
 const source = Keypair.generate().publicKey;
 const tokenData = Buffer.alloc(AccountLayout.span);
 AccountLayout.encode({ mint, owner: owner.publicKey, amount: 50000000n, delegateOption: 0, delegate: PublicKey.default, state: 1, isNativeOption: 0, isNative: 0n, delegatedAmount: 0n, closeAuthorityOption: 0, closeAuthority: PublicKey.default }, tokenData);
 for (const [address, data] of [[mint, mintData], [source, tokenData]]) svm.setAccount({ address: address.toBase58(), data, programAddress: TOKEN_PROGRAM_ID.toBase58(), lamports: svm.minimumBalanceForRentExemption(BigInt(data.length)), executable: false, space: BigInt(data.length) });
 const clock = svm.getClock(); clock.unixTimestamp = 1000000n; svm.setClock(clock);
 const start = 1000010n, end = start + 28n * 86400n, id = Buffer.alloc(8); id.writeBigUInt64LE(1n);
 const [tournament] = PublicKey.findProgramAddressSync([Buffer.from('tournament'), id], program);
 const [entry] = PublicKey.findProgramAddressSync([Buffer.from('entry'), owner.publicKey.toBuffer(), id], program);
 const [vault] = PublicKey.findProgramAddressSync([Buffer.from('vault'), entry.toBuffer()], program);
 const instruction = (name, keys, data = Buffer.alloc(0)) => new TransactionInstruction({ programId: program, keys, data: Buffer.concat([disc(name), data]) });
 function send(ix, signer) {
  svm.expireBlockhash();
  const tx = new Transaction({ feePayer: signer.publicKey, recentBlockhash: svm.latestBlockhash() }).add(ix); tx.sign(signer);
  return svm.sendTransaction(getTransactionDecoder().decode(tx.serialize()));
 }
 function success(result) { assert.ok(!(result instanceof FailedTransactionMetadata), result instanceof FailedTransactionMetadata ? String(result.err()) : ''); }
 const config = Buffer.alloc(32); id.copy(config); config.writeBigInt64LE(start, 8); config.writeBigInt64LE(end, 16); config.writeBigUInt64LE(50n, 24);
 success(send(instruction('create_tournament', [meta(operator.publicKey, true, true), meta(tournament, false, true), meta(SystemProgram.programId, false, false)], config), operator));
 success(send(instruction('create_draft', [meta(owner.publicKey, true, true), meta(tournament, false, false), meta(entry, false, true), meta(SystemProgram.programId, false, false)], id), owner));
 const allocation = Buffer.alloc(38); allocation.writeUInt32LE(1); mint.toBuffer().copy(allocation, 4); allocation.writeUInt16LE(10000, 36);
 success(send(instruction('append_allocations', [meta(owner.publicKey, true, false), meta(entry, false, true)], allocation), owner));
 success(send(instruction('deposit', [meta(owner.publicKey, true, true), meta(mint, false, false), meta(source, false, true), meta(entry, false, true), meta(vault, false, true), meta(TOKEN_PROGRAM_ID, false, false), meta(SystemProgram.programId, false, false), meta(SYSVAR_RENT_PUBKEY, false, false)]), owner));
 const withdraw = () => instruction('withdraw', [meta(owner.publicKey, true, true), meta(mint, false, false), meta(entry, false, true), meta(vault, false, true), meta(source, false, true), meta(TOKEN_PROGRAM_ID, false, false)]);
 clock.unixTimestamp = start; svm.setClock(clock);
 assert.ok(send(withdraw(), owner) instanceof FailedTransactionMetadata);
 clock.unixTimestamp = end - 1n; svm.setClock(clock);
 assert.ok(send(withdraw(), owner) instanceof FailedTransactionMetadata);
 clock.unixTimestamp = end; svm.setClock(clock);
 success(send(withdraw(), owner));
 assert.equal(AccountLayout.decode(Buffer.from(svm.getAccount(source.toBase58()).data)).amount, 50000000n);
 assert.equal(svm.getAccount(entry.toBase58()).exists, false);
 assert.equal(svm.getAccount(vault.toBase58()).exists, false);
});
