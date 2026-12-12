import { Buffer } from 'buffer';
import { pngHeaderDimensions } from './pngHeader.ts';
export type PaperImageCheckpoint = {checkpoint:string;sampledAtMs:number|null;imageSha256:string;recipeSha256:string};
// Compare the latest available still, not the image currently being browsed,
// with the independently validated growth observations. Do not infer images
// for missing observations or treat a still as evidence of visual fidelity.
export function laterGrowthObservations(images: PaperImageCheckpoint[], samples: {sampledAtMs:number}[], final: {sampledAtMs:number}|null): number | null {
 const latest=images.at(-1);
 if(!latest)return null;
 if(latest.checkpoint==='settled')return 0;
 const time=latest.sampledAtMs;
 if(time===null)return null;
 return samples.filter(sample=>sample.sampledAtMs>time).length+(final&&final.sampledAtMs>time?1:0);
}
export type PaperImageControls = Record<'maturity'|'bodyDepth'|'headShape'|'hideRugosity'|'dorsalGrowth'|'throatGrowth'|'tailLength'|'limbMass',number|null>;
export function imageCheckpointIndex(value:number,count:number):number|null {
 if(!Number.isSafeInteger(count)||count<1||count>1000||!Number.isFinite(value)||value<0||value>count-1)return null;
 return Math.round(value);
}
// Automatic refresh follows the latest image unless the user is browsing an
// earlier checkpoint. Never identify an old selection by checkpoint alone if
// the server has changed the image or its recipe.
export function refreshedImageIndex(images:PaperImageCheckpoint[],previous:{images:PaperImageCheckpoint[];index:number}|null,automatic:boolean):number {
 if(!images.length)return -1;
 if(automatic && previous && previous.index>=0 && previous.index<previous.images.length-1){
  const selected=previous.images[previous.index];
  const found=images.findIndex(item=>item.checkpoint===selected.checkpoint&&item.imageSha256===selected.imageSha256&&item.recipeSha256===selected.recipeSha256&&item.sampledAtMs===selected.sampledAtMs);
  if(found>=0)return found;
 }
 return images.length-1;
}
const controlNames=['maturity','bodyDepth','headShape','hideRugosity','dorsalGrowth','throatGrowth','tailLength','limbMass'] as const;
const digest=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
// Keep the card usable for extreme dimensions; contain-mode displays the
// whole artwork within it. Header data informs layout, not PNG validity.
export function paperImageAspectRatio(bytes: Uint8Array): number {
 const size=pngHeaderDimensions(bytes);
 return size?Math.max(.5,Math.min(2,size.width/size.height)):2/3;
}
export function parsePaperImageGeneration(value:unknown):'none'|'pending'|'review'|'attention'|'unavailable' {
 const generation=(value as any)?.generation;
 if(generation===undefined)return 'unavailable'; // Earlier servers did not report job state.
 if(!['none','pending','review','attention','unavailable'].includes(generation))throw new Error('Invalid image generation state');
 return generation;
}
export function parseFirstImageMaturity(value:unknown):number|null {
 const threshold=(value as any)?.firstImageMaturityBps;
 if(threshold===undefined||threshold===null)return null;
 if(!Number.isSafeInteger(threshold)||threshold<1||threshold>10000)throw new Error('Invalid image maturity requirement');
 return threshold;
}
export function imageGenerationMessage(state:ReturnType<typeof parsePaperImageGeneration>,threshold:number|null,hasReviewedImage=false,settledWithoutFinal=false):string {
 if(settledWithoutFinal){
  const status=state==='pending'?' An image is queued or being prepared.':state==='review'?' An image is awaiting review.':state==='attention'?' An image needs attention.':state==='unavailable'?' Image generation status is unavailable.':' Generation and review depend on availability.';
  return `As of the last refresh, no final image has been reviewed.${status}`;
 }
 const subject=hasReviewedImage?'A new image':'Your first personal image';
 if(state==='pending')return `${subject} is queued or being prepared.`;
 if(state==='review')return `${subject} is awaiting review.`;
 if(state==='attention')return `${subject} needs attention before it can be shown.`;
 if(state==='unavailable')return 'Personal image generation status is unavailable.';
 if(!hasReviewedImage && threshold!==null)return `The experimental image study requires a recorded growth sample at ${(threshold/100).toFixed(2)}% maturity before the first image can be queued. Generation and review depend on availability.`;
 return hasReviewedImage?'':'No personal image is queued yet. Generation and review depend on availability.';
}
export function parsePaperImageHistory(value:unknown,entryId:string):PaperImageCheckpoint[] {
 const item=value as any;
 if(!item||item.mode!=='paper'||item.status!=='experimental-private-history'||item.entryId!==entryId||!Array.isArray(item.images)||item.images.length>1000)throw new Error('Invalid image history');
 let last=-1,settled=false;
 return item.images.map((row:any)=>{
  if(!row||!digest(row.imageSha256)||!digest(row.recipeSha256))throw new Error('Invalid image history');
  if(row.checkpoint==='settled'){if(settled||row.sampledAtMs!==null)throw new Error('Invalid image history');settled=true;}
  else if(settled||!Number.isSafeInteger(row.sampledAtMs)||row.sampledAtMs<0||row.sampledAtMs>8640000000000000||row.sampledAtMs<=last||row.checkpoint!==`sample-${row.sampledAtMs}`)throw new Error('Invalid image history');
  else last=row.sampledAtMs;
  return {checkpoint:row.checkpoint,sampledAtMs:row.sampledAtMs,imageSha256:row.imageSha256,recipeSha256:row.recipeSha256};
 });
}

