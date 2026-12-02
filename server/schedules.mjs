import { randomUUID } from 'node:crypto';
import { executePaperTrade } from './paper-trading.mjs';
const UNITS = /^(0|[1-9][0-9]{0,28})$/;

// Paper-only, internal store. Authentication and clock are supplied by the server.
export class PaperSchedules {
  constructor(tournaments, snapshots) {
    this.tournaments = tournaments; this.snapshots = snapshots; this.db = tournaments.db;
    this.db.exec(`CREATE TABLE IF NOT EXISTS paper_schedules (
      id TEXT PRIMARY KEY, entry_id TEXT NOT NULL REFERENCES paper_entries_v2(id), owner TEXT NOT NULL,
      input_mint TEXT NOT NULL, output_mint TEXT NOT NULL, input_units TEXT NOT NULL, min_output_units TEXT NOT NULL,
      due_at_ms INTEGER NOT NULL, expires_at_ms INTEGER NOT NULL, next_attempt_ms INTEGER NOT NULL,
      status TEXT NOT NULL, trade_json TEXT
    ) STRICT;`);
  }
  create({ entryId, owner, inputMint, outputMint, inputUnits, minOutputUnits, dueAtMs, expiresAtMs, nowMs }) {
    const entry = this.tournaments.getEntry(entryId, owner);
    if (!entry?.portfolio || !Number.isSafeInteger(nowMs) || nowMs < entry.startsAtMs || nowMs >= entry.endsAtMs || !Number.isSafeInteger(dueAtMs) || !Number.isSafeInteger(expiresAtMs) || dueAtMs <= nowMs || dueAtMs >= expiresAtMs || expiresAtMs > entry.endsAtMs || inputMint === outputMint || !entry.portfolio.selectedMints.includes(inputMint) || !entry.portfolio.selectedMints.includes(outputMint) || typeof inputUnits !== 'string' || !UNITS.test(inputUnits) || BigInt(inputUnits) === 0n || typeof minOutputUnits !== 'string' || !UNITS.test(minOutputUnits)) throw new Error('Invalid schedule');
    const id = randomUUID();
    this.db.prepare('INSERT INTO paper_schedules VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)').run(id, entryId, owner, inputMint, outputMint, inputUnits, minOutputUnits, dueAtMs, expiresAtMs, dueAtMs, 'pending');
    return this.get(id, owner);
  }
  get(id, owner) {
    const row = this.db.prepare('SELECT * FROM paper_schedules WHERE id = ? AND owner = ?').get(id, owner);
    return row ? this.toPublic(row) : null;
  }
  toPublic(row) { return { id: row.id, entryId: row.entry_id, inputMint: row.input_mint, outputMint: row.output_mint, inputUnits: row.input_units, minOutputUnits: row.min_output_units, dueAtMs: row.due_at_ms, expiresAtMs: row.expires_at_ms, status: row.status, trade: row.trade_json ? JSON.parse(row.trade_json) : null }; }
  list(entryId, owner) {
    if (!this.tournaments.getEntry(entryId, owner)) throw new Error('Entry not found');
    return this.db.prepare('SELECT * FROM paper_schedules WHERE entry_id = ? AND owner = ? ORDER BY due_at_ms DESC LIMIT 100').all(entryId, owner).map(row => this.toPublic(row));
  }
  cancel(id, owner) {
    const result = this.db.prepare("UPDATE paper_schedules SET status = 'cancelled' WHERE id = ? AND owner = ? AND status = 'pending'").run(id, owner);
    if (!result.changes) throw new Error('Schedule cannot be cancelled');
    return this.get(id, owner);
  }
  expire(nowMs) { this.db.prepare("UPDATE paper_schedules SET status = 'expired' WHERE status = 'pending' AND expires_at_ms <= ?").run(nowMs); }
  due(nowMs) {
    this.expire(nowMs);
    return this.db.prepare("SELECT * FROM paper_schedules WHERE status = 'pending' AND due_at_ms <= ? AND next_attempt_ms <= ? AND expires_at_ms > ? ORDER BY due_at_ms, id LIMIT 20").all(nowMs, nowMs, nowMs).map(row => this.toPublic(row));
  }
  retry(id, nowMs) { this.db.prepare("UPDATE paper_schedules SET next_attempt_ms = ? WHERE id = ? AND status = 'pending'").run(nowMs + 30000, id); }
  execute(id, snapshotId, nowMs) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare(`SELECT s.*, e.portfolio_json, e.tournament_id, t.starts_at_ms, t.ends_at_ms
        FROM paper_schedules s JOIN paper_entries_v2 e ON e.id = s.entry_id AND e.owner = s.owner
        JOIN tournaments t ON t.id = e.tournament_id WHERE s.id = ?`).get(id);
      if (!row || row.status !== 'pending' || !row.portfolio_json || nowMs < row.due_at_ms || nowMs >= row.expires_at_ms || nowMs < row.starts_at_ms || nowMs >= row.ends_at_ms) throw new Error('Schedule not executable');
      this.tournaments.assertSnapshotPolicy(row.tournament_id, snapshotId);
      const quote = this.snapshots.paperQuote(snapshotId, row.input_mint, row.output_mint, nowMs);
      const order = { id: row.id, inputMint: row.input_mint, outputMint: row.output_mint, inputUnits: row.input_units, minOutputUnits: row.min_output_units };
      const updated = executePaperTrade(JSON.parse(row.portfolio_json), order, quote, nowMs);
      const trade = updated.trades.at(-1);
      this.db.prepare('UPDATE paper_entries_v2 SET portfolio_json = ? WHERE id = ?').run(JSON.stringify(updated), row.entry_id);
      this.db.prepare("UPDATE paper_schedules SET status = 'executed', trade_json = ? WHERE id = ?").run(JSON.stringify(trade), id);
      this.db.exec('COMMIT');
      return this.get(id, row.owner);
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
}

export function createScheduleWorker({ schedules, snapshots, market, clock = Date.now }) {
  let running = false;
  return { async tick() {
    if (running) return;
    running = true;
    try {
      for (const job of schedules.due(clock())) {
        try {
          const snapshot = await snapshots.capture(market, [job.inputMint, job.outputMint]);
          schedules.execute(job.id, snapshot.id, clock());
        } catch { schedules.retry(job.id, clock()); }
      }
    } finally { running = false; }
  } };
}
