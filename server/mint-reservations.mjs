import { decodeBase58 } from './auth.mjs';

// Internal preparation ledger only; no minting endpoint or network transaction.
export class MintReservations {
  constructor(tournaments, winnerArtifacts) {
    this.tournaments = tournaments; this.winnerArtifacts = winnerArtifacts; this.db = tournaments.db;
    this.db.exec(`CREATE TABLE IF NOT EXISTS paper_mint_reservations (
      tournament_id TEXT NOT NULL REFERENCES paper_results(tournament_id), entry_id TEXT NOT NULL REFERENCES paper_entries_v2(id),
      rank INTEGER NOT NULL, recipient TEXT NOT NULL, winner_commitment TEXT NOT NULL, asset_address TEXT NOT NULL UNIQUE,
      metadata_uri TEXT NOT NULL, metadata_sha256 TEXT NOT NULL, image_sha256 TEXT NOT NULL, created_at_ms INTEGER NOT NULL,
      PRIMARY KEY (tournament_id, entry_id), UNIQUE (tournament_id, rank)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS paper_mint_attempts (
      tournament_id TEXT NOT NULL, entry_id TEXT NOT NULL, signature BLOB NOT NULL UNIQUE,
      transaction_bytes BLOB NOT NULL, blockhash TEXT NOT NULL, last_valid_block_height INTEGER NOT NULL, created_at_ms INTEGER NOT NULL,
      PRIMARY KEY (tournament_id, entry_id),
      FOREIGN KEY (tournament_id, entry_id) REFERENCES paper_mint_reservations(tournament_id, entry_id)
    ) STRICT;`);
  }
  get(tournamentId, entryId) {
    const row = this.db.prepare('SELECT * FROM paper_mint_reservations WHERE tournament_id = ? AND entry_id = ?').get(tournamentId, entryId);
    return row ? { mode: 'paper', status: 'prepared', tournamentId: row.tournament_id, entryId: row.entry_id, rank: row.rank, recipient: row.recipient, winnerCommitment: row.winner_commitment, assetAddress: row.asset_address, metadataUri: row.metadata_uri, metadataSha256: row.metadata_sha256, imageSha256: row.image_sha256, createdAtMs: row.created_at_ms } : null;
  }
  reserve({ tournamentId, entryId, assetAddress, metadataUri, metadataSha256, imageSha256, nowMs }) {
    if (typeof tournamentId !== 'string' || typeof entryId !== 'string' || typeof metadataUri !== 'string' || metadataUri.length > 200 || !/^[a-f0-9]{64}$/.test(metadataSha256 || '') || !/^[a-f0-9]{64}$/.test(imageSha256 || '') || !Number.isSafeInteger(nowMs) || nowMs < 0) throw new Error('Invalid mint preparation');
    decodeBase58(assetAddress, 32);
    let uri;
    try { uri = new URL(metadataUri); } catch { throw new Error('Invalid metadata URI'); }
    if (!['https:', 'ipfs:', 'ar:'].includes(uri.protocol) || !uri.hostname || uri.username || uri.password || ['localhost', '127.0.0.1', '[::1]'].includes(uri.hostname)) throw new Error('Invalid metadata URI');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const leaderboard = this.tournaments.getLeaderboard(tournamentId);
      const artifact = this.winnerArtifacts.get(tournamentId)?.artifacts.find(item => item.entryId === entryId);
      const standing = leaderboard?.standings.find(item => item.entryId === entryId);
      if (!artifact || !standing || !Number.isInteger(artifact.rank) || artifact.rank < 1 || artifact.rank > 3 || standing.rank !== artifact.rank || standing.owner !== artifact.wallet || !/^[a-f0-9]{64}$/.test(artifact.commitmentSha256 || '')) throw new Error('Entry is not a frozen winner');
      const existing = this.get(tournamentId, entryId);
      if (existing) {
        if (existing.rank !== artifact.rank || existing.recipient !== artifact.wallet || existing.winnerCommitment !== artifact.commitmentSha256 || existing.assetAddress !== assetAddress || existing.metadataUri !== metadataUri || existing.metadataSha256 !== metadataSha256 || existing.imageSha256 !== imageSha256) throw new Error('Conflicting mint preparation');
        this.db.exec('COMMIT'); return existing;
      }
      this.db.prepare('INSERT INTO paper_mint_reservations VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(tournamentId, entryId, artifact.rank, artifact.wallet, artifact.commitmentSha256, assetAddress, metadataUri, metadataSha256, imageSha256, nowMs);
      const result = this.get(tournamentId, entryId);
      this.db.exec('COMMIT'); return result;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  getAttempt(tournamentId, entryId) {
    const row = this.db.prepare('SELECT * FROM paper_mint_attempts WHERE tournament_id = ? AND entry_id = ?').get(tournamentId, entryId);
    return row ? { tournamentId: row.tournament_id, entryId: row.entry_id, signature: Buffer.from(row.signature), transactionBytes: Buffer.from(row.transaction_bytes), blockhash: row.blockhash, lastValidBlockHeight: row.last_valid_block_height, createdAtMs: row.created_at_ms } : null;
  }
  recordAttempt({ tournamentId, entryId, signature, transactionBytes, blockhash, lastValidBlockHeight, nowMs }) {
    if (!Buffer.isBuffer(signature) || signature.length !== 64 || !Buffer.isBuffer(transactionBytes) || transactionBytes.length < 1 || transactionBytes.length > 1232 || !Number.isSafeInteger(lastValidBlockHeight) || lastValidBlockHeight < 1 || !Number.isSafeInteger(nowMs) || nowMs < 0) throw new Error('Invalid signed attempt');
    decodeBase58(blockhash, 32);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (!this.get(tournamentId, entryId)) throw new Error('Mint reservation missing');
      const existing = this.getAttempt(tournamentId, entryId);
      if (existing) {
        if (!existing.signature.equals(signature) || !existing.transactionBytes.equals(transactionBytes) || existing.blockhash !== blockhash || existing.lastValidBlockHeight !== lastValidBlockHeight) throw new Error('A different mint attempt is already recorded');
        this.db.exec('COMMIT'); return existing;
      }
      this.db.prepare('INSERT INTO paper_mint_attempts VALUES (?, ?, ?, ?, ?, ?, ?)').run(tournamentId, entryId, signature, transactionBytes, blockhash, lastValidBlockHeight, nowMs);
      const result = this.getAttempt(tournamentId, entryId);
      this.db.exec('COMMIT'); return result;
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
}
