const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');

test('paper playtest omits the local v3 panel unless explicitly enabled',()=>{
 const keys=['KOMODO_OMIT_ART_STUDIES','EAS_BUILD_PROFILE','EXPO_PUBLIC_LOCAL_V3_REPLAY'],before=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
 const file=require.resolve('../metro.config.js');
 try{
  process.env.KOMODO_OMIT_ART_STUDIES='1';process.env.EAS_BUILD_PROFILE='evolution-playtest';delete process.env.EXPO_PUBLIC_LOCAL_V3_REPLAY;
  const resolve=()=>{delete require.cache[file];const config=require(file),originModulePath=path.resolve(__dirname,'../App.tsx');return config.resolver.resolveRequest({originModulePath,resolveRequest:(_context,target)=>target},'./src/LocalV3GrowthReplay','android')};
  assert.equal(resolve(),path.resolve(__dirname,'../src/ReleaseStudyPlaceholder.tsx'));
  process.env.EXPO_PUBLIC_LOCAL_V3_REPLAY='1';assert.equal(resolve(),'./src/LocalV3GrowthReplay');
  delete process.env.EXPO_PUBLIC_LOCAL_V3_REPLAY;process.env.EAS_BUILD_PROFILE='dapp-store';assert.equal(resolve(),path.resolve(__dirname,'../src/ReleaseStudyPlaceholder.tsx'));
  process.env.EAS_BUILD_PROFILE='hosted-v3-playtest';assert.equal(resolve(),path.resolve(__dirname,'../src/ReleaseStudyPlaceholder.tsx'));
  process.env.EXPO_PUBLIC_LOCAL_V3_REPLAY='1';assert.equal(resolve(),'./src/LocalV3GrowthReplay');
 }finally{for(const key of keys)before[key]===undefined?delete process.env[key]:process.env[key]=before[key];delete require.cache[file]}
});

test('local 3D candidate is never resolved in release, hosted or web bundles',()=>{
 const keys=['KOMODO_LOCAL_MESH','KOMODO_MESH_BODY','KOMODO_OMIT_ART_STUDIES','EAS_BUILD_PROFILE','EAS_BUILD'];
 const before=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
 const file=require.resolve('../metro.config.js');
 try{
  for(const key of keys)delete process.env[key];
  const lookup=(dev,platform)=>{
   delete require.cache[file];
   const config=require(file);
   const context={dev,originModulePath:path.resolve(__dirname,'../src/MatureHistoryStudy.tsx'),resolveRequest:(_ctx,name)=>name};
   return (config.resolver.resolveRequest??context.resolveRequest)(context,'./meshPreviewAsset',platform);
  };
  assert.equal(lookup(true,'android'),'./meshPreviewAsset');
  process.env.KOMODO_LOCAL_MESH='1';
  for(const platform of ['android','ios']){
   assert.equal(lookup(true,platform),path.resolve(__dirname,'../.mesh-preview/candidate.glb'));
   assert.equal(lookup(false,platform),'./meshPreviewAsset');
  }
  process.env.KOMODO_MESH_BODY='../outside';
  assert.throws(()=>lookup(true,'ios'),/Unknown local Komodo/);
  process.env.KOMODO_MESH_BODY='mosaic';
  assert.equal(lookup(true,'android'),path.resolve(__dirname,'../.mesh-preview/mosaic.glb'));
  assert.equal(lookup(false,'ios'),'./meshPreviewAsset');
  assert.equal(lookup(true,'web'),'./meshPreviewAsset');
  process.env.EAS_BUILD_PROFILE='dapp-store-v3-paper';
  assert.equal(lookup(true,'android'),'./meshPreviewAsset');
 }finally{for(const key of keys)before[key]===undefined?delete process.env[key]:process.env[key]=before[key];delete require.cache[file]}
});
