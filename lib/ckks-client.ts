"use client";

import {
  CKKS_PROFILE,
  PRIVATE_MODEL,
  approximateBase64Bytes,
  plaintextInference,
  type FeatureVector,
  type InferenceRequest,
  type InferenceResponse,
} from "./ckks-model";
import { createVerifiedContext } from "./ckks-context";

export type InferenceStage =
  | "initializing"
  | "keygen"
  | "encoding"
  | "encrypting"
  | "evaluating"
  | "decrypting"
  | "verified";

export type EncryptedInferenceResult = {
  plaintextLinear: number;
  plaintextOutput: number;
  decryptedOutput: number;
  absoluteError: number;
  precisionDigits: number;
  totalMs: number;
  keygenMs: number;
  encryptionMs: number;
  roundTripMs: number;
  decryptionMs: number;
  requestBytes: number;
  publicMaterialBytes: number;
  ciphertextPreview: string;
  server: InferenceResponse["metrics"];
  security: {
    requestedModulusBits: number;
    maximumModulusBits: number;
    parametersAccepted: boolean;
  };
};

type ProgressHandler = (stage: InferenceStage) => void;

export async function runEncryptedInference(
  features: FeatureVector,
  onProgress: ProgressHandler,
): Promise<EncryptedInferenceResult> {
  const totalStarted = performance.now();
  onProgress("initializing");

  const { default: SEAL } = await import("node-seal");
  const seal = await SEAL();
  const scale = 2 ** CKKS_PROFILE.scaleBits;
  const cleanup: Array<{ delete(): void }> = [];

  try {
    const verified = createVerifiedContext(seal);
    cleanup.push(verified.context, verified.parameters);

    onProgress("keygen");
    const keygenStarted = performance.now();
    const keyGenerator = seal.KeyGenerator(verified.context);
    const publicKey = keyGenerator.createPublicKey();
    const secretKey = keyGenerator.secretKey();
    const galoisKeys = keyGenerator.createGaloisKeys(
      Int32Array.from(CKKS_PROFILE.rotations),
    );
    const relinKeys = keyGenerator.createRelinKeys();
    const keygenMs = performance.now() - keygenStarted;
    cleanup.push(keyGenerator, publicKey, secretKey, galoisKeys, relinKeys);

    const encoder = seal.CKKSEncoder(verified.context);
    const encryptor = seal.Encryptor(verified.context, publicKey);
    const decryptor = seal.Decryptor(verified.context, secretKey);
    cleanup.push(encoder, encryptor, decryptor);

    onProgress("encoding");
    const encodedInput = encoder.encode(Float64Array.from(features), scale);
    if (!encodedInput) throw new Error("CKKS encoder did not return a plaintext.");
    cleanup.push(encodedInput);

    onProgress("encrypting");
    const encryptionStarted = performance.now();
    const encryptedInput = encryptor.encrypt(encodedInput);
    if (!encryptedInput) throw new Error("CKKS encryptor did not return a ciphertext.");
    cleanup.push(encryptedInput);
    const compression = seal.ComprModeType.zlib;
    const serializedCiphertext = encryptedInput.save(compression);
    const serializedGaloisKeys = galoisKeys.save(compression);
    const serializedRelinKeys = relinKeys.save(compression);
    const encryptionMs = performance.now() - encryptionStarted;

    const request: InferenceRequest = {
      modelId: PRIVATE_MODEL.id,
      profileId: CKKS_PROFILE.id,
      ciphertext: serializedCiphertext,
      galoisKeys: serializedGaloisKeys,
      relinKeys: serializedRelinKeys,
    };
    const requestBytes = new TextEncoder().encode(JSON.stringify(request)).byteLength;
    const publicMaterialBytes =
      approximateBase64Bytes(serializedGaloisKeys) +
      approximateBase64Bytes(serializedRelinKeys);

    onProgress("evaluating");
    const roundTripStarted = performance.now();
    const response = await fetch("/api/infer", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
    });
    const payload = (await response.json()) as InferenceResponse & { error?: string };
    if (!response.ok || payload.error) {
      throw new Error(payload.error ?? `Evaluator returned HTTP ${response.status}.`);
    }
    const roundTripMs = performance.now() - roundTripStarted;

    onProgress("decrypting");
    const decryptionStarted = performance.now();
    const encryptedOutput = seal.CipherText();
    encryptedOutput.load(verified.context, payload.ciphertext);
    cleanup.push(encryptedOutput);
    const decrypted = decryptor.decrypt(encryptedOutput);
    if (!decrypted) throw new Error("CKKS decryptor did not return a plaintext.");
    cleanup.push(decrypted);
    const decoded = encoder.decode(decrypted);
    const decryptedOutput = decoded[0];
    const decryptionMs = performance.now() - decryptionStarted;

    const plaintext = plaintextInference(features);
    const absoluteError = Math.abs(decryptedOutput - plaintext.output);
    const precisionDigits = Math.max(
      0,
      Math.min(12, Math.floor(-Math.log10(Math.max(absoluteError, 1e-12)))),
    );
    onProgress("verified");

    return {
      plaintextLinear: plaintext.linear,
      plaintextOutput: plaintext.output,
      decryptedOutput,
      absoluteError,
      precisionDigits,
      totalMs: performance.now() - totalStarted,
      keygenMs,
      encryptionMs,
      roundTripMs,
      decryptionMs,
      requestBytes,
      publicMaterialBytes,
      ciphertextPreview: serializedCiphertext.slice(0, 132),
      server: payload.metrics,
      security: {
        requestedModulusBits: verified.requestedBits,
        maximumModulusBits: verified.maximumBits,
        parametersAccepted: true,
      },
    };
  } finally {
    for (const item of cleanup.reverse()) {
      try {
        item.delete();
      } catch {
        // Best-effort release of WASM-owned objects.
      }
    }
  }
}

