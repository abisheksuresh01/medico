export const CKKS_PROFILE = {
  id: "ckks-8192-55-35x3-55-v1",
  polyModulusDegree: 8192,
  coeffModulusBits: [55, 35, 35, 35, 55] as const,
  scaleBits: 35,
  securityBits: 128,
  slots: 4096,
  rotations: [1, 2] as const,
};

export const PRIVATE_MODEL = {
  id: "private-polynomial-classifier-v1",
  featureLabels: ["Signal A", "Signal B", "Signal C", "Signal D"] as const,
  weights: [0.65, -0.25, 0.45, 0.15] as const,
  bias: 0.1,
  activation: {
    constant: 0.5,
    linear: 0.197,
    cubic: -0.004,
  },
};

export type FeatureVector = [number, number, number, number];

export type InferenceRequest = {
  modelId: string;
  profileId: string;
  ciphertext: string;
  galoisKeys: string;
  relinKeys: string;
};

export type EvaluatorMetrics = {
  computeMs: number;
  operations: {
    additions: number;
    multiplications: number;
    rotations: number;
    rescales: number;
    relinearizations: number;
  };
  inputCiphertextBytes: number;
  outputCiphertextBytes: number;
  levelsConsumed: number;
  trace: string[];
};

export type InferenceResponse = {
  ciphertext: string;
  metrics: EvaluatorMetrics;
};

export function plaintextInference(features: readonly number[]) {
  const linear = PRIVATE_MODEL.weights.reduce(
    (sum, weight, index) => sum + weight * (features[index] ?? 0),
    PRIVATE_MODEL.bias,
  );
  const { constant, linear: linearCoeff, cubic } = PRIVATE_MODEL.activation;
  const output = constant + linearCoeff * linear + cubic * linear ** 3;

  return { linear, output };
}

export function approximateBase64Bytes(value: string) {
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((value.length * 3) / 4) - padding);
}

