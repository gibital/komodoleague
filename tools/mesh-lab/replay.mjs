import {createHash} from 'node:crypto';
import {replayStrategy} from '../../mobile/src/strategyReplayGame.ts';
import {smoothV3VisualHistory} from '../../mobile/src/smoothV3VisualHistory.ts';
import {experimentalTokenAnatomy} from '../../mobile/src/experimentalTokenAnatomy.ts';
import {smoothExperimentalSkinHistory} from '../../mobile/src/smoothExperimentalSkinHistory.ts';
import {OFFLINE_PAPER_START_MS} from '../../mobile/src/offlinePaperGame.ts';
import {leagueFormHistory} from '../../mobile/src/leagueFormHistory.ts';

// Reproduce StrategyReplay's deterministic identity and display history.
// Passing an undefined identity would give every strategy the same markings.
export async function replayMonitor(id){
 const game=await replayStrategy(id,async seed=>createHash('sha256').update(seed).digest('hex'),async()=>{});
 const history=smoothExperimentalSkinHistory(experimentalTokenAnatomy(smoothV3VisualHistory(game.history,OFFLINE_PAPER_START_MS)));
 return {history,forms:leagueFormHistory(history,OFFLINE_PAPER_START_MS,3600000)};
}