// The response is private to the authenticated entrant; the hash checks that
// received bytes match the server response, not that the server is trustworthy.
export type ManualPromptStatus = 'matches'|'differs'|'not-recorded'|null;
export async function parsePaperImagePreview(value: unknown, entryId: string, hash: (bytes: Uint8Array) => Promise<string>): Promise<{uri:string;aspectRatio:number;sampledAtMs:number|null;appearanceControls:PaperImageControls|null;promptVersion:number|null;origin:'operator-import'|'provider'|'unknown';manualPromptStatus:ManualPromptStatus;offlineAcceptanceMode?:'manual'|'automatic'}> {
 const item=value as any, encoded=item?.pngBase64;
 if (!item || item.mode!=='paper' || item.status!=='experimental-private-preview' || item.entryId!==entryId || !(item.sampledAtMs===null || (Number.isSafeInteger(item.sampledAtMs) && item.sampledAtMs>=0 && item.sampledAtMs<=8640000000000000)) || !/^[a-f0-9]{64}$/.test(item.imageSha256 || '') || !/^[a-f0-9]{64}$/.test(item.recipeSha256 || '') || typeof encoded!=='string' || encoded.length<44 || encoded.length>6990508 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) throw new Error('Invalid image metadata');
 const bytes=Buffer.from(encoded,'base64');
 const signature=[137,80,78,71,13,10,26,10];
 if (bytes.length<33 || bytes.length>5*1024*1024 || signature.some((value,index)=>bytes[index]!==value)) throw new Error('Invalid image bytes');
 if (!pngHeaderDimensions(bytes)) throw new Error('Invalid image dimensions');
 if(await hash(Uint8Array.from(bytes))!==item.imageSha256)throw new Error('Invalid image checksum');
 const controls=item.appearanceControls;
 if(controls!==undefined&&controls!==null&&(!controls||typeof controls!=='object'||Array.isArray(controls)||Object.keys(controls).length!==controlNames.length||!controlNames.every(name=>controls[name]===null||(Number.isSafeInteger(controls[name])&&controls[name]>=0&&controls[name]<=10000))))throw new Error('Invalid image controls');
 const appearanceControls=controls==null?null:Object.fromEntries(controlNames.map(name=>[name,controls[name]])) as PaperImageControls;
 if(item.promptVersion!==undefined&&item.promptVersion!==null&&(!Number.isSafeInteger(item.promptVersion)||item.promptVersion<1||item.promptVersion>1000))throw new Error('Invalid image prompt version');
 if(item.origin!==undefined&&!['operator-import','provider','unknown'].includes(item.origin))throw new Error('Invalid image origin');
 const manualPromptStatus=item.manualPromptStatus??null;
 if(manualPromptStatus!==null&&(!['matches','differs','not-recorded'].includes(manualPromptStatus)||item.origin!=='operator-import'))throw new Error('Invalid manual prompt status');
 if(item.offlineAcceptanceMode!==undefined&&!['manual','automatic'].includes(item.offlineAcceptanceMode))throw new Error('Invalid offline acceptance mode');
 return {uri:`data:image/png;base64,${encoded}`,aspectRatio:paperImageAspectRatio(bytes),sampledAtMs:item.sampledAtMs,appearanceControls,promptVersion:item.promptVersion??null,origin:item.origin??'unknown',manualPromptStatus,...(item.offlineAcceptanceMode?{offlineAcceptanceMode:item.offlineAcceptanceMode}:{})};
}

// Bind the returned image to the selected, authenticated history record before
// displaying it. A valid image from another checkpoint is not a valid match.
export async function parseBoundPaperImagePreview(value: unknown, entryId: string, expected: PaperImageCheckpoint, hash: (bytes: Uint8Array) => Promise<string>) {
 const item=value as any;
 if(!item || item.checkpoint!==expected.checkpoint || item.sampledAtMs!==expected.sampledAtMs || item.imageSha256!==expected.imageSha256 || item.recipeSha256!==expected.recipeSha256)throw new Error('Image checkpoint changed');
 return parsePaperImagePreview(value,entryId,hash);
}
