// Expand the middle of a weighted token signature for the experimental color
// study. Inputs and outputs are age-scaled basis points; this does not change
// recorded signals or claim that the color represents a token category.
export function expandedStudyTokenColor(value:number,maturity:number):number {
 if(!Number.isSafeInteger(maturity)||maturity<0||maturity>10000||!Number.isSafeInteger(value)||value<0||value>maturity)throw Error('Invalid study token color');
 if(maturity===0)return 0;
 const delta=2*value-maturity;
 return Math.floor((maturity+3*delta*maturity/(maturity+2*Math.abs(delta)))/2);
}
