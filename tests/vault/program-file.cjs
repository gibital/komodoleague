const {createHash}=require('node:crypto');
const {readFileSync}=require('node:fs');
const path=require('node:path');

// Identifies the bytes being selected; a checksum does not prove which source
// produced them, and the file must remain unchanged while the test runs.
function vaultProgramFile(env=process.env) {
 const file=path.resolve(env.KOMODO_VAULT_PROGRAM_FILE||path.join(__dirname,'../../programs/komodo-vault/target/deploy/komodo_vault.so'));
 const expected=env.KOMODO_VAULT_PROGRAM_SHA256;
 if(expected!==undefined&&!/^[a-f0-9]{64}$/.test(expected))throw new Error('Invalid vault program SHA-256');
 const sha256=createHash('sha256').update(readFileSync(file)).digest('hex');
 if(expected!==undefined&&sha256!==expected)throw new Error('Vault program SHA-256 mismatch');
 return {file,sha256};
}
module.exports={vaultProgramFile};
