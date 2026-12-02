import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { evolve } from '../mobile/src/evolution.ts';

const sha256 = value => createHash('sha256').update(value).digest('hex');
// Internal paper-tournament artifacts only. These are not minted NFTs or on-chain proofs.
export class WinnerArtifacts {
  constructor(tournaments, snapshots, evolution) {
    this.tournaments = tournaments; this.snapshots = snapshots; this.evolution = evolution; this.db = tournaments.db;
    this.engineHash = sha256(readFileSync(new URL('../mobile/src/evolution.ts', import.meta.url)));
    this.db.exec(`CREATE TABLE IF NOT EXISTS paper_winner_sets (
      tournament_id TEXT PRIMARY KEY REFERENCES paper_results(tournament_id),
      frozen_at_ms INTEGER NOT NULL, artifacts_json TEXT NOT NULL
    ) STRICT;`);
  }
  pending() {
    return this.db.prepare(`SELECT r.tournament_id FROM paper_results r
      WHERE NOT EXISTS (SELECT 1 FROM paper_winner_sets w WHERE w.tournament_id = r.tournament_id)`).all().map(row => row.tournament_id);
  }
  get(tournamentId) {
    const row = this.db.prepare('SELECT * FROM paper_winner_sets WHERE tournament_id = ?').get(tournamentId);
    return row ? { mode: 'paper', tournamentId: row.tournament_id, frozenAtMs: row.frozen_at_ms, artifacts: JSON.parse(row.artifacts_json) } : null;
  }
  freeze(tournamentId, nowMs) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const existing = this.get(tournamentId);
      if (existing) { this.db.exec('COMMIT'); return existing; }
      const result = this.tournaments.getLeaderboard(tournamentId);
      if (!result || !result.pricePolicy || !Number.isSafeInteger(nowMs) || nowMs < result.settledAtMs || !result.standings.length) throw new Error('Tournament not settled or price policy missing');
      const endSnapshot = this.snapshots.get(result.snapshotId);
      if (!endSnapshot || !Number.isSafeInteger(endSnapshot.fetchedAtMs)) throw new Error('End snapshot unavailable');
      const artifacts = result.standings.slice(0, 3).map(winner => {
        const historical = this.evolution.forEntry(winner.entryId, winner.owner);
        if (!historical || historical.input.snapshots.length === 0 || historical.input.snapshots.at(-1).time >= endSnapshot.fetchedAtMs) throw new Error('Winner evolution history unavailable');
        const cents = BigInt(winner.valueUsdE24) / (10n ** 22n);
        if (cents < 1n || cents > 100000000n) throw new Error('Winner value outside evolution range');
        const lower = result.standings.filter(row => BigInt(row.valueUsdE24) < BigInt(winner.valueUsdE24)).length;
        const percentileBps = result.standings.length > 1 ? Math.floor(lower * 10000 / (result.standings.length - 1)) : 0;
        const input = { ...historical.input, snapshots: [...historical.input.snapshots, { time: endSnapshot.fetchedAtMs, valueCents: Number(cents), percentileBps }], bracketPercentileBps: percentileBps };
        const evolution = evolve(input);
        const payload = { schema: 1, kind: 'paper-winner-artifact', tournamentId, pricePolicy: result.pricePolicy, entryId: winner.entryId, wallet: winner.owner, rank: winner.rank, finalValueUsdE24: winner.valueUsdE24, startAndSampleSnapshotIds: historical.snapshotIds, endSnapshotId: result.snapshotId, engineSha256: this.engineHash, input, evolution };
        return { ...payload, commitmentSha256: sha256(JSON.stringify(payload)), status: 'awaiting-render' };
      });
      this.db.prepare('INSERT INTO paper_winner_sets VALUES (?, ?, ?)').run(tournamentId, nowMs, JSON.stringify(artifacts));
      this.db.exec('COMMIT');
      return { mode: 'paper', tournamentId, frozenAtMs: nowMs, artifacts };
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
}
