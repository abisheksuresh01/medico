import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import SEAL from "node-seal";

const PROFILE_ID = "ckks-8192-55-35x3-55-v1";
const MODEL_ID = "private-polynomial-classifier-v1";
const DEGREE = 8192;
const SCALE = 2 ** 35;
const MODULUS_BITS = [55, 35, 35, 35, 55];
const WEIGHTS = [0.65, -0.25, 0.45, 0.15];
const BIAS = 0.1;

const BASE_URL = process.env.TEST_BASE_URL ?? "http://localhost:3417";

function expected(features) {
  const linear = WEIGHTS.reduce(
    (sum, weight, index) => sum + weight * features[index],
    BIAS,
  );
  return 0.5 + 0.197 * linear - 0.004 * linear ** 3;
}

test("the evaluator computes the polynomial model without the secret key", async () => {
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
  assert.equal(
    MODULUS_BITS.reduce((sum, bits) => sum + bits, 0) <=
      seal.CoeffModulus.MaxBitCount(DEGREE, seal.SecurityLevel.tc128),
    true,
  );

  const encoder = seal.CKKSEncoder(context);
  const keyGenerator = seal.KeyGenerator(context);
  const publicKey = keyGenerator.createPublicKey();
  const secretKey = keyGenerator.secretKey();
  const galoisKeys = keyGenerator.createGaloisKeys(Int32Array.from([1, 2]));
  const relinKeys = keyGenerator.createRelinKeys();
  const encryptor = seal.Encryptor(context, publicKey);
  const decryptor = seal.Decryptor(context, secretKey);
  const compression = seal.ComprModeType.zlib;

  const samples = [
    [0.8, -0.4, 0.3, 0.5],
    [0.95, -0.75, 0.82, 0.68],
    [-0.4, 0.7, -0.55, 0.1],
  ];

  for (const features of samples) {
    const plain = encoder.encode(Float64Array.from(features), SCALE);
    const encrypted = encryptor.encrypt(plain);
    const response = await fetch(new URL("/api/infer", BASE_URL), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        modelId: MODEL_ID,
        profileId: PROFILE_ID,
        ciphertext: encrypted.save(compression),
        galoisKeys: galoisKeys.save(compression),
        relinKeys: relinKeys.save(compression),
      }),
    });
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.metrics.levelsConsumed, 3);
    assert.deepEqual(payload.metrics.operations, {
      additions: 5,
      multiplications: 5,
      rotations: 2,
      rescales: 5,
      relinearizations: 2,
    });

    const encryptedOutput = seal.CipherText();
    encryptedOutput.load(context, payload.ciphertext);
    const actual = encoder.decode(decryptor.decrypt(encryptedOutput))[0];
    const error = Math.abs(actual - expected(features));
    assert.ok(error < 1e-4, `CKKS error ${error} exceeded tolerance`);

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

test("the evaluator rejects an unexpected model or profile", async () => {
  const response = await fetch(new URL("/api/infer", BASE_URL), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      modelId: "unknown-model",
      profileId: PROFILE_ID,
      ciphertext: "x",
      galoisKeys: "x",
      relinKeys: "x",
    }),
  });

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /mismatch/i);
});
