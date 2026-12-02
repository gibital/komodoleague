import { randomUUID } from 'node:crypto';
import { executePaperTrade } from './paper-trading.mjs';
const UINT = /^(0|[1-9][0-9]{0,28})$/;
const POSITIVE = /^[1-9][0-9]{0,28}$/;

export function validateRule(rule, allowedMints) {
  let nodes = 0;
  function visit(node, depth) {
    if (++nodes > 32 || depth > 4 || !node || typeof node !== 'object' || Array.isArray(node)) return false;
    const keys = Object.keys(node).sort().join(',');
    if (keys === 'children,op' && (node.op === 'all' || node.op === 'any')) return Array.isArray(node.children) && node.children.length >= 1 && node.children.length <= 8 && node.children.every(child => visit(child, depth + 1));
    return keys === 'comparator,mint,op,priceUsdE18' && node.op === 'price' && allowedMints.includes(node.mint) && ['gte', 'lte'].includes(node.comparator) && typeof node.priceUsdE18 === 'string' && POSITIVE.test(node.priceUsdE18);
  }
  return visit(rule, 0);
}
export function ruleMatches(rule, prices) {
  if (rule.op === 'all') return rule.children.every(child => ruleMatches(child, prices));
  if (rule.op === 'any') return rule.children.some(child => ruleMatches(child, prices));
  const price = prices.find(item => item.mint === rule.mint);
  if (!price || typeof price.priceUsdE18 !== 'string' || !POSITIVE.test(price.priceUsdE18)) throw new Error('Price missing');
  return rule.comparator === 'gte' ? BigInt(price.priceUsdE18) >= BigInt(rule.priceUsdE18) : BigInt(price.priceUsdE18) <= BigInt(rule.priceUsdE18);
}

