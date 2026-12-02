import { evolve } from '../mobile/src/evolution.ts';
import { initialPortfolio } from './initial-allocation.mjs';
import { rankPortfolios } from './leaderboard.mjs';

export class EvolutionSamples {
  constructor(tournaments, snapshots) {
    this.tournaments = tournaments; this.snapshots = snapshots; this.db = tournaments.db;
    this.db.exec(`CREATE TABLE IF NOT EXISTS evolution_samples (
      tournament_id TEXT NOT NULL REFERENCES tournaments(id), snapshot_id TEXT NOT NULL,
      sampled_at_ms INTEGER NOT NULL, values_json TEXT NOT NULL,
      PRIMARY KEY (tournament_id, sampled_at_ms)
    ) STRICT;`);
  }
  due(nowMs) {
    const rows = this.db.prepare(`SELECT t.id, t.starts_at_ms, s.snapshot_id,
      (SELECT MAX(sampled_at_ms) FROM evolution_samples v WHERE v.tournament_id = t.id) AS last_sample
      FROM tournaments t JOIN tournament_starts s ON s.tournament_id = t.id
      WHERE t.starts_at_ms <= ? AND t.ends_at_ms > ?
      AND NOT EXISTS (SELECT 1 FROM paper_entries_v2 e WHERE e.tournament_id = t.id AND e.portfolio_json IS NULL)
      AND EXISTS (SELECT 1 FROM paper_entries_v2 e WHERE e.tournament_id = t.id)`).all(nowMs, nowMs);
    return rows.filter(row => row.last_sample === null || nowMs - row.last_sample >= 3600000)
      .map(row => ({ id: row.id, startSnapshotId: row.snapshot_id, first: row.last_sample === null, pricePolicy: this.tournaments.pricePolicy(row.id) }));
  }
  record(tournamentId, snapshotId, nowMs) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const t = this.db.prepare('SELECT t.*, s.snapshot_id AS start_id FROM tournaments t JOIN tournament_starts s ON s.tournament_id = t.id WHERE t.id = ?').get(tournamentId);
      const snapshot = this.tournaments.assertSnapshotPolicy(tournamentId, snapshotId);
      if (!t || !snapshot || !Number.isSafeInteger(nowMs) || nowMs < snapshot.fetchedAtMs || snapshot.fetchedAtMs < t.starts_at_ms || snapshot.fetchedAtMs >= t.ends_at_ms) throw new Error('Invalid evolution snapshot');
      const last = this.db.prepare('SELECT MAX(sampled_at_ms) AS time FROM evolution_samples WHERE tournament_id = ?').get(tournamentId).time;
      const first = last === null;
      if ((first && snapshotId !== t.start_id) || (!first && (snapshot.fetchedAtMs - last < 3600000 || nowMs - snapshot.fetchedAtMs > 30000))) throw new Error('Invalid sample sequence');
      const rows = this.db.prepare('SELECT id, owner, allocations_json, portfolio_json FROM paper_entries_v2 WHERE tournament_id = ?').all(tournamentId);
      const entries = rows.map(row => {
        if (!row.portfolio_json) throw new Error('Entry not activated');
        const portfolio = first ? initialPortfolio(t.bracket_usdc, JSON.parse(row.allocations_json), snapshot, t.starts_at_ms) : JSON.parse(row.portfolio_json);
        if (!first && portfolio.trades.some(trade => trade.executedAtMs >= snapshot.fetchedAtMs)) throw new Error('Portfolio changed after snapshot');
        return { id: row.id, owner: row.owner, portfolio };
      });
      const standings = rankPortfolios(t.bracket_usdc, entries, snapshot, snapshot.fetchedAtMs);
      const values = standings.map(row => {
        const cents = BigInt(row.valueUsdE24) / (10n ** 22n);
        if (cents < 1n || cents > 100000000n) throw new Error('Value outside evolution range');
        const below = standings.filter(other => BigInt(other.valueUsdE24) < BigInt(row.valueUsdE24)).length;
        return { entryId: row.entryId, valueCents: Number(cents), percentileBps: standings.length > 1 ? Math.floor(below * 10000 / (standings.length - 1)) : 0 };
      });
      this.db.prepare('INSERT INTO evolution_samples VALUES (?, ?, ?, ?)').run(tournamentId, snapshotId, snapshot.fetchedAtMs, JSON.stringify(values));
      this.db.exec('COMMIT');
      return { tournamentId, snapshotId, sampledAtMs: snapshot.fetchedAtMs, values };
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  forEntry(entryId, owner) {
    const entry = this.tournaments.getEntry(entryId, owner);
    if (!entry?.portfolio) return null;
    const samples = this.db.prepare('SELECT snapshot_id, sampled_at_ms, values_json FROM evolution_samples WHERE tournament_id = ? ORDER BY sampled_at_ms').all(entry.tournamentId);
    const history = samples.map(row => ({ row, value: JSON.parse(row.values_json).find(v => v.entryId === entryId) })).filter(item => item.value);
    if (!history.length) return null;
    const input = { snapshots: history.map(({ row, value }) => ({ time: row.sampled_at_ms, valueCents: value.valueCents, percentileBps: value.percentileBps })), tokenMints: entry.portfolio.selectedMints, bracketPercentileBps: history.at(-1).value.percentileBps };
    return { mode: 'paper', snapshotIds: history.map(({ row }) => row.snapshot_id), input, evolution: evolve(input) };
  }
}
