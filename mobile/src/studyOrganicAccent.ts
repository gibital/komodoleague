// Presentation-only inherited pigment. It is neutral at the shared hatchling
// and grows continuously with recorded maturity. It is not a market signal.
export function studyOrganicAccent(identity:string,maturity:number):number {
 if(!/^[a-f0-9]{64}$/.test(identity)||!Number.isSafeInteger(maturity)||maturity<0||maturity>10000)throw Error('Invalid organic accent input');
 return Math.trunc((2*parseInt(identity.slice(48,52),16)-65535)*maturity/65535)||0;
}
export function studyOrganicProportion(identity:string,maturity:number):number {
 if(!/^[a-f0-9]{64}$/.test(identity)||!Number.isSafeInteger(maturity)||maturity<0||maturity>10000)throw Error('Invalid organic proportion input');
 return Math.trunc((2*parseInt(identity.slice(52,56),16)-65535)*maturity/65535)||0;
}
// A separate inherited marking axis, neutral at the shared hatchling.
export function studyOrganicMark(identity:string,maturity:number):number {
 if(!/^[a-f0-9]{64}$/.test(identity)||!Number.isSafeInteger(maturity)||maturity<0||maturity>10000)throw Error('Invalid organic marking input');
 return Math.trunc((2*parseInt(identity.slice(56,60),16)-65535)*maturity/65535)||0;
}
export function studyOrganicFrame(identity:string,maturity:number):number {
 if(!/^[a-f0-9]{64}$/.test(identity)||!Number.isSafeInteger(maturity)||maturity<0||maturity>10000)throw Error('Invalid organic frame input');
 return Math.trunc((2*parseInt(identity.slice(60,64),16)-65535)*maturity/65535)||0;
}
