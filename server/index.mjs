import { createServer } from 'node:http';
import { createMarketClient } from './market.mjs';
import { WalletAuth } from './auth.mjs';
import { SnapshotStore } from './snapshots.mjs';
import { TournamentStore } from './tournaments.mjs';
import { createHandler, demoTournaments } from './http.mjs';
import { createStartCoordinator } from './coordinator.mjs';
import { EvolutionSamples } from './evolution-samples.mjs';
import { PaperSchedules, createScheduleWorker } from './schedules.mjs';
import { PaperStrategies, createStrategyWorker } from './strategies.mjs';
import { WinnerArtifacts } from './winner-artifacts.mjs';

const market = createMarketClient({ apiKey: process.env.COINGECKO_API_KEY, tier: process.env.COINGECKO_API_TIER || 'pro' });
const port = Number(process.env.PORT || 3001);
const host = process.env.HOST || '127.0.0.1';
const demo = process.env.KOMODO_DEMO_START_MS === undefined ? [] : demoTournaments(Number(process.env.KOMODO_DEMO_START_MS), Number(process.env.KOMODO_DEMO_DURATION_MS || 600000));
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
const auth = new WalletAuth(process.env.AUTH_DB_PATH || 'komodo-auth.sqlite', process.env.AUTH_DOMAIN || 'localhost');
const snapshots = new SnapshotStore(process.env.SNAPSHOT_DB_PATH || 'komodo-snapshots.sqlite');
const tournaments = new TournamentStore(process.env.TOURNAMENT_DB_PATH || 'komodo-tournaments.sqlite', snapshots);
const evolution = new EvolutionSamples(tournaments, snapshots);
const schedules = new PaperSchedules(tournaments, snapshots);
const strategies = new PaperStrategies(tournaments, snapshots);
const winnerArtifacts = new WinnerArtifacts(tournaments, snapshots, evolution);
const coordinator = createStartCoordinator({ tournaments, snapshots, market, evolution, winnerArtifacts });
const scheduleWorker = createScheduleWorker({ schedules, snapshots, market });
const strategyWorker = createStrategyWorker({ strategies, snapshots, market });
const lastStatus = new Map();
async function coordinate() {
  try {
    for (const result of await coordinator.tick()) {
      if (result.tournamentId && lastStatus.get(result.tournamentId) !== result.status) {
        console.log(`Paper tournament ${result.tournamentId}: ${result.status}`);
        lastStatus.set(result.tournamentId, result.status);
      }
    }
  } catch { console.error('Paper tournament coordinator failed'); }
}
void coordinate();
setInterval(() => { void coordinate(); }, 5000);
setInterval(() => { void scheduleWorker.tick().catch(() => console.error('Paper schedule worker failed')); }, 5000);
setInterval(() => { void strategyWorker.tick().catch(() => console.error('Paper strategy worker failed')); }, 5000);
createServer(createHandler({ market, auth, tournaments, snapshots, evolution, schedules, strategies, winnerArtifacts, demo })).listen(port, host, () => console.log(`Komodo development API listening on ${host}:${port}`));
