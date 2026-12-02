import { marketSourceAllowed } from './price-policy.mjs';
// Single-process development coordinator. No funds or on-chain transactions are involved.
export function createStartCoordinator({ tournaments, snapshots, market, evolution, winnerArtifacts, clock = Date.now }) {
  let running = false;
  return {
    async tick() {
      if (running) return [{ status: 'busy' }];
      running = true;
      const results = [];
      try {
        for (const tournament of tournaments.pendingFinishes(clock())) {
          try {
            if (clock() >= tournament.endsAtMs + 30000) { results.push({ tournamentId: tournament.id, status: 'missed-finish-window' }); continue; }
            const mints = tournaments.settlementMints(tournament.id);
            const captured = await snapshots.capture({ async prices() {
              const prices = [];
              for (let i = 0; i < mints.length; i += 100) {
                const batch = await market.prices(mints.slice(i, i + 100));
                if (!marketSourceAllowed(batch.source) || batch.source !== tournament.pricePolicy || batch.fetchedAtMs < tournament.endsAtMs || batch.fetchedAtMs >= tournament.endsAtMs + 30000) throw new Error('Batch outside finish window');
                prices.push(...batch.prices);
              }
              return { source: tournament.pricePolicy, fetchedAtMs: clock(), prices };
            } }, mints);
            tournaments.settle({ tournamentId: tournament.id, snapshotId: captured.id, nowMs: clock() });
            results.push({ tournamentId: tournament.id, status: 'settled' });
          } catch { results.push({ tournamentId: tournament.id, status: 'settlement-failed' }); }
        }
        if (winnerArtifacts) for (const tournamentId of winnerArtifacts.pending()) {
          try { winnerArtifacts.freeze(tournamentId, clock()); results.push({ tournamentId, status: 'winner-artifacts-frozen' }); }
          catch { results.push({ tournamentId, status: 'winner-artifacts-pending' }); }
        }
        for (const tournament of tournaments.pendingStarts(clock())) {
          try {
            let snapshotId = tournament.snapshotId;
            const entries = tournaments.pendingEntries(tournament.id);
            if (!snapshotId) {
              if (clock() >= tournament.startsAtMs + 30000) { results.push({ tournamentId: tournament.id, status: 'missed-start-window' }); continue; }
              const mints = [...new Set(entries.flatMap(entry => entry.allocations.map(a => a.mint)))].sort();
              const captured = await snapshots.capture({ async prices() {
                const prices = [];
                for (let i = 0; i < mints.length; i += 100) {
                  const batch = await market.prices(mints.slice(i, i + 100));
                  if (!marketSourceAllowed(batch.source) || batch.source !== tournament.pricePolicy || batch.fetchedAtMs < tournament.startsAtMs || batch.fetchedAtMs >= tournament.startsAtMs + 30000) throw new Error('Batch outside start window');
                  prices.push(...batch.prices);
                }
                return { source: tournament.pricePolicy, fetchedAtMs: clock(), prices };
              } }, mints);
              snapshotId = captured.id;
              // The snapshot is bound only after every pending entry can be initialized.
              tournaments.bindStartSnapshot(tournament.id, snapshotId, clock());
            }
            let activated = 0;
            for (const entry of entries) {
              tournaments.activateEntry({ entryId: entry.id, owner: entry.owner, snapshotId, nowMs: clock() });
              activated++;
            }
            results.push({ tournamentId: tournament.id, status: 'activated', activated });
          } catch {
            // Avoid logging provider payloads or account information; retry while the window permits.
            results.push({ tournamentId: tournament.id, status: 'start-failed' });
          }
        }
        if (evolution) for (const tournament of evolution.due(clock())) {
          try {
            let snapshotId = tournament.startSnapshotId;
            if (!tournament.first) {
              const mints = tournaments.settlementMints(tournament.id);
              const captured = await snapshots.capture({ async prices() {
                const prices = [];
                const batchTimes = [];
                for (let i = 0; i < mints.length; i += 100) {
                  const batch = await market.prices(mints.slice(i, i + 100));
                  if (!marketSourceAllowed(batch.source) || batch.source !== tournament.pricePolicy) throw new Error('Invalid source');
                  prices.push(...batch.prices);
                  batchTimes.push(batch.fetchedAtMs);
                }
                const fetchedAtMs = clock();
                if (batchTimes.some(time => !Number.isSafeInteger(time) || time > fetchedAtMs || fetchedAtMs - time > 30000)) throw new Error('Evolution batch is stale');
                return { source: tournament.pricePolicy, fetchedAtMs, prices };
              } }, mints);
              snapshotId = captured.id;
            }
            evolution.record(tournament.id, snapshotId, clock());
            results.push({ tournamentId: tournament.id, status: 'evolution-sampled' });
          } catch { results.push({ tournamentId: tournament.id, status: 'evolution-sample-failed' }); }
        }
      } finally { running = false; }
      return results;
    },
  };
}
