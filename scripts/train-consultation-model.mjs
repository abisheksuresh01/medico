import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const SEED = 20260801;
const ROWS = 9000;
const TRAIN_ROWS = 6000;
const VALIDATION_ROWS = 1500;
const HIDDEN_UNITS = 6;
const EPOCHS = 180;
const BATCH_SIZE = 128;
const LEARNING_RATE = 0.008;
// q(z) = z + z² is chosen because CKKS can evaluate it without an extra
// coefficient multiplication or multiplicative-depth level.
const ACTIVATION_QUADRATIC = 1;

const featureKeys = [
  "age",
  "diabetes",
  "hypertension",
  "heart_disease",
  "respiratory_disease",
  "kidney_disease",
  "medication_count",
  "days_between",
  "previous_systolic",
  "current_systolic",
  "previous_heart_rate",
  "current_heart_rate",
  "previous_temperature",
  "current_temperature",
  "previous_spo2",
  "current_spo2",
  "previous_glucose",
  "current_glucose",
  "previous_symptom_severity",
  "current_symptom_severity",
];

let randomState = SEED >>> 0;
function random() {
  randomState += 0x6d2b79f5;
  let value = randomState;
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
}

function normal(mean = 0, deviation = 1) {
  const u = Math.max(random(), Number.EPSILON);
  const v = random();
  return mean + deviation * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function sigmoid(value) {
  const bounded = clamp(value, -30, 30);
  return 1 / (1 + Math.exp(-bounded));
}

function isoDate(dayOffset) {
  const date = new Date(Date.UTC(2026, 0, 1 + dayOffset));
  return date.toISOString().slice(0, 10);
}

function makeSyntheticRecord(index) {
  const age = Math.round(clamp(normal(49, 18), 18, 90));
  const ageRisk = sigmoid((age - 53) / 12);
  const diabetes = random() < 0.08 + ageRisk * 0.18 ? 1 : 0;
  const hypertension = random() < 0.1 + ageRisk * 0.35 ? 1 : 0;
  const heartDisease = random() < 0.03 + ageRisk * 0.16 ? 1 : 0;
  const respiratoryDisease = random() < 0.1 ? 1 : 0;
  const kidneyDisease = random() < 0.025 + diabetes * 0.1 + ageRisk * 0.05 ? 1 : 0;
  const chronicCount =
    diabetes + hypertension + heartDisease + respiratoryDisease + kidneyDisease;
  const medicationCount = Math.round(
    clamp(chronicCount * 1.5 + normal(1.2, 1.2), 0, 12),
  );
  const daysBetween = Math.round(clamp(Math.exp(normal(3.35, 0.75)), 3, 180));

  const previousSystolic = clamp(
    109 + age * 0.24 + hypertension * 17 + kidneyDisease * 6 + normal(0, 9),
    85,
    205,
  );
  const previousHeartRate = clamp(
    73 + respiratoryDisease * 5 + heartDisease * 3 + normal(0, 8),
    48,
    140,
  );
  const previousTemperature = clamp(normal(36.75, 0.28), 35.5, 39.5);
  const previousSpo2 = clamp(
    98 - respiratoryDisease * 2.1 - heartDisease * 0.8 + normal(0, 0.9),
    85,
    100,
  );
  const previousGlucose = clamp(
    92 + diabetes * 66 + normal(0, diabetes ? 25 : 13),
    55,
    330,
  );
  const previousSymptoms = clamp(normal(2.4 + chronicCount * 0.25, 1.5), 0, 10);

  const worsening = normal(0, 1) + chronicCount * 0.12 + (daysBetween < 14 ? 0.25 : 0);
  const currentSystolic = clamp(
    previousSystolic + worsening * 7 + normal(0, 7),
    78,
    220,
  );
  const currentHeartRate = clamp(
    previousHeartRate + worsening * 6 + normal(0, 6),
    42,
    155,
  );
  const currentTemperature = clamp(
    previousTemperature + Math.max(0, worsening) * 0.35 + normal(0, 0.25),
    35.3,
    41,
  );
  const currentSpo2 = clamp(
    previousSpo2 - Math.max(0, worsening) * 1.1 + normal(0, 0.8),
    80,
    100,
  );
  const currentGlucose = clamp(
    previousGlucose + worsening * (diabetes ? 24 : 10) + normal(0, 14),
    45,
    380,
  );
  const currentSymptoms = clamp(
    previousSymptoms + worsening * 1.45 + normal(0, 1),
    0,
    10,
  );

  const riskLogit =
    -2.65 +
    0.32 * chronicCount +
    0.35 * Math.max(0, (age - 65) / 20) +
    0.7 * Math.max(0, Math.abs(currentSystolic - 120) / 45) +
    0.62 * Math.max(0, (currentHeartRate - 98) / 30) +
    0.9 * Math.max(0, (currentTemperature - 37.6) / 1.5) +
    1.05 * Math.max(0, (96 - currentSpo2) / 7) +
    0.55 * Math.max(0, (currentGlucose - 165) / 130) +
    1.05 * (currentSymptoms / 10) +
    0.7 * Math.max(0, (currentSymptoms - previousSymptoms) / 6) +
    0.28 * (daysBetween < 14 ? 1 : 0) +
    normal(0, 0.28);
  // The target is deliberately deterministic enough for an inspectable demo.
  // It is a synthetic product label, not a clinical decision rule.
  const consultationRequired = riskLogit > -1.78 ? 1 : 0;

  const currentDay = Math.floor(random() * 300);
  const bloodGroups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

  return {
    patient_id: `SYN-${String(index + 1).padStart(5, "0")}`,
    patient_name: `Synthetic Patient ${String(index + 1).padStart(5, "0")}`,
    blood_group: bloodGroups[Math.floor(random() * bloodGroups.length)],
    previous_date: isoDate(currentDay - daysBetween),
    current_date: isoDate(currentDay),
    age,
    diabetes,
    hypertension,
    heart_disease: heartDisease,
    respiratory_disease: respiratoryDisease,
    kidney_disease: kidneyDisease,
    medication_count: medicationCount,
    days_between: daysBetween,
    previous_systolic: Number(previousSystolic.toFixed(1)),
    current_systolic: Number(currentSystolic.toFixed(1)),
    previous_heart_rate: Number(previousHeartRate.toFixed(1)),
    current_heart_rate: Number(currentHeartRate.toFixed(1)),
    previous_temperature: Number(previousTemperature.toFixed(2)),
    current_temperature: Number(currentTemperature.toFixed(2)),
    previous_spo2: Number(previousSpo2.toFixed(1)),
    current_spo2: Number(currentSpo2.toFixed(1)),
    previous_glucose: Number(previousGlucose.toFixed(1)),
    current_glucose: Number(currentGlucose.toFixed(1)),
    previous_symptom_severity: Number(previousSymptoms.toFixed(1)),
    current_symptom_severity: Number(currentSymptoms.toFixed(1)),
    consultation_required: consultationRequired,
    split:
      index < TRAIN_ROWS
        ? "train"
        : index < TRAIN_ROWS + VALIDATION_ROWS
          ? "validation"
          : "test",
  };
}

function rawFeatures(record) {
  return featureKeys.map((key) => record[key]);
}

function createParameters(inputCount) {
  const hiddenWeights = Array.from({ length: HIDDEN_UNITS }, () =>
    Array.from({ length: inputCount }, () => normal(0, 0.08)),
  );
  const hiddenBias = Array.from({ length: HIDDEN_UNITS }, () => normal(0, 0.04));
  const outputWeights = Array.from({ length: HIDDEN_UNITS }, () => normal(0, 0.08));
  return { hiddenWeights, hiddenBias, outputWeights, outputBias: 0 };
}

function forward(features, parameters) {
  const preActivation = parameters.hiddenWeights.map((weights, unit) =>
    weights.reduce(
      (sum, weight, feature) => sum + weight * features[feature],
      parameters.hiddenBias[unit],
    ),
  );
  const hidden = preActivation.map(
    (value) => value + ACTIVATION_QUADRATIC * value * value,
  );
  const logit = parameters.outputWeights.reduce(
    (sum, weight, unit) => sum + weight * hidden[unit],
    parameters.outputBias,
  );
  return { preActivation, hidden, logit, probability: sigmoid(logit) };
}

function flattenParameters(parameters) {
  return [
    ...parameters.hiddenWeights.flat(),
    ...parameters.hiddenBias,
    ...parameters.outputWeights,
    parameters.outputBias,
  ];
}

function restoreParameters(flat, inputCount) {
  let offset = 0;
  const hiddenWeights = Array.from({ length: HIDDEN_UNITS }, () => {
    const row = flat.slice(offset, offset + inputCount);
    offset += inputCount;
    return row;
  });
  const hiddenBias = flat.slice(offset, offset + HIDDEN_UNITS);
  offset += HIDDEN_UNITS;
  const outputWeights = flat.slice(offset, offset + HIDDEN_UNITS);
  offset += HIDDEN_UNITS;
  return { hiddenWeights, hiddenBias, outputWeights, outputBias: flat[offset] };
}

function train(samples, labels, inputCount) {
  let flat = flattenParameters(createParameters(inputCount));
  const firstMoment = Array(flat.length).fill(0);
  const secondMoment = Array(flat.length).fill(0);
  let step = 0;

  for (let epoch = 0; epoch < EPOCHS; epoch += 1) {
    for (let batchStart = 0; batchStart < samples.length; batchStart += BATCH_SIZE) {
      const gradient = Array(flat.length).fill(0);
      const batchEnd = Math.min(samples.length, batchStart + BATCH_SIZE);
      const parameters = restoreParameters(flat, inputCount);

      for (let row = batchStart; row < batchEnd; row += 1) {
        const features = samples[row];
        const { preActivation, hidden, probability } = forward(features, parameters);
        const outputGradient = probability - labels[row];
        let offset = 0;

        for (let unit = 0; unit < HIDDEN_UNITS; unit += 1) {
          const hiddenGradient =
            outputGradient *
            parameters.outputWeights[unit] *
            (1 + 2 * ACTIVATION_QUADRATIC * preActivation[unit]);
          for (let feature = 0; feature < inputCount; feature += 1) {
            gradient[offset] += hiddenGradient * features[feature];
            offset += 1;
          }
        }

        for (let unit = 0; unit < HIDDEN_UNITS; unit += 1) {
          const hiddenGradient =
            outputGradient *
            parameters.outputWeights[unit] *
            (1 + 2 * ACTIVATION_QUADRATIC * preActivation[unit]);
          gradient[offset] += hiddenGradient;
          offset += 1;
        }

        for (let unit = 0; unit < HIDDEN_UNITS; unit += 1) {
          gradient[offset] += outputGradient * hidden[unit];
          offset += 1;
        }
        gradient[offset] += outputGradient;
      }

      step += 1;
      const batchSize = batchEnd - batchStart;
      for (let index = 0; index < flat.length; index += 1) {
        let value = gradient[index] / batchSize;
        if (index < flat.length - 1) value += 0.0002 * flat[index];
        value = clamp(value, -3, 3);
        firstMoment[index] = 0.9 * firstMoment[index] + 0.1 * value;
        secondMoment[index] = 0.999 * secondMoment[index] + 0.001 * value * value;
        const correctedFirst = firstMoment[index] / (1 - 0.9 ** step);
        const correctedSecond = secondMoment[index] / (1 - 0.999 ** step);
        flat[index] -=
          (LEARNING_RATE * correctedFirst) / (Math.sqrt(correctedSecond) + 1e-8);
      }
    }
  }

  return restoreParameters(flat, inputCount);
}

function chooseThreshold(probabilities, labels) {
  let best = { threshold: 0.5, score: -Infinity };
  for (let threshold = 0.15; threshold <= 0.7; threshold += 0.01) {
    const metrics = classificationMetrics(probabilities, labels, threshold);
    const sensitivityPenalty = metrics.sensitivity < 0.86 ? 2 : 0;
    const score =
      0.65 * metrics.sensitivity + 0.35 * metrics.specificity - sensitivityPenalty;
    if (score > best.score) best = { threshold, score };
  }
  return Number(best.threshold.toFixed(2));
}

function classificationMetrics(probabilities, labels, threshold) {
  let truePositive = 0;
  let falsePositive = 0;
  let trueNegative = 0;
  let falseNegative = 0;
  let brier = 0;
  for (let index = 0; index < labels.length; index += 1) {
    const predicted = probabilities[index] >= threshold ? 1 : 0;
    const actual = labels[index];
    brier += (probabilities[index] - actual) ** 2;
    if (predicted && actual) truePositive += 1;
    else if (predicted && !actual) falsePositive += 1;
    else if (!predicted && !actual) trueNegative += 1;
    else falseNegative += 1;
  }
  const sensitivity = truePositive / Math.max(1, truePositive + falseNegative);
  const specificity = trueNegative / Math.max(1, trueNegative + falsePositive);
  const precision = truePositive / Math.max(1, truePositive + falsePositive);
  const accuracy = (truePositive + trueNegative) / labels.length;
  return { accuracy, sensitivity, specificity, precision, brier: brier / labels.length };
}

const records = Array.from({ length: ROWS }, (_, index) => makeSyntheticRecord(index));
const trainingRecords = records.slice(0, TRAIN_ROWS);
const means = featureKeys.map(
  (_, feature) =>
    trainingRecords.reduce((sum, record) => sum + rawFeatures(record)[feature], 0) /
    trainingRecords.length,
);
const standardDeviations = featureKeys.map((_, feature) => {
  const variance =
    trainingRecords.reduce((sum, record) => {
      const difference = rawFeatures(record)[feature] - means[feature];
      return sum + difference * difference;
    }, 0) / trainingRecords.length;
  return Math.max(Math.sqrt(variance), 0.1);
});

function normalized(record) {
  return rawFeatures(record).map(
    (value, feature) => (value - means[feature]) / standardDeviations[feature],
  );
}

const trainSamples = trainingRecords.map(normalized);
const trainLabels = trainingRecords.map((record) => record.consultation_required);
const parameters = train(trainSamples, trainLabels, featureKeys.length);

const validationRecords = records.slice(TRAIN_ROWS, TRAIN_ROWS + VALIDATION_ROWS);
const validationProbabilities = validationRecords.map(
  (record) => forward(normalized(record), parameters).probability,
);
const threshold = chooseThreshold(
  validationProbabilities,
  validationRecords.map((record) => record.consultation_required),
);
const testRecords = records.slice(TRAIN_ROWS + VALIDATION_ROWS);
const testLabels = testRecords.map((record) => record.consultation_required);
const testProbabilities = testRecords.map(
  (record) => forward(normalized(record), parameters).probability,
);
const metrics = classificationMetrics(testProbabilities, testLabels, threshold);

const model = {
  id: "synthetic-follow-up-square-mlp-v1",
  disclaimer: "Demonstration model trained only on synthetic data; not for clinical use.",
  dataset: {
    type: "deterministic synthetic paired consultations",
    seed: SEED,
    rows: ROWS,
    trainRows: TRAIN_ROWS,
    validationRows: VALIDATION_ROWS,
    testRows: ROWS - TRAIN_ROWS - VALIDATION_ROWS,
    positiveRate: records.reduce((sum, record) => sum + record.consultation_required, 0) / ROWS,
  },
  architecture: {
    inputs: featureKeys.length,
    hiddenUnits: HIDDEN_UNITS,
    activation: `q(z) = z + ${ACTIVATION_QUADRATIC}z^2`,
    activationQuadratic: ACTIVATION_QUADRATIC,
    output: "logit; sigmoid and threshold applied after local decryption",
  },
  features: featureKeys.map((key, index) => ({
    key,
    mean: means[index],
    standardDeviation: standardDeviations[index],
  })),
  weights: parameters,
  threshold,
  testMetrics: metrics,
};

const csvColumns = Object.keys(records[0]);
const csv = [
  csvColumns.join(","),
  ...records.map((record) =>
    csvColumns.map((column) => JSON.stringify(record[column])).join(","),
  ),
].join("\n");

await mkdir(path.join(process.cwd(), "data"), { recursive: true });
await writeFile(path.join(process.cwd(), "data", "synthetic-consultations.csv"), csv);
await writeFile(
  path.join(process.cwd(), "lib", "trained-consultation-model.json"),
  `${JSON.stringify(model, null, 2)}\n`,
);

console.log(
  JSON.stringify(
    {
      rows: ROWS,
      threshold,
      positiveRate: model.dataset.positiveRate,
      testMetrics: metrics,
    },
    null,
    2,
  ),
);
