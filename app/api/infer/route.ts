import SEAL from "node-seal/throws_wasm_cf_worker_es";
import wasm from "node-seal/seal_throws_wasm_cf_worker.wasm";
import { createVerifiedContext } from "../../../lib/ckks-context";
import {
  CKKS_PROFILE,
  CONSULTATION_MODEL,
  approximateBase64Bytes,
  type InferenceRequest,
} from "../../../lib/ckks-model";

export const runtime = "edge";

const sealPromise = SEAL(wasm);
const MAX_SERIALIZED_FIELD = 18_000_000;

function validateRequest(value: unknown): asserts value is InferenceRequest {
  if (!value || typeof value !== "object") throw new Error("Invalid request body.");
  const payload = value as Partial<InferenceRequest>;
  if (
    payload.modelId !== CONSULTATION_MODEL.id ||
    payload.profileId !== CKKS_PROFILE.id
  ) {
    throw new Error("Model or CKKS profile mismatch.");
  }
  for (const key of ["ciphertext", "galoisKeys", "relinKeys"] as const) {
    const field = payload[key];
    if (typeof field !== "string" || field.length === 0) {
      throw new Error(`${key} is required.`);
    }
    if (field.length > MAX_SERIALIZED_FIELD) {
      throw new Error(`${key} exceeds the evaluator size limit.`);
    }
  }
}

export async function POST(request: Request) {
  const cleanup: Array<{ delete(): void }> = [];
  try {
    const payload = await request.json();
    validateRequest(payload);

    const seal = await sealPromise;
    const verified = createVerifiedContext(seal);
    cleanup.push(verified.context, verified.parameters);

    const encoder = seal.CKKSEncoder(verified.context);
    const evaluator = seal.Evaluator(verified.context);
    const encryptedInput = seal.CipherText();
    const galoisKeys = seal.GaloisKeys();
    const relinKeys = seal.RelinKeys();
    cleanup.push(encoder, evaluator, encryptedInput, galoisKeys, relinKeys);

    encryptedInput.load(verified.context, payload.ciphertext);
    galoisKeys.load(verified.context, payload.galoisKeys);
    relinKeys.load(verified.context, payload.relinKeys);

    const scale = 2 ** CKKS_PROFILE.scaleBits;
    const started = performance.now();
    const trace = [
      "encrypted 20-feature vector accepted",
      "private decryption material unavailable to evaluator",
      "six-neuron polynomial network started",
    ];
    let encryptedLogit: ReturnType<typeof seal.CipherText> | null = null;

    for (
      let unit = 0;
      unit < CONSULTATION_MODEL.architecture.hiddenUnits;
      unit += 1
    ) {
      const weights = encoder.encode(
        Float64Array.from(CONSULTATION_MODEL.weights.hiddenWeights[unit]),
        scale,
      );
      if (!weights) throw new Error(`Could not encode hidden unit ${unit}.`);
      cleanup.push(weights);

      const dotProduct = evaluator.multiplyPlain(encryptedInput, weights);
      if (!dotProduct) throw new Error(`Hidden unit ${unit} multiply failed.`);
      cleanup.push(dotProduct);
      evaluator.rescaleToNext(dotProduct, dotProduct);
      dotProduct.setScale(scale);

      for (const rotation of CKKS_PROFILE.rotations) {
        const rotated = evaluator.rotateVector(dotProduct, rotation, galoisKeys);
        if (!rotated) throw new Error(`Rotation ${rotation} failed.`);
        cleanup.push(rotated);
        evaluator.add(dotProduct, rotated, dotProduct);
      }

      const bias = encoder.encode(
        Float64Array.from([CONSULTATION_MODEL.weights.hiddenBias[unit]]),
        scale,
      );
      if (!bias) throw new Error(`Could not encode hidden bias ${unit}.`);
      cleanup.push(bias);
      evaluator.plainModSwitchTo(bias, dotProduct.parmsId, bias);
      evaluator.addPlain(dotProduct, bias, dotProduct);

      const activated = evaluator.square(dotProduct);
      if (!activated) throw new Error(`Hidden unit ${unit} square failed.`);
      cleanup.push(activated);
      evaluator.relinearize(activated, relinKeys, activated);
      evaluator.rescaleToNext(activated, activated);
      activated.setScale(scale);

      evaluator.cipherModSwitchTo(dotProduct, activated.parmsId, dotProduct);
      dotProduct.setScale(scale);
      evaluator.add(activated, dotProduct, activated);

      const outputWeight = encoder.encode(
        Float64Array.from([CONSULTATION_MODEL.weights.outputWeights[unit]]),
        scale,
      );
      if (!outputWeight) throw new Error(`Could not encode output weight ${unit}.`);
      cleanup.push(outputWeight);
      evaluator.plainModSwitchTo(outputWeight, activated.parmsId, outputWeight);

      const contribution = evaluator.multiplyPlain(activated, outputWeight);
      if (!contribution) throw new Error(`Output contribution ${unit} failed.`);
      cleanup.push(contribution);
      evaluator.rescaleToNext(contribution, contribution);
      contribution.setScale(scale);

      if (!encryptedLogit) {
        encryptedLogit = contribution;
      } else {
        evaluator.add(encryptedLogit, contribution, encryptedLogit);
      }
    }

    if (!encryptedLogit) throw new Error("Network produced no encrypted output.");

    const outputBias = encoder.encode(
      Float64Array.from([CONSULTATION_MODEL.weights.outputBias]),
      scale,
    );
    if (!outputBias) throw new Error("Could not encode output bias.");
    cleanup.push(outputBias);
    evaluator.plainModSwitchTo(outputBias, encryptedLogit.parmsId, outputBias);
    evaluator.addPlain(encryptedLogit, outputBias, encryptedLogit);
    trace.push(
      "encrypted hidden activations q(z) = z + z^2 evaluated",
      "encrypted output logit assembled",
      "encrypted result returned without inspection",
    );

    const computeMs = performance.now() - started;
    const encryptedOutput = encryptedLogit.save(seal.ComprModeType.zlib);

    return Response.json({
      ciphertext: encryptedOutput,
      metrics: {
        computeMs,
        operations: {
          additions: 42,
          multiplications: 18,
          rotations: 30,
          rescales: 18,
          relinearizations: 6,
        },
        inputCiphertextBytes: approximateBase64Bytes(payload.ciphertext),
        outputCiphertextBytes: approximateBase64Bytes(encryptedOutput),
        levelsConsumed: 3,
        trace,
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Encrypted inference failed.";
    return Response.json({ error: message }, { status: 400 });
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
