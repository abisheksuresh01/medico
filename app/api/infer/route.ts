import SEAL from "node-seal/throws_wasm_cf_worker_es";
import wasm from "node-seal/seal_throws_wasm_cf_worker.wasm";
import { createVerifiedContext } from "../../../lib/ckks-context";
import {
  CKKS_PROFILE,
  PRIVATE_MODEL,
  approximateBase64Bytes,
  type InferenceRequest,
} from "../../../lib/ckks-model";

export const runtime = "edge";

const sealPromise = SEAL(wasm);
const MAX_SERIALIZED_FIELD = 12_000_000;

function validateRequest(value: unknown): asserts value is InferenceRequest {
  if (!value || typeof value !== "object") throw new Error("Invalid request body.");
  const payload = value as Partial<InferenceRequest>;
  if (payload.modelId !== PRIVATE_MODEL.id || payload.profileId !== CKKS_PROFILE.id) {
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
    const trace: string[] = [
      "ciphertext accepted",
      "secret key absent",
      "plaintext weights encoded",
    ];
    const started = performance.now();

    const encodedWeights = encoder.encode(
      Float64Array.from(PRIVATE_MODEL.weights),
      scale,
    );
    if (!encodedWeights) throw new Error("Could not encode model weights.");
    cleanup.push(encodedWeights);

    const score = evaluator.multiplyPlain(encryptedInput, encodedWeights);
    if (!score) throw new Error("Encrypted linear layer failed.");
    cleanup.push(score);
    evaluator.rescaleToNext(score, score);
    score.setScale(scale);
    trace.push("multiply plaintext weights", "rescale → level 1");

    const rotatedOne = evaluator.rotateVector(score, 1, galoisKeys);
    if (!rotatedOne) throw new Error("Rotation by one failed.");
    cleanup.push(rotatedOne);
    evaluator.add(score, rotatedOne, score);
    const rotatedTwo = evaluator.rotateVector(score, 2, galoisKeys);
    if (!rotatedTwo) throw new Error("Rotation by two failed.");
    cleanup.push(rotatedTwo);
    evaluator.add(score, rotatedTwo, score);
    trace.push("rotate +1", "add", "rotate +2", "add");

    const encodedBias = encoder.encode(
      Float64Array.from([PRIVATE_MODEL.bias]),
      scale,
    );
    if (!encodedBias) throw new Error("Could not encode model bias.");
    cleanup.push(encodedBias);
    evaluator.plainModSwitchTo(encodedBias, score.parmsId, encodedBias);
    evaluator.addPlain(score, encodedBias, score);
    trace.push("add plaintext bias");

    // p(z) = 0.5 + 0.197z - 0.004z³. The evaluator never decodes z.
    const squared = evaluator.square(score);
    if (!squared) throw new Error("Encrypted square failed.");
    cleanup.push(squared);
    evaluator.relinearize(squared, relinKeys, squared);
    evaluator.rescaleToNext(squared, squared);
    squared.setScale(scale);
    trace.push("square", "relinearize", "rescale → level 2");

    const encodedCubic = encoder.encode(
      Float64Array.from([PRIVATE_MODEL.activation.cubic]),
      scale,
    );
    if (!encodedCubic) throw new Error("Could not encode cubic coefficient.");
    cleanup.push(encodedCubic);
    evaluator.plainModSwitchTo(encodedCubic, score.parmsId, encodedCubic);
    const scaledScore = evaluator.multiplyPlain(score, encodedCubic);
    if (!scaledScore) throw new Error("Encrypted cubic coefficient failed.");
    cleanup.push(scaledScore);
    evaluator.rescaleToNext(scaledScore, scaledScore);
    scaledScore.setScale(scale);

    const cubicTerm = evaluator.multiply(squared, scaledScore);
    if (!cubicTerm) throw new Error("Encrypted cubic term failed.");
    cleanup.push(cubicTerm);
    evaluator.relinearize(cubicTerm, relinKeys, cubicTerm);
    evaluator.rescaleToNext(cubicTerm, cubicTerm);
    cubicTerm.setScale(scale);
    trace.push("multiply cubic coefficient", "multiply z³", "relinearize", "rescale → level 3");

    const encodedLinear = encoder.encode(
      Float64Array.from([PRIVATE_MODEL.activation.linear]),
      scale,
    );
    if (!encodedLinear) throw new Error("Could not encode linear coefficient.");
    cleanup.push(encodedLinear);
    evaluator.plainModSwitchTo(encodedLinear, score.parmsId, encodedLinear);
    const linearTerm = evaluator.multiplyPlain(score, encodedLinear);
    if (!linearTerm) throw new Error("Encrypted linear activation failed.");
    cleanup.push(linearTerm);
    evaluator.rescaleToNext(linearTerm, linearTerm);
    linearTerm.setScale(scale);
    evaluator.cipherModSwitchTo(linearTerm, cubicTerm.parmsId, linearTerm);
    linearTerm.setScale(scale);

    const encodedConstant = encoder.encode(
      Float64Array.from([PRIVATE_MODEL.activation.constant]),
      scale,
    );
    if (!encodedConstant) throw new Error("Could not encode activation constant.");
    cleanup.push(encodedConstant);
    evaluator.plainModSwitchTo(encodedConstant, cubicTerm.parmsId, encodedConstant);

    evaluator.add(cubicTerm, linearTerm, cubicTerm);
    evaluator.addPlain(cubicTerm, encodedConstant, cubicTerm);
    trace.push("align levels", "add linear term", "add activation constant");

    const computeMs = performance.now() - started;
    const compression = seal.ComprModeType.zlib;
    const encryptedOutput = cubicTerm.save(compression);

    return Response.json({
      ciphertext: encryptedOutput,
      metrics: {
        computeMs,
        operations: {
          additions: 5,
          multiplications: 5,
          rotations: 2,
          rescales: 5,
          relinearizations: 2,
        },
        inputCiphertextBytes: approximateBase64Bytes(payload.ciphertext),
        outputCiphertextBytes: approximateBase64Bytes(encryptedOutput),
        levelsConsumed: 3,
        trace,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Encrypted inference failed.";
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

