import {marketStanceHistory} from './marketStance.ts';
import {haunchHistory} from './portfolioHaunch.ts';
import {tongueHistory} from './tongueGrowth.ts';
import {holdingsFlankHistory} from './holdingsFlank.ts';
import {holdingsTailHistory} from './holdingsTailShape.ts';
import {neckPostureHistory} from './portfolioNeckPosture.ts';
import {earnedSailHistory} from './earnedSailGrowth.ts';
import {tailBandHistory} from './tailBandsGrowth.ts';
import {gularFoldHistory} from './gularFoldGrowth.ts';
import {foreclawHistory} from './foreclawGrowth.ts';
import {amberChestScaleHistory} from './amberChestScales.ts';
import {portfolioStature} from './portfolioStature.ts';
import type {ShapeHistorySample} from '../../RecordedShapeHistory';

// Shared by the evolving player view and local final-render records.
export function portfolioFormHistory(history:readonly ShapeHistorySample[],start:number,slotMs:number){
 const haunches=haunchHistory(history,start,slotMs),targets=portfolioStature(history,start,slotMs),chest=amberChestScaleHistory(history,start,slotMs),claws=foreclawHistory(history,start,slotMs),folds=gularFoldHistory(history,start,slotMs),bands=tailBandHistory(history,start,slotMs),sails=earnedSailHistory(history,start,slotMs),pitches=neckPostureHistory(history,start,slotMs),tongues=tongueHistory(history,start,slotMs),flanks=holdingsFlankHistory(history),curls=holdingsTailHistory(history),stances=marketStanceHistory(history);
 return history.map((sample,index)=>({...targets[index],...(index>0?{previousRecordedAtMs:history[index-1].sampledAtMs}:{}),chest:chest[index],claws:claws[index],fold:folds[index],bands:bands[index],sail:sails[index],neckPitch:pitches[index],haunch:haunches[index],tongue:tongues[index],holdingsFlank:flanks[index],holdingsCurl:curls[index],marketCrouch:stances[index]}));
}
