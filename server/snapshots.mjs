import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { priceObservation } from './price-policy.mjs';

// Local development storage; no public API or authorization is provided here.
export class SnapshotStore {
  constructor(path) {
    this.db = new DatabaseSync(path);
    this.db.exec(`CREATE TABLE IF NOT EXISTS price_snapshots (
      id TEXT PRIMARY KEY, source TEXT NOT NULL, fetched_at_ms INTEGER NOT NULL, payload TEXT NOT NULL
    ) STRICT`);
  }
  close() { this.db.close(); }
  async capture(client, mints) {
    const snapshot = await client.prices(mints);
    const id = randomUUID();
    this.db.prepare('INSERT INTO price_snapshots (id, source, fetched_at_ms, payload) VALUES (?, ?, ?, ?)').run(id, snapshot.source, snapshot.fetchedAtMs, JSON.stringify(snapshot.prices));
    return { id, ...snapshot };
  }
  get(id) {
    const row = this.db.prepare('SELECT id, source, fetched_at_ms, payload FROM price_snapshots WHERE id = ?').get(id);
    return row ? { id: row.id, source: row.source, fetchedAtMs: row.fetched_at_ms, prices: JSON.parse(row.payload) } : null;
  }
  paperQuote(id, inputMint, outputMint, nowMs, feeBps = 30) {
    const snapshot = this.get(id);
    if (!snapshot || !Number.isSafeInteger(nowMs) || nowMs < 0 || inputMint === outputMint || !Number.isInteger(feeBps) || feeBps < 0 || feeBps >= 10000) throw new Error('Invalid quote request');
    const input = snapshot.prices.find(item => item.mint === inputMint);
    const output = snapshot.prices.find(item => item.mint === outputMint);
    const inputTime = priceObservation(input).time, outputTime = priceObservation(output).time;
    if (!input || !output || !Number.isSafeInteger(inputTime) || !Number.isSafeInteger(outputTime)) throw new Error('Missing market price or trade timestamp');
    const expiry = Math.min(snapshot.fetchedAtMs + 30_000, inputTime + 900_000, outputTime + 900_000);
    if (snapshot.fetchedAtMs > nowMs || inputTime > snapshot.fetchedAtMs || outputTime > snapshot.fetchedAtMs || nowMs >= expiry) throw new Error('Market snapshot is stale');
    return { id: randomUUID(), snapshotId: snapshot.id, inputMint, outputMint, inputPriceUsdE18: input.priceUsdE18, outputPriceUsdE18: output.priceUsdE18, observedAtMs: snapshot.fetchedAtMs, expiresAtMs: expiry, feeBps };
  }
}