export class PaperStrategies {
  constructor(tournaments, snapshots) {
    this.tournaments = tournaments; this.snapshots = snapshots; this.db = tournaments.db;
    this.db.exec(`CREATE TABLE IF NOT EXISTS paper_strategies (
      id TEXT PRIMARY KEY, entry_id TEXT NOT NULL REFERENCES paper_entries_v2(id), owner TEXT NOT NULL,
      input_mint TEXT NOT NULL, output_mint TEXT NOT NULL, input_units TEXT NOT NULL, min_output_units TEXT NOT NULL,
      max_input_units TEXT NOT NULL, spent_units TEXT NOT NULL, max_trades INTEGER NOT NULL, trade_count INTEGER NOT NULL,
      interval_ms INTEGER NOT NULL, next_check_ms INTEGER NOT NULL, expires_at_ms INTEGER NOT NULL,
      rule_json TEXT NOT NULL, status TEXT NOT NULL
    ) STRICT;`);
  }
  create({ entryId, owner, inputMint, outputMint, inputUnits, minOutputUnits, maxInputUnits, maxTrades, intervalMs, expiresAtMs, rule, nowMs }) {
    const entry = this.tournaments.getEntry(entryId, owner);
    if (!entry?.portfolio || !Number.isSafeInteger(nowMs) || nowMs < entry.startsAtMs || nowMs >= entry.endsAtMs || !Number.isSafeInteger(expiresAtMs) || expiresAtMs <= nowMs || expiresAtMs > entry.endsAtMs || !Number.isSafeInteger(intervalMs) || intervalMs < 60000 || intervalMs > 86400000 || nowMs + intervalMs >= expiresAtMs || !Number.isInteger(maxTrades) || maxTrades < 1 || maxTrades > 100 || inputMint === outputMint || !entry.portfolio.selectedMints.includes(inputMint) || !entry.portfolio.selectedMints.includes(outputMint) || typeof inputUnits !== 'string' || !POSITIVE.test(inputUnits) || typeof minOutputUnits !== 'string' || !UINT.test(minOutputUnits) || typeof maxInputUnits !== 'string' || !POSITIVE.test(maxInputUnits) || BigInt(maxInputUnits) < BigInt(inputUnits) || !validateRule(rule, [inputMint, outputMint])) throw new Error('Invalid strategy');
    const id = randomUUID();
    this.db.prepare('INSERT INTO paper_strategies VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, entryId, owner, inputMint, outputMint, inputUnits, minOutputUnits, maxInputUnits, '0', maxTrades, 0, intervalMs, nowMs + intervalMs, expiresAtMs, JSON.stringify(rule), 'active');
    return this.get(id, owner);
  }
  public(row) { return { id: row.id, entryId: row.entry_id, inputMint: row.input_mint, outputMint: row.output_mint, inputUnits: row.input_units, minOutputUnits: row.min_output_units, maxInputUnits: row.max_input_units, spentUnits: row.spent_units, maxTrades: row.max_trades, tradeCount: row.trade_count, intervalMs: row.interval_ms, nextCheckMs: row.next_check_ms, expiresAtMs: row.expires_at_ms, rule: JSON.parse(row.rule_json), status: row.status }; }
  get(id, owner) { const row = this.db.prepare('SELECT * FROM paper_strategies WHERE id = ? AND owner = ?').get(id, owner); return row ? this.public(row) : null; }
  list(entryId, owner) {
    if (!this.tournaments.getEntry(entryId, owner)) throw new Error('Entry not found');
    return this.db.prepare('SELECT * FROM paper_strategies WHERE entry_id = ? AND owner = ? ORDER BY rowid DESC LIMIT 100').all(entryId, owner).map(row => this.public(row));
  }
  cancel(id, owner) {
    const changed = this.db.prepare("UPDATE paper_strategies SET status = 'cancelled' WHERE id = ? AND owner = ? AND status = 'active'").run(id, owner);
    if (!changed.changes) throw new Error('Strategy cannot be cancelled');
    return this.get(id, owner);
  }
  due(nowMs) {
    this.db.prepare("UPDATE paper_strategies SET status = 'expired' WHERE status = 'active' AND expires_at_ms <= ?").run(nowMs);
    return this.db.prepare("SELECT * FROM paper_strategies WHERE status = 'active' AND next_check_ms <= ? AND expires_at_ms > ? ORDER BY next_check_ms, id LIMIT 20").all(nowMs, nowMs).map(row => this.public(row));
  }
  retry(id, nowMs) { this.db.prepare("UPDATE paper_strategies SET next_check_ms = ? WHERE id = ? AND status = 'active'").run(nowMs + 60000, id); }
  evaluate(id, snapshotId, nowMs) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare(`SELECT s.*, e.portfolio_json, e.tournament_id, t.starts_at_ms, t.ends_at_ms
        FROM paper_strategies s JOIN paper_entries_v2 e ON e.id = s.entry_id AND e.owner = s.owner
        JOIN tournaments t ON t.id = e.tournament_id WHERE s.id = ?`).get(id);
      if (!row || row.status !== 'active' || !row.portfolio_json || nowMs < row.next_check_ms || nowMs >= row.expires_at_ms || nowMs < row.starts_at_ms || nowMs >= row.ends_at_ms) throw new Error('Strategy not executable');
      this.tournaments.assertSnapshotPolicy(row.tournament_id, snapshotId);
      const snapshot = this.snapshots.get(snapshotId);
      const quote = this.snapshots.paperQuote(snapshotId, row.input_mint, row.output_mint, nowMs);
      const rule = JSON.parse(row.rule_json);
      if (!validateRule(rule, [row.input_mint, row.output_mint])) throw new Error('Invalid strategy rule');
      if (!ruleMatches(rule, snapshot.prices)) {
        this.db.prepare('UPDATE paper_strategies SET next_check_ms = ? WHERE id = ?').run(nowMs + row.interval_ms, id);
      } else {
        const spent = BigInt(row.spent_units) + BigInt(row.input_units);
        if (spent > BigInt(row.max_input_units) || row.trade_count >= row.max_trades) throw new Error('Strategy budget exhausted');
        const order = { id: `${row.id}-${row.trade_count + 1}`, inputMint: row.input_mint, outputMint: row.output_mint, inputUnits: row.input_units, minOutputUnits: row.min_output_units };
        const updated = executePaperTrade(JSON.parse(row.portfolio_json), order, quote, nowMs);
        const count = row.trade_count + 1;
        const status = count >= row.max_trades || spent + BigInt(row.input_units) > BigInt(row.max_input_units) ? 'completed' : 'active';
        this.db.prepare('UPDATE paper_entries_v2 SET portfolio_json = ? WHERE id = ?').run(JSON.stringify(updated), row.entry_id);
        this.db.prepare('UPDATE paper_strategies SET spent_units = ?, trade_count = ?, next_check_ms = ?, status = ? WHERE id = ?').run(spent.toString(), count, nowMs + row.interval_ms, status, id);
      }
      this.db.exec('COMMIT');
      return this.get(id, row.owner);
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
}
export function createStrategyWorker({ strategies, snapshots, market, clock = Date.now }) {
  let running = false;
  return { async tick() {
    if (running) return;
    running = true;
    try {
      for (const job of strategies.due(clock())) {
        try { const snapshot = await snapshots.capture(market, [job.inputMint, job.outputMint]); strategies.evaluate(job.id, snapshot.id, clock()); }
        catch { strategies.retry(job.id, clock()); }
      }
    } finally { running = false; }
  } };
}
