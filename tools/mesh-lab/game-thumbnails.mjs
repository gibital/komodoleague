import { readdirSync,writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const sharp = createRequire(new URL('../../auction/package.json', import.meta.url))('sharp');
for(const [dir,width] of [['review/stages',480],['public/art',720]]){
  const dest=process.argv[2]+'/auction/'+dir;
  for(const file of readdirSync(dest).filter(f=>f.endsWith('.webp'))){
    const path=dest+'/'+file;
    writeFileSync(path,await sharp(path).resize({width,withoutEnlargement:true}).webp({quality:85}).toBuffer());
  }
}
