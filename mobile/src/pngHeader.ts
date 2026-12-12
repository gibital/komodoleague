// Shared, bounded PNG header inspection. This is not a complete PNG decoder.
export function pngHeaderDimensions(bytes: Uint8Array): {width:number;height:number}|null {
 const signature=[137,80,78,71,13,10,26,10];
 if(bytes.length<33 || signature.some((value,index)=>bytes[index]!==value) || bytes[8]!==0 || bytes[9]!==0 || bytes[10]!==0 || bytes[11]!==13 || bytes[12]!==73 || bytes[13]!==72 || bytes[14]!==68 || bytes[15]!==82) return null;
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),width=view.getUint32(16),height=view.getUint32(20);
 if(!width||!height||width>4096||height>4096)return null;
 return {width,height};
}
