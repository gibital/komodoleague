//! Private inputs enter over stdin, never through process arguments.
//! Only the proof bytes (not the openings) belong on Solana.
use crypto_box::{aead::OsRng, PublicKey, SecretKey};
use curve25519_dalek::scalar::Scalar;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use solana_zk_sdk::{
    encryption::{
        elgamal::{ElGamalCiphertext, ElGamalKeypair, ElGamalPubkey},
        grouped_elgamal::GroupedElGamal,
        pedersen::{Pedersen, PedersenCommitment, PedersenOpening, G},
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
        Some("party") => {
            let key = SecretKey::generate(&mut OsRng);
            json!({"public":hex::encode(key.public_key().to_bytes()),"private":hex::encode(key.to_bytes())})
        }
        Some("verify_share") => {
            let key = SecretKey::from_slice(&bytes("key")?)?;
            let share = key.unseal(&bytes("box")?).map_err(|_| "invalid box")?;
            let index = v["index"]
                .as_u64()
                .filter(|n| (1..=3).contains(n))
                .ok_or("index")?;
            let constant = PedersenCommitment::from_bytes(&bytes("commit")?).ok_or("constant")?;
            let slope = PedersenCommitment::from_bytes(&bytes("slope")?).ok_or("slope")?;
            if share.len() != 64 {
                return Err("invalid share".into());
            }
            let value = PedersenOpening::from_bytes(&share[..32]).ok_or("value")?;
            let mask = PedersenOpening::from_bytes(&share[32..]).ok_or("mask")?;
            let actual = Pedersen::with(*value.get_scalar(), &mask);
            if *actual.get_point() != constant.get_point() + Scalar::from(index) * slope.get_point()
            {
                return Err("share does not match bid".into());
            }
            json!(true)
        }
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
            let mut out = json!({"mask":hex::encode(next.to_bytes()),"cipher":hex::encode(cipher.to_bytes()),"range":hex::encode(bytemuck::bytes_of(&range)),"validity":hex::encode(bytemuck::bytes_of(&validity))});
            if let Some(keys) = v["parties"].as_array() {
                if keys.len() != 3 {
                    return Err("three parties required".into());
                }
                // Degree-one Shamir shares over the Ristretto scalar field. The
                // constant commitment is already authenticated by the lock proof.
                let a = PedersenOpening::new_rand();
                let b = PedersenOpening::new_rand();
                let slope = Pedersen::with(*a.get_scalar(), &b);
                let mut boxes = Vec::new();
                for (i, key) in keys.iter().enumerate() {
                    let pk = PublicKey::from_slice(&hex::decode(key.as_str().ok_or("party")?)?)?;
                    let x = Scalar::from(i as u64 + 1);
                    let y = Scalar::from(delta) + x * a.get_scalar();
                    let r = opening.get_scalar() + x * b.get_scalar();
                    let share = [y.to_bytes(), r.to_bytes()].concat();
                    boxes.push(hex::encode(
                        pk.seal(&mut OsRng, &share).map_err(|_| "seal")?,
                    ));
                }
                out["shares"] = json!({"slope":hex::encode(slope.to_bytes()),"boxes":boxes});
            }
            out
        }
        _ => return Err("request".into()),
    };
    println!("{output}");
    Ok(())
}
