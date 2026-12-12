// Count disconnected pieces before and after merging EXACT coincident
// positions (e.g. UV seams). Contact at a point is not proof of a closed mesh.
export function connectivity({positions,indices}){
 const n=positions.length/3,parent=new Int32Array(n).fill(-1);
 const find=i=>{
  while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}
  return i;
 };
 function merge(a,b){
  const i=find(a),j=find(b);
  if(i!==j)parent[j]=i;
 }
 let degenerateTriangles=0,used=0,first=-1;
 for(let i=0;i<indices.length;i+=3){
  const a=indices[i],b=indices[i+1],c=indices[i+2];
  const x=positions[b*3]-positions[a*3],y=positions[b*3+1]-positions[a*3+1],z=positions[b*3+2]-positions[a*3+2];
  const u=positions[c*3]-positions[a*3],v=positions[c*3+1]-positions[a*3+1],w=positions[c*3+2]-positions[a*3+2];
  if(y*w===z*v&&z*u===x*w&&x*v===y*u){degenerateTriangles++;continue}
  for(let j=i;j<i+3;j++){
   const k=indices[j];
   if(parent[k]===-1){parent[k]=k;used++;if(first<0)first=k}
  }
  merge(a,b);merge(a,c);
 }
 if(!used)throw Error('No nondegenerate triangles');
 let indexedComponents=0;
 for(let i=0;i<n;i++)if(parent[i]===i)indexedComponents++;
 // Open-addressed table with no per-vertex objects for multi-million face GLBs.
 const size=2**Math.ceil(Math.log2(used*1.6)),mask=size-1,table=new Int32Array(size).fill(-1);
 const bits=new Int32Array(positions.buffer,positions.byteOffset,positions.length);
 function hash(k){
  const i=3*k;
  let h=Math.imul(positions[i]===0?0:bits[i],73856093)^Math.imul(positions[i+1]===0?0:bits[i+1],19349663)^Math.imul(positions[i+2]===0?0:bits[i+2],83492791);
  h=Math.imul(h^(h>>>16),0x7feb352d);
  return (h^(h>>>15))&mask;
 }
 const min=Array.from(positions.subarray(first*3,first*3+3)),max=min.slice();
 for(let i=0;i<n;i++){
  if(parent[i]===-1)continue;
  for(let d=0;d<3;d++){
   const t=positions[3*i+d];min[d]=Math.min(min[d],t);max[d]=Math.max(max[d],t);
  }
  let slot=hash(i);
  while(table[slot]!==-1){
   const j=table[slot];
   if(positions[3*i]===positions[3*j]&&positions[3*i+1]===positions[3*j+1]&&positions[3*i+2]===positions[3*j+2]){merge(i,j);break}
   slot=(slot+1)&mask;
  }
  table[slot]=i;
 }
 const counts=new Int32Array(n);
 let positionComponents=0,largest=0;
 for(let i=0;i<n;i++)if(parent[i]!==-1){
  const count=++counts[find(i)];
  if(count===1)positionComponents++;
  largest=Math.max(largest,count);
 }
 return {degenerateTriangles,indexedComponents,positionComponents,verticesOnValidFaces:used,largestComponentVertexFraction:largest/used,min,max};
}
