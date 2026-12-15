const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mkdtempSync,writeFileSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {vaultProgramFile}=require('./program-file.cjs');

test('selects and hashes the requested program and refuses mismatches',()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'komodo-program-file-'));
 try {
  const file=path.join(dir,'program.so'),bytes=Buffer.from('synthetic bytes');writeFileSync(file,bytes);
  const hash=createHash('sha256').update(bytes).digest('hex');
  assert.deepEqual(vaultProgramFile({KOMODO_VAULT_PROGRAM_FILE:file,KOMODO_VAULT_PROGRAM_SHA256:hash}),{file,sha256:hash});
  assert.throws(()=>vaultProgramFile({KOMODO_VAULT_PROGRAM_FILE:file,KOMODO_VAULT_PROGRAM_SHA256:'0'.repeat(64)}),/mismatch/);
  assert.throws(()=>vaultProgramFile({KOMODO_VAULT_PROGRAM_FILE:file,KOMODO_VAULT_PROGRAM_SHA256:'bad'}),/Invalid/);
  writeFileSync(file,'changed');assert.throws(()=>vaultProgramFile({KOMODO_VAULT_PROGRAM_FILE:file,KOMODO_VAULT_PROGRAM_SHA256:hash}),/mismatch/);
 } finally {rmSync(dir,{recursive:true,force:true})}
});
