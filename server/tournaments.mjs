import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { executePaperTrade } from './paper-trading.mjs';
import { initialPortfolio, validateAllocations } from './initial-allocation.mjs';
import { rankPortfolios } from './leaderboard.mjs';
import { planRebalance } from './rebalance.mjs';
import { CURRENT_PRICE_POLICY } from './price-policy.mjs';
const KEY = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const ID = /^[A-Za-z0-9_-]{1,80}$/;

// Internal paper ledger. Callers must authenticate wallet ownership separately.
export class TournamentStore {
  constructor(path, snapshotStore) {
    this.snapshots = snapshotStore;
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    this.db.exec(`CREATE TABLE IF NOT EXISTS tournaments (
      id TEXT PRIMARY KEY, bracket_usdc INTEGER NOT NULL, starts_at_ms INTEGER NOT NULL, ends_at_ms INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS tournament_starts (
      tournament_id TEXT PRIMARY KEY REFERENCES tournaments(id), snapshot_id TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS tournament_price_policies (
      tournament_id TEXT PRIMARY KEY REFERENCES tournaments(id), policy TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS paper_entries_v2 (
      id TEXT PRIMARY KEY, tournament_id TEXT NOT NULL REFERENCES tournaments(id), owner TEXT NOT NULL,
      allocations_json TEXT NOT NULL, portfolio_json TEXT, UNIQUE(tournament_id, owner)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS paper_results (
      tournament_id TEXT PRIMARY KEY REFERENCES tournaments(id), snapshot_id TEXT NOT NULL,
      settled_at_ms INTEGER NOT NULL, standings_json TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS paper_rebalances (
      entry_id TEXT NOT NULL REFERENCES paper_entries_v2(id), request_id TEXT NOT NULL,
      snapshot_id TEXT NOT NULL, digest TEXT NOT NULL, executed_at_ms INTEGER NOT NULL,
      PRIMARY KEY (entry_id, request_id)
    ) STRICT;`);
  }
  close() { this.db.close(); }
  createTournament({ id, bracketUsdc, startsAtMs, endsAtMs, pricePolicy = CURRENT_PRICE_POLICY }) {
    if (!ID.test(id || '') || ![50, 100, 250, 500, 1000, 2500, 5000, 10000].includes(bracketUsdc) || !Number.isSafeInteger(startsAtMs) || !Number.isSafeInteger(endsAtMs) || startsAtMs < 0 || endsAtMs <= startsAtMs) throw new Error('Invalid tournament');
    if (pricePolicy !== CURRENT_PRICE_POLICY) throw new Error('Unsupported price policy');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('INSERT INTO tournaments VALUES (?, ?, ?, ?)').run(id, bracketUsdc, startsAtMs, endsAtMs);
      this.db.prepare('INSERT INTO tournament_price_policies VALUES (?, ?)').run(id, pricePolicy);
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  ensureTournament({ id, bracketUsdc, startsAtMs, endsAtMs, pricePolicy = CURRENT_PRICE_POLICY }) {
    const existing = this.db.prepare('SELECT * FROM tournaments WHERE id = ?').get(id);
    if (existing) {
      if (existing.bracket_usdc !== bracketUsdc || existing.starts_at_ms !== startsAtMs || existing.ends_at_ms !== endsAtMs || this.pricePolicy(id) !== pricePolicy) throw new Error('Tournament configuration mismatch');
      return;
    }
    this.createTournament({ id, bracketUsdc, startsAtMs, endsAtMs, pricePolicy });
  }
  pricePolicy(tournamentId) { return this.db.prepare('SELECT policy FROM tournament_price_policies WHERE tournament_id = ?').get(tournamentId)?.policy ?? null; }
  assertSnapshotPolicy(tournamentId, snapshotId) {
    const policy = this.pricePolicy(tournamentId), snapshot = this.snapshots.get(snapshotId);
    if (!policy || !snapshot || snapshot.source !== policy) throw new Error('Tournament price policy mismatch');
    return snapshot;
  }
  createEntry({ tournamentId, owner, allocations, nowMs }) {
    const tournament = this.db.prepare('SELECT * FROM tournaments WHERE id = ?').get(tournamentId);
    if (!tournament || !this.pricePolicy(tournamentId) || typeof owner !== 'string' || !KEY.test(owner) || !Number.isSafeInteger(nowMs) || nowMs < 0 || nowMs >= tournament.starts_at_ms) throw new Error('Invalid or closed registration');
    validateAllocations(tournament.bracket_usdc, allocations);
    const id = randomUUID();
    this.db.prepare('INSERT INTO paper_entries_v2 VALUES (?, ?, ?, ?, NULL)').run(id, tournamentId, owner, JSON.stringify(allocations));
    return id;
  }
  getEntry(id, owner) {
    const entry = this.db.prepare('SELECT e.*, t.starts_at_ms, t.ends_at_ms, t.bracket_usdc FROM paper_entries_v2 e JOIN tournaments t ON t.id = e.tournament_id WHERE e.id = ? AND e.owner = ?').get(id, owner);
    return entry ? { id: entry.id, tournamentId: entry.tournament_id, pricePolicy: this.pricePolicy(entry.tournament_id), owner: entry.owner, bracketUsdc: entry.bracket_usdc, startsAtMs: entry.starts_at_ms, endsAtMs: entry.ends_at_ms, allocations: JSON.parse(entry.allocations_json), portfolio: entry.portfolio_json ? JSON.parse(entry.portfolio_json) : null } : null;
  }
  listEntries(owner) {
    const ids = this.db.prepare('SELECT id FROM paper_entries_v2 WHERE owner = ? ORDER BY rowid DESC LIMIT 100').all(owner);
    return ids.map(row => this.getEntry(row.id, owner));
  }
  pendingStarts(nowMs) {
    if (!Number.isSafeInteger(nowMs) || nowMs < 0) throw new Error('Invalid time');
    const rows = this.db.prepare(`SELECT t.id, t.bracket_usdc, t.starts_at_ms, t.ends_at_ms, s.snapshot_id
      FROM tournaments t LEFT JOIN tournament_starts s ON s.tournament_id = t.id
      WHERE t.starts_at_ms <= ? AND t.ends_at_ms > ?
      AND EXISTS (SELECT 1 FROM paper_entries_v2 e WHERE e.tournament_id = t.id AND e.portfolio_json IS NULL)`).all(nowMs, nowMs);
    return rows.map(row => ({ id: row.id, bracketUsdc: row.bracket_usdc, startsAtMs: row.starts_at_ms, endsAtMs: row.ends_at_ms, snapshotId: row.snapshot_id ?? null, pricePolicy: this.pricePolicy(row.id) }));
  }
  pendingEntries(tournamentId) {
    return this.db.prepare('SELECT id, owner, allocations_json FROM paper_entries_v2 WHERE tournament_id = ? AND portfolio_json IS NULL ORDER BY id').all(tournamentId)
      .map(row => ({ id: row.id, owner: row.owner, allocations: JSON.parse(row.allocations_json) }));
  }
  pendingFinishes(nowMs) {
    if (!Number.isSafeInteger(nowMs) || nowMs < 0) throw new Error('Invalid time');
    return this.db.prepare(`SELECT t.id, t.ends_at_ms FROM tournaments t
      WHERE t.ends_at_ms <= ? AND NOT EXISTS (SELECT 1 FROM paper_results r WHERE r.tournament_id = t.id)
      AND EXISTS (SELECT 1 FROM paper_entries_v2 e WHERE e.tournament_id = t.id)`).all(nowMs)
      .map(row => ({ id: row.id, endsAtMs: row.ends_at_ms, pricePolicy: this.pricePolicy(row.id) }));
  }
  settlementMints(tournamentId) {
    const rows = this.db.prepare('SELECT allocations_json FROM paper_entries_v2 WHERE tournament_id = ?').all(tournamentId);
    return [...new Set(rows.flatMap(row => JSON.parse(row.allocations_json).map(a => a.mint)))].sort();
  }
  settle({ tournamentId, snapshotId, nowMs }) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const tournament = this.db.prepare('SELECT * FROM tournaments WHERE id = ?').get(tournamentId);
      if (!tournament || !Number.isSafeInteger(nowMs) || nowMs < tournament.ends_at_ms) throw new Error('Tournament is not finished');
      if (this.db.prepare('SELECT 1 FROM paper_results WHERE tournament_id = ?').get(tournamentId)) throw new Error('Tournament already settled');
      const snapshot = this.assertSnapshotPolicy(tournamentId, snapshotId);
      if (!snapshot || snapshot.fetchedAtMs > nowMs) throw new Error('Settlement snapshot unavailable');
      const entries = this.db.prepare('SELECT id, owner, portfolio_json FROM paper_entries_v2 WHERE tournament_id = ?').all(tournamentId)
        .map(row => ({ id: row.id, owner: row.owner, portfolio: row.portfolio_json ? JSON.parse(row.portfolio_json) : null }));
      const standings = rankPortfolios(tournament.bracket_usdc, entries, snapshot, tournament.ends_at_ms);
      this.db.prepare('INSERT INTO paper_results VALUES (?, ?, ?, ?)').run(tournamentId, snapshotId, nowMs, JSON.stringify(standings));
      this.db.exec('COMMIT');
      return { tournamentId, snapshotId, settledAtMs: nowMs, standings };
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  getLeaderboard(tournamentId) {
    const row = this.db.prepare('SELECT * FROM paper_results WHERE tournament_id = ?').get(tournamentId);
    return row ? { tournamentId: row.tournament_id, pricePolicy: this.pricePolicy(row.tournament_id), snapshotId: row.snapshot_id, settledAtMs: row.settled_at_ms, standings: JSON.parse(row.standings_json), mode: 'paper' } : null;
  }
  listLeaderboards(before = null) {
    let anchor = null;
    if (before !== null) {
      if (typeof before !== 'string' || !ID.test(before)) throw new Error('Invalid archive cursor');
      anchor = this.db.prepare('SELECT t.id, t.ends_at_ms FROM tournaments t JOIN paper_results r ON r.tournament_id = t.id WHERE t.id = ?').get(before);
      if (!anchor) throw new Error('Unknown archive cursor');
    }
    const rows = anchor
      ? this.db.prepare(`SELECT t.id, t.bracket_usdc, t.starts_at_ms, t.ends_at_ms, r.settled_at_ms FROM tournaments t JOIN paper_results r ON r.tournament_id = t.id WHERE t.ends_at_ms < ? OR (t.ends_at_ms = ? AND t.id > ?) ORDER BY t.ends_at_ms DESC, t.id ASC LIMIT 21`).all(anchor.ends_at_ms, anchor.ends_at_ms, anchor.id)
      : this.db.prepare(`SELECT t.id, t.bracket_usdc, t.starts_at_ms, t.ends_at_ms, r.settled_at_ms FROM tournaments t JOIN paper_results r ON r.tournament_id = t.id ORDER BY t.ends_at_ms DESC, t.id ASC LIMIT 21`).all();
    const items = rows.slice(0, 20).map(row => ({ id: row.id, bracketUsdc: row.bracket_usdc, startsAtMs: row.starts_at_ms, endsAtMs: row.ends_at_ms, settledAtMs: row.settled_at_ms }));
    return { mode: 'paper', tournaments: items, nextCursor: rows.length > 20 ? items.at(-1).id : null };
  }
  bindStartSnapshot(tournamentId, snapshotId, nowMs) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const t = this.db.prepare('SELECT * FROM tournaments WHERE id = ?').get(tournamentId);
      const existing = this.db.prepare('SELECT snapshot_id FROM tournament_starts WHERE tournament_id = ?').get(tournamentId);
      if (!t || !Number.isSafeInteger(nowMs) || nowMs < t.starts_at_ms || nowMs >= t.ends_at_ms) throw new Error('Tournament not active');
      if (existing && existing.snapshot_id !== snapshotId) throw new Error('Tournament start snapshot already fixed');
      const snapshot = this.assertSnapshotPolicy(tournamentId, snapshotId);
      if (!snapshot || snapshot.fetchedAtMs > nowMs) throw new Error('Starting snapshot unavailable');
      const entries = this.pendingEntries(tournamentId);
      if (!entries.length && !existing) throw new Error('No pending entries');
      for (const entry of entries) initialPortfolio(t.bracket_usdc, entry.allocations, snapshot, t.starts_at_ms);
      if (!existing) this.db.prepare('INSERT INTO tournament_starts VALUES (?, ?)').run(tournamentId, snapshotId);
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  activateEntry({ entryId, owner, snapshotId, nowMs }) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare('SELECT e.*, t.bracket_usdc, t.starts_at_ms, t.ends_at_ms FROM paper_entries_v2 e JOIN tournaments t ON t.id = e.tournament_id WHERE e.id = ? AND e.owner = ?').get(entryId, owner);
      if (!row || row.portfolio_json || !Number.isSafeInteger(nowMs) || nowMs < row.starts_at_ms || nowMs >= row.ends_at_ms) throw new Error('Entry cannot be activated');
      const existing = this.db.prepare('SELECT snapshot_id FROM tournament_starts WHERE tournament_id = ?').get(row.tournament_id);
      if (existing && existing.snapshot_id !== snapshotId) throw new Error('Tournament start snapshot already fixed');
      const snapshot = this.assertSnapshotPolicy(row.tournament_id, snapshotId);
      if (!snapshot || snapshot.fetchedAtMs > nowMs) throw new Error('Starting snapshot unavailable');
      const portfolio = initialPortfolio(row.bracket_usdc, JSON.parse(row.allocations_json), snapshot, row.starts_at_ms);
      if (!existing) this.db.prepare('INSERT INTO tournament_starts VALUES (?, ?)').run(row.tournament_id, snapshotId);
      this.db.prepare('UPDATE paper_entries_v2 SET portfolio_json = ? WHERE id = ?').run(JSON.stringify(portfolio), entryId);
      this.db.exec('COMMIT');
      return this.getEntry(entryId, owner);
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  executeTrade({ entryId, owner, order, snapshotId, nowMs }) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare('SELECT e.*, t.starts_at_ms, t.ends_at_ms FROM paper_entries_v2 e JOIN tournaments t ON t.id = e.tournament_id WHERE e.id = ? AND e.owner = ?').get(entryId, owner);
      if (!row || !row.portfolio_json || !Number.isSafeInteger(nowMs) || nowMs < row.starts_at_ms || nowMs >= row.ends_at_ms) throw new Error('Entry not found or tournament is not active');
      this.assertSnapshotPolicy(row.tournament_id, snapshotId);
      const quote = this.snapshots.paperQuote(snapshotId, order.inputMint, order.outputMint, nowMs);
      const updated = executePaperTrade(JSON.parse(row.portfolio_json), order, quote, nowMs);
      this.db.prepare('UPDATE paper_entries_v2 SET portfolio_json = ? WHERE id = ?').run(JSON.stringify(updated), entryId);
      this.db.exec('COMMIT');
      return this.getEntry(entryId, owner);
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  executeRebalance({ entryId, owner, targets, snapshotId, requestId, expectedDigest, nowMs }) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare('SELECT e.*, t.starts_at_ms, t.ends_at_ms FROM paper_entries_v2 e JOIN tournaments t ON t.id = e.tournament_id WHERE e.id = ? AND e.owner = ?').get(entryId, owner);
      if (!row || !row.portfolio_json || !Number.isSafeInteger(nowMs) || nowMs < row.starts_at_ms || nowMs >= row.ends_at_ms || typeof expectedDigest !== 'string' || !/^[a-f0-9]{64}$/.test(expectedDigest)) throw new Error('Entry not active');
      if (this.db.prepare('SELECT 1 FROM paper_rebalances WHERE entry_id = ? AND request_id = ?').get(entryId, requestId)) throw new Error('Rebalance already executed');
      this.assertSnapshotPolicy(row.tournament_id, snapshotId);
      const plan = planRebalance({ portfolio: JSON.parse(row.portfolio_json), targets, snapshotId, snapshots: this.snapshots, requestId, nowMs });
      if (plan.digest !== expectedDigest) throw new Error('Portfolio or preview changed');
      this.db.prepare('UPDATE paper_entries_v2 SET portfolio_json = ? WHERE id = ?').run(JSON.stringify(plan.portfolio), entryId);
      this.db.prepare('INSERT INTO paper_rebalances VALUES (?, ?, ?, ?, ?)').run(entryId, requestId, snapshotId, plan.digest, nowMs);
      this.db.exec('COMMIT');
      return this.getEntry(entryId, owner);
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
}
