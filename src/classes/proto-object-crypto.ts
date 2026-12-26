/**
 * ProtoObjectCrypto - Cryptographic utilities for ProtoObject
 * @description Provides encryption, hashing, and digital signature capabilities
 * @author Siarhei Dudko <siarhei@dudko.dev>
 */

import {
  createHash,
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto";
import { ProtoObject } from "./proto-object.js";
import type { ProtoObjectDynamicMethods } from "../types/dynamic-methods.js";

/* eslint-disable no-unused-vars */
/**
 * Encryption algorithms supported
 */
export enum EncryptionAlgorithm {
  AES256 = "aes-256-cbc",
  AES192 = "aes-192-cbc",
  AES128 = "aes-128-cbc",
}

/**
 * Hash algorithms supported
 */
export enum HashAlgorithm {
  SHA256 = "sha256",
  SHA512 = "sha512",
  MD5 = "md5",
}

/**
 * Key derivation functions supported
 */
export enum KeyDerivation {
  SCRYPT = "scrypt",
}

/**
 * Encrypted data structure
 */
export interface EncryptedData {
  algorithm: EncryptionAlgorithm;
  data: string;
  iv: string;
  salt: string;
  /** Absent in data encrypted before 2.2.0, which used a single SHA-256 */
  kdf?: KeyDerivation;
}

/**
 * Static methods interface for Crypto ProtoObject classes
 */
export interface ProtoObjectCryptoStaticMethods<
  T extends ProtoObjectDynamicMethods<T>,
> {
  new (data?: Partial<T>): T;
  fromJSON<U extends ProtoObjectDynamicMethods<U>>(data: {
    [key: string]: unknown;
  }): U;
}
/* eslint-enable no-unused-vars */

/**
 * Key length in bytes for each algorithm
 */
const KEY_LENGTHS: { [key in EncryptionAlgorithm]: number } = {
  [EncryptionAlgorithm.AES256]: 32,
  [EncryptionAlgorithm.AES192]: 24,
  [EncryptionAlgorithm.AES128]: 16,
};

/**
 * scrypt cost parameters. Changing them makes existing data unreadable:
 * introduce a new KeyDerivation value instead.
 */
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 5 };

/**
 * Derive an encryption key from a password
 */
function deriveKey(
  password: string,
  salt: string,
  algorithm: EncryptionAlgorithm,
  kdf?: KeyDerivation
): Buffer {
  if (kdf === undefined) {
    // Data encrypted before 2.2.0: read only, never written
    return createHash("sha256")
      .update(password + salt)
      .digest();
  }
  if (kdf !== KeyDerivation.SCRYPT) {
    throw new Error(`Unsupported key derivation: ${kdf}`);
  }
  return scryptSync(
    password,
    Buffer.from(salt, "hex"),
    KEY_LENGTHS[algorithm],
    SCRYPT_OPTIONS
  );
}

/**
 * Base class for Crypto-enabled ProtoObjects
 */
export class ProtoObjectCrypto<
  T extends ProtoObjectDynamicMethods<T>,
> extends ProtoObject<T> {
  private _hash?: string;

  constructor(data?: Partial<T>) {
    super(data);
  }

  /**
   * Generate hash of the object
   * @param algorithm - Hash algorithm to use
   * @returns Hash string
   */
  generateHash(algorithm: HashAlgorithm = HashAlgorithm.SHA256): string {
    const data = JSON.stringify(this.toJSON());
    const hash = createHash(algorithm).update(data).digest("hex");
    this._hash = hash;
    return hash;
  }

  /**
   * Get stored hash
   * @returns Hash string or undefined
   */
  getHash(): string | undefined {
    return this._hash;
  }

  /**
   * Encrypt object data
   * @param password - Encryption password
   * @param algorithm - Encryption algorithm
   * @returns Encrypted data structure
   */
  encrypt(
    password: string,
    algorithm: EncryptionAlgorithm = EncryptionAlgorithm.AES256
  ): EncryptedData {
    const data = JSON.stringify(this.toJSON());
    const salt = randomBytes(16).toString("hex");
    const iv = randomBytes(16);
    const kdf = KeyDerivation.SCRYPT;
    const key = deriveKey(password, salt, algorithm, kdf);

    const cipher = createCipheriv(algorithm, key, iv);
    let encrypted = cipher.update(data, "utf8", "hex");
    encrypted += cipher.final("hex");

    return {
      algorithm,
      data: encrypted,
      iv: iv.toString("hex"),
      salt,
      kdf,
    };
  }

  /**
   * Decrypt encrypted data
   * @param encryptedData - Encrypted data structure
   * @param password - Decryption password
   * @returns Decrypted object data
   */
  static decrypt(encryptedData: EncryptedData, password: string): any {
    const { algorithm, data, iv, salt, kdf } = encryptedData;
    const key = deriveKey(password, salt, algorithm, kdf);

    const decipher = createDecipheriv(algorithm, key, Buffer.from(iv, "hex"));
    let decrypted = decipher.update(data, "hex", "utf8");
    decrypted += decipher.final("utf8");

    return JSON.parse(decrypted);
  }

  /**
   * Generate random salt for encryption
   * @param length - Salt length in bytes
   * @returns Hex string salt
   */
  static generateSalt(length: number = 16): string {
    return randomBytes(length).toString("hex");
  }

  /**
   * Verify hash of the object
   * @param expectedHash - Expected hash value
   * @param algorithm - Hash algorithm used
   * @returns True if hash matches
   */
  verifyHash(
    expectedHash: string,
    algorithm: HashAlgorithm = HashAlgorithm.SHA256
  ): boolean {
    const currentHash = this.generateHash(algorithm);
    return currentHash === expectedHash;
  }

  /**
   * Create encrypted backup of the object
   * @param password - Encryption password
   * @param algorithm - Encryption algorithm
   * @returns Encrypted backup data
   */
  createEncryptedBackup(
    password: string,
    algorithm: EncryptionAlgorithm = EncryptionAlgorithm.AES256
  ) {
    const hash = this.generateHash();
    const encrypted = this.encrypt(password, algorithm);

    return {
      hash,
      encrypted,
      timestamp: Date.now(),
      algorithm,
    };
  }
}
