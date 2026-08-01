import trainedModel from "./trained-consultation-model.json";

export const CKKS_PROFILE = {
  id: "ckks-8192-55-35x3-55-consultation-v1",
  polyModulusDegree: 8192,
  coeffModulusBits: [55, 35, 35, 35, 55] as const,
  scaleBits: 35,
  securityBits: 128,
  slots: 4096,
  rotations: [1, 2, 4, 8, 16] as const,
};

export const CONSULTATION_MODEL = trainedModel;

export const CONDITION_KEYS = [
  "diabetes",
  "hypertension",
  "heart_disease",
  "respiratory_disease",
  "kidney_disease",
] as const;

export type ConditionKey = (typeof CONDITION_KEYS)[number];

export type ConsultationMeasurements = {
  date: string;
  systolic: number;
  heartRate: number;
  temperature: number;
  spo2: number;
  glucose: number;
  symptomSeverity: number;
};

export type ConsultationInput = {
  name: string;
  age: number;
  bloodGroup: string;
  conditions: Record<ConditionKey, boolean>;
  medicationCount: number;
  previous: ConsultationMeasurements;
  current: ConsultationMeasurements;
};

export type FeatureVector = number[];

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

function daysBetween(previous: string, current: string) {
  const previousTime = Date.parse(previous);
  const currentTime = Date.parse(current);
  if (!Number.isFinite(previousTime) || !Number.isFinite(currentTime)) return 1;
  return Math.max(1, Math.round((currentTime - previousTime) / 86_400_000));
}

export function rawConsultationFeatures(input: ConsultationInput) {
  return {
    age: input.age,
    diabetes: Number(input.conditions.diabetes),
    hypertension: Number(input.conditions.hypertension),
    heart_disease: Number(input.conditions.heart_disease),
    respiratory_disease: Number(input.conditions.respiratory_disease),
    kidney_disease: Number(input.conditions.kidney_disease),
    medication_count: input.medicationCount,
    days_between: daysBetween(input.previous.date, input.current.date),
    previous_systolic: input.previous.systolic,
    current_systolic: input.current.systolic,
    previous_heart_rate: input.previous.heartRate,
    current_heart_rate: input.current.heartRate,
    previous_temperature: input.previous.temperature,
    current_temperature: input.current.temperature,
    previous_spo2: input.previous.spo2,
    current_spo2: input.current.spo2,
    previous_glucose: input.previous.glucose,
    current_glucose: input.current.glucose,
    previous_symptom_severity: input.previous.symptomSeverity,
    current_symptom_severity: input.current.symptomSeverity,
  };
}

export function normalizeConsultationInput(input: ConsultationInput): FeatureVector {
  const raw = rawConsultationFeatures(input);
  return CONSULTATION_MODEL.features.map(
    (feature) =>
      (raw[feature.key as keyof typeof raw] - feature.mean) /
      feature.standardDeviation,
  );
}

export function sigmoid(value: number) {
  const bounded = Math.min(30, Math.max(-30, value));
  return 1 / (1 + Math.exp(-bounded));
}

export function plaintextInference(features: readonly number[]) {
  const { hiddenWeights, hiddenBias, outputWeights, outputBias } =
    CONSULTATION_MODEL.weights;
  const quadratic = CONSULTATION_MODEL.architecture.activationQuadratic;
  const hidden = hiddenWeights.map((weights, unit) => {
    const preActivation = weights.reduce(
      (sum, weight, feature) => sum + weight * (features[feature] ?? 0),
      hiddenBias[unit],
    );
    return preActivation + quadratic * preActivation * preActivation;
  });
  const logit = outputWeights.reduce(
    (sum, weight, unit) => sum + weight * hidden[unit],
    outputBias,
  );
  const probability = sigmoid(logit);
  return {
    logit,
    probability,
    consultationRequired: probability >= CONSULTATION_MODEL.threshold,
  };
}

export function approximateBase64Bytes(value: string) {
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((value.length * 3) / 4) - padding);
}
