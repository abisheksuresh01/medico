import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import SEAL from "node-seal";

const BASE_URL = process.env.TEST_BASE_URL ?? "http://localhost:3417";
const DEGREE = 8192;
const SCALE = 2 ** 35;
const MODULUS_BITS = [55, 35, 35, 35, 55];
const ROTATIONS = [1, 2, 4, 8, 16];

const model = JSON.parse(
  await readFile(new URL("../lib/trained-consultation-model.json", import.meta.url), "utf8"),
);

function plaintextLogit(features) {
  const hidden = model.weights.hiddenWeights.map((weights, unit) => {
    const value = weights.reduce(
      (sum, weight, feature) => sum + weight * features[feature],
      model.weights.hiddenBias[unit],
    );
    return value + value * value;
  });
  return model.weights.outputWeights.reduce(
    (sum, weight, unit) => sum + weight * hidden[unit],
    model.weights.outputBias,
  );
}

test("the synthetic model has a reproducible held-out evaluation", () => {
  assert.equal(model.dataset.rows, 9000);
  assert.equal(model.dataset.type, "deterministic synthetic paired consultations");
  assert.equal(model.architecture.inputs, 20);
  assert.equal(model.architecture.hiddenUnits, 6);
  assert.ok(model.testMetrics.sensitivity > 0.9);
  assert.ok(model.testMetrics.specificity > 0.65);
  assert.match(model.disclaimer, /not for clinical use/i);
});

test("encrypted neural-network inference matches plaintext inference", async () => {
  const routeSource = await readFile(
    new URL("../app/api/infer/route.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(routeSource, /Decryptor|SecretKey|secretKey|\.decode\(/);
  assert.match(routeSource, /multiplyPlain/);
  assert.match(routeSource, /rotateVector/);
  assert.match(routeSource, /relinearize/);
  assert.match(routeSource, /rescaleToNext/);

  const seal = await SEAL();
  const parameters = seal.EncryptionParameters(seal.SchemeType.ckks);
  parameters.setPolyModulusDegree(DEGREE);
  parameters.setCoeffModulus(
    seal.CoeffModulus.Create(DEGREE, Int32Array.from(MODULUS_BITS)),
  );
  const context = seal.Context(parameters, true, seal.SecurityLevel.tc128);
  assert.equal(context.parametersSet(), true);

  const encoder = seal.CKKSEncoder(context);
  const keyGenerator = seal.KeyGenerator(context);
  const publicKey = keyGenerator.createPublicKey();
  const secretKey = keyGenerator.secretKey();
  const galoisKeys = keyGenerator.createGaloisKeys(Int32Array.from(ROTATIONS));
  const relinKeys = keyGenerator.createRelinKeys();
  const encryptor = seal.Encryptor(context, publicKey);
  const decryptor = seal.Decryptor(context, secretKey);
  const compression = seal.ComprModeType.zlib;

  const samples = [
    Array(20).fill(0),
    [0.5, 1.2, 1, -0.2, 2, -0.3, 0.8, -0.5, 0.2, 1.8, -0.1, 2, 0, 2.4, 0.4, -2.2, 0.1, 2.2, -0.3, 2.1],
    [-0.8, -0.4, -0.6, -0.3, -0.3, -0.3, -0.8, 0.6, -0.2, -0.4, 0.1, -0.2, 0, -0.2, 0.1, 0.2, -0.4, -0.3, 0.2, -0.5],
  ];

  for (const features of samples) {
    const plain = encoder.encode(Float64Array.from(features), SCALE);
    const encrypted = encryptor.encrypt(plain);
    const response = await fetch(new URL("/api/infer", BASE_URL), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        modelId: model.id,
        profileId: "ckks-8192-55-35x3-55-consultation-v1",
        ciphertext: encrypted.save(compression),
        galoisKeys: galoisKeys.save(compression),
        relinKeys: relinKeys.save(compression),
      }),
    });

    const payload = await response.json();
    assert.equal(response.status, 200, JSON.stringify(payload));
    assert.equal(payload.metrics.levelsConsumed, 3);
    assert.deepEqual(payload.metrics.operations, {
      additions: 42,
      multiplications: 18,
      rotations: 30,
      rescales: 18,
      relinearizations: 6,
    });

    const encryptedOutput = seal.CipherText();
    encryptedOutput.load(context, payload.ciphertext);
    const actual = encoder.decode(decryptor.decrypt(encryptedOutput))[0];
    const expected = plaintextLogit(features);
    const error = Math.abs(actual - expected);
    assert.ok(error < 2e-3, `CKKS error ${error} exceeded tolerance`);
    const encryptedDecision = 1 / (1 + Math.exp(-actual)) >= model.threshold;
    const plaintextDecision = 1 / (1 + Math.exp(-expected)) >= model.threshold;
    assert.equal(encryptedDecision, plaintextDecision);

    encryptedOutput.delete();
    encrypted.delete();
    plain.delete();
  }

  decryptor.delete();
  encryptor.delete();
  relinKeys.delete();
  galoisKeys.delete();
  secretKey.delete();
  publicKey.delete();
  keyGenerator.delete();
  encoder.delete();
  context.delete();
  parameters.delete();
});

test("the evaluator rejects an unexpected model", async () => {
  const response = await fetch(new URL("/api/infer", BASE_URL), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      modelId: "unknown-model",
      profileId: "ckks-8192-55-35x3-55-consultation-v1",
      ciphertext: "x",
      galoisKeys: "x",
      relinKeys: "x",
    }),
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /mismatch/i);
});
