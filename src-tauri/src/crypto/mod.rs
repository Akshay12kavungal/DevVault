use crate::error::{AppError, AppResult};
use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use argon2::{Algorithm, Argon2, Params, Version};
use rand_core::{OsRng, RngCore};
use zeroize::Zeroizing;

pub const KDF_MEMORY_KIB: u32 = 65_536; // 64 MiB
pub const KDF_ITERATIONS: u32 = 3;
pub const KDF_PARALLELISM: u32 = 4;
pub const SALT_LEN: usize = 32;
pub const NONCE_LEN: usize = 12;
pub const KEY_LEN: usize = 32;

pub struct EncryptedBlob {
    pub ciphertext: Vec<u8>,
    pub nonce: [u8; NONCE_LEN],
}

pub fn random_salt() -> [u8; SALT_LEN] {
    let mut salt = [0u8; SALT_LEN];
    OsRng.fill_bytes(&mut salt);
    salt
}

pub fn random_key() -> Zeroizing<[u8; KEY_LEN]> {
    let mut key = Zeroizing::new([0u8; KEY_LEN]);
    OsRng.fill_bytes(&mut *key);
    key
}

pub fn random_nonce() -> [u8; NONCE_LEN] {
    let mut nonce = [0u8; NONCE_LEN];
    OsRng.fill_bytes(&mut nonce);
    nonce
}

pub fn derive_kek(
    password: &str,
    salt: &[u8],
    memory_kib: u32,
    iterations: u32,
    parallelism: u32,
) -> AppResult<Zeroizing<[u8; KEY_LEN]>> {
    let params = Params::new(memory_kib, iterations, parallelism, Some(KEY_LEN))
        .map_err(|e| AppError::Crypto(format!("Invalid Argon2id parameters: {}", e)))?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);

    let mut out = Zeroizing::new([0u8; KEY_LEN]);
    argon2
        .hash_password_into(password.as_bytes(), salt, &mut *out)
        .map_err(|e| AppError::Crypto(format!("Key derivation failed: {}", e)))?;
    Ok(out)
}

pub fn encrypt_with_aad(
    key: &[u8; KEY_LEN],
    plaintext: &[u8],
    aad: &[u8],
) -> AppResult<EncryptedBlob> {
    let cipher = Aes256Gcm::new_from_slice(key)
        .map_err(|e| AppError::Crypto(format!("Cipher init failed: {}", e)))?;
    let nonce_bytes = random_nonce();
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ciphertext = cipher
        .encrypt(
            nonce,
            Payload {
                msg: plaintext,
                aad,
            },
        )
        .map_err(|_| AppError::Crypto("Encryption failed".to_string()))?;

    Ok(EncryptedBlob {
        ciphertext,
        nonce: nonce_bytes,
    })
}

pub fn decrypt_with_aad(
    key: &[u8; KEY_LEN],
    ciphertext: &[u8],
    nonce_bytes: &[u8],
    aad: &[u8],
) -> AppResult<Zeroizing<Vec<u8>>> {
    if nonce_bytes.len() != NONCE_LEN {
        return Err(AppError::Crypto("Invalid nonce length".to_string()));
    }
    let cipher = Aes256Gcm::new_from_slice(key)
        .map_err(|e| AppError::Crypto(format!("Cipher init failed: {}", e)))?;
    let nonce = Nonce::from_slice(nonce_bytes);
    let plaintext = cipher
        .decrypt(
            nonce,
            Payload {
                msg: ciphertext,
                aad,
            },
        )
        .map_err(|_| AppError::AuthenticationFailed)?;

    Ok(Zeroizing::new(plaintext))
}

pub fn wrap_key(
    wrapping_key: &[u8; KEY_LEN],
    target_key: &[u8; KEY_LEN],
    aad: &[u8],
) -> AppResult<EncryptedBlob> {
    encrypt_with_aad(wrapping_key, target_key, aad)
}

pub fn unwrap_key(
    wrapping_key: &[u8; KEY_LEN],
    wrapped_key: &[u8],
    nonce_bytes: &[u8],
    aad: &[u8],
) -> AppResult<Zeroizing<[u8; KEY_LEN]>> {
    let raw = decrypt_with_aad(wrapping_key, wrapped_key, nonce_bytes, aad)?;
    if raw.len() != KEY_LEN {
        return Err(AppError::Crypto("Unwrapped key has invalid length".to_string()));
    }
    let mut key = Zeroizing::new([0u8; KEY_LEN]);
    key.copy_from_slice(&raw);
    Ok(key)
}

pub fn secret_aad(secret_id: &str, environment_id: &str, version: i64) -> Vec<u8> {
    format!("devvault:secret:{}:{}:{}", secret_id, environment_id, version).into_bytes()
}

pub fn vmk_aad(vault_id: &str) -> Vec<u8> {
    format!("devvault:vmk:{}", vault_id).into_bytes()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_encrypt_decrypt_with_aad() {
        let key = random_key();
        let aad = secret_aad("sec-1", "env-prod", 1);
        let secret = b"super-secret-api-key-12345";

        let enc = encrypt_with_aad(&key, secret, &aad).expect("encrypt should succeed");
        assert_ne!(enc.ciphertext, secret);

        let dec = decrypt_with_aad(&key, &enc.ciphertext, &enc.nonce, &aad)
            .expect("decrypt should succeed");
        assert_eq!(dec.as_slice(), secret);
    }

    #[test]
    fn rejects_wrong_aad_or_tampered_ciphertext() {
        let key = random_key();
        let aad = secret_aad("sec-1", "env-dev", 1);
        let wrong_aad = secret_aad("sec-1", "env-prod", 1);

        let mut enc = encrypt_with_aad(&key, b"db_password", &aad).unwrap();

        // Wrong AAD (e.g. swapped across environments) must fail
        assert!(decrypt_with_aad(&key, &enc.ciphertext, &enc.nonce, &wrong_aad).is_err());

        // Flipping one bit must fail AEAD authentication
        enc.ciphertext[0] ^= 0x01;
        assert!(decrypt_with_aad(&key, &enc.ciphertext, &enc.nonce, &aad).is_err());
    }

    #[test]
    fn argon2id_key_wrap_and_wrong_password() {
        let salt = random_salt();
        let kek = derive_kek("correct-horse-battery", &salt, 16_384, 2, 1).unwrap();
        let wrong_kek = derive_kek("wrong-password", &salt, 16_384, 2, 1).unwrap();

        let vmk = random_key();
        let aad = vmk_aad("vault-uuid-1");
        let wrapped = wrap_key(&kek, &vmk, &aad).unwrap();

        let unwrapped = unwrap_key(&kek, &wrapped.ciphertext, &wrapped.nonce, &aad).unwrap();
        assert_eq!(*unwrapped, *vmk);

        assert!(unwrap_key(&wrong_kek, &wrapped.ciphertext, &wrapped.nonce, &aad).is_err());
    }
}
