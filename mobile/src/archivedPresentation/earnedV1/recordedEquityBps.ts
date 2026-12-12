import type {ShapeHistorySample} from '../../RecordedShapeHistory';
import {matureRecordedReturn} from './maturePerformanceTint.ts';

// A recorded -100% return is real zero equity. Missing, malformed, and
// below-total-loss returns cannot supply an observation or a streak endpoint.
export function recordedEquityBps(sample:ShapeHistorySample):number{
 const raw=matureRecordedReturn(sample);
 if(typeof raw!=='string'||!/^-?\d{1,12}$/.test(raw))return NaN;
 const value=10000+Number(raw);
 return value>=0?value:NaN;
}
