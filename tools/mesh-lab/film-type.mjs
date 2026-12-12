import {execFileSync} from 'node:child_process';

export function filmType(width,height){
 // Build a small type atlas once. Composite after rendering to keep labels
 // out of the lighting pass and preserve the exact same view for all runs.
 const glyphs=new Map();
 function label(text,size,font='Arial Bold'){
  const key=[text,size,font].join('/');
  if(!glyphs.has(key)){
   const w=Math.ceil(size*(text.length===1?.85:text.length)),h=2*size;
   const mask=execFileSync('magick',['-size',w+'x'+h,'xc:black','-fill','white',
    '-font','/System/Library/Fonts/Supplemental/'+font+'.ttf','-pointsize',String(size),
    '-annotate','+0+'+Math.round(1.25*size),text,'-depth','8','gray:-']);
   const pixels=[];
   for(let i=0;i<w*h;i++)if(mask[i])pixels.push([(Math.floor(i/w)*width+i%w)*3,mask[i]/255]);
   glyphs.set(key,pixels);
  }
  return glyphs.get(key);
 }
 const frame=Buffer.alloc(width*height*3),gold=[236,199,136],ivory=[248,241,220],mint=[145,221,191];
 function draw(glyph,x,y,color){
  for(const [offset,a] of glyph){
   const k=(y*width+x)*3+offset;
   if(k<0||k+2>=frame.length)throw Error('Caption outside frame');
   for(let c=0;c<3;c++)frame[k+c]=frame[k+c]*(1-a)+color[c]*a;
  }
 }
 function digits(value,x,y,color){
  for(const c of value){
   draw(label(c,21),x,y,color);
   x+=c==='.'?7:c==='%'?19:14;
  }
 }
 return {label,frame,draw,digits,gold,ivory,mint};
}
