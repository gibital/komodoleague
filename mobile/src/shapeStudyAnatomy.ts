export const STUDY_ANATOMY_RANGE_BPS=6500;

// Identity affects appearance gradually with age; it is not a growth signal.
export function studyInheritedAnatomy(identity:string,maturity:number):{body:number;head:number;tail:number;limbs:number} {
 if(!/^[a-f0-9]{64}$/.test(identity)||!Number.isSafeInteger(maturity)||maturity<0||maturity>10000)throw Error('Invalid study anatomy inputs');
 const signed=(offset:number)=>Math.trunc((2*parseInt(identity.slice(offset,offset+4),16)-65535)*maturity*STUDY_ANATOMY_RANGE_BPS/(65535*10000))||0;
 return {body:signed(16),head:signed(20),tail:signed(24),limbs:signed(28)};
}
