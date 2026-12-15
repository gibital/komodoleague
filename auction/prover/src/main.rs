//! Private inputs enter over stdin, never through process arguments.
//! Only the proof bytes (not the openings) belong on Solana.
use curve25519_dalek::scalar::Scalar;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use solana_zk_sdk::{
    encryption::{
        elgamal::{ElGamalCiphertext, ElGamalKeypair, ElGamalPubkey},
        grouped_elgamal::GroupedElGamal,
        pedersen::{Pedersen, PedersenOpening, G},
    },
    zk_elgamal_proof_program::{
        build_batched_range_proof_u64_data, build_grouped_ciphertext_2_handles_validity_proof_data,
        build_zero_ciphertext_proof_data, VerifyZkProof,
    },
};
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let v: Value = serde_json::from_reader(std::io::stdin())?;
    let bytes = |name: &str| hex::decode(v[name].as_str().unwrap_or(""));
    let output = match v["op"].as_str() {
        Some("key") => {
            let key = ElGamalKeypair::new_rand();
            json!({"reader":hex::encode(key.pubkey().to_bytes()),"secret":hex::encode(<[u8;64]>::from(&key))})
        }
        Some("open") => {
            let key = ElGamalKeypair::try_from(bytes("secret")?.as_slice())?;
            let cipher = ElGamalCiphertext::from_bytes(&bytes("cipher")?).ok_or("cipher")?;
            let ticks = match v["ticks"].as_u64() {
                Some(n) => n,
                None => {
                    // Small rehearsal amounts avoid initializing the full discrete-log table.
                    let target = cipher.decrypt(key.secret()).target;
                    let mut point = G;
                    (1..=4096u64)
                        .find(|_| {
                            let found = point == target;
                            point += G;
                            found
                        })
                        .or_else(|| cipher.decrypt_u32(key.secret()))
                        .ok_or("out of range")?
                }
            };
            let proof = build_zero_ciphertext_proof_data(&key, &cipher.subtract_amount(ticks))?;
            proof.verify_proof()?;
            json!({"ticks":ticks,"proof":hex::encode(bytemuck::bytes_of(&proof))})
        }
        Some("lock") => {
            let reader = ElGamalPubkey::try_from(bytes("reader")?.as_slice())?;
            let free = v["free"].as_u64().ok_or("balance")?;
            let delta = v["delta"].as_u64().ok_or("delta")?;
            if delta == 0 || delta > free || free > u32::MAX as u64 {
                return Err("invalid raise".into());
            }
            let mask = PedersenOpening::from_bytes(&bytes("mask")?).ok_or("mask")?;
            let (commit, opening) = Pedersen::new(delta);
            let next = &mask - &opening;
            let change = Pedersen::with(free - delta, &next);
            let season: [u8; 32] = bytes("season")?.try_into().map_err(|_| "season")?;
            let owner: [u8; 32] = bytes("owner")?.try_into().map_err(|_| "owner")?;
            let id = u8::try_from(v["id"].as_u64().ok_or("id")?)?;
            let order = v["order"].as_u64().ok_or("order")?;
            let mut tag: [u8; 32] = Sha256::new()
                .chain_update(b"komodo-lock-v1")
                .chain_update(season)
                .chain_update(owner)
                .chain_update([id])
                .chain_update(order.to_le_bytes())
                .finalize()
                .into();
            tag[31] = 0;
            let tagged = &opening + &PedersenOpening::new(Scalar::from_bytes_mod_order(tag));
            let above_min = Pedersen::with(delta - 1, &tagged);
            let range = build_batched_range_proof_u64_data(
                vec![&above_min, &change],
                vec![delta - 1, free - delta],
                vec![32, 32],
                vec![&tagged, &next],
            )?;
            range.verify_proof()?;
            let unused = ElGamalPubkey::default();
            let encrypted = GroupedElGamal::encrypt_with([&reader, &unused], delta, &opening);
            let validity = build_grouped_ciphertext_2_handles_validity_proof_data(
                &reader, &unused, &encrypted, delta, &opening,
            )?;
            validity.verify_proof()?;
            let cipher = ElGamalCiphertext {
                commitment: commit,
                handle: reader.decrypt_handle(&opening),
            };
            json!({"mask":hex::encode(next.to_bytes()),"cipher":hex::encode(cipher.to_bytes()),"range":hex::encode(bytemuck::bytes_of(&range)),"validity":hex::encode(bytemuck::bytes_of(&validity))})
        }
        _ => return Err("request".into()),
    };
    println!("{output}");
    Ok(())
}
