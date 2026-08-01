"use client";

import { useState } from "react";
import {
  Activity,
  Database,
  LockKeyhole,
  ShieldCheck,
  Stethoscope,
} from "lucide-react";
import {
  CONSULTATION_MODEL,
  type ConditionKey,
  type ConsultationInput,
  type ConsultationMeasurements,
} from "../../lib/ckks-model";
import {
  runEncryptedInference,
  type EncryptedInferenceResult,
  type InferenceStage,
} from "../../lib/ckks-client";

const CONDITION_LABELS: Array<[ConditionKey, string]> = [
  ["diabetes", "Diabetes"],
  ["hypertension", "Hypertension"],
  ["heart_disease", "Heart disease"],
  ["respiratory_disease", "Respiratory disease"],
  ["kidney_disease", "Kidney disease"],
];

const defaultInput: ConsultationInput = {
  name: "Demo Patient",
  age: 52,
  bloodGroup: "O+",
  medicationCount: 2,
  conditions: {
    diabetes: false,
    hypertension: true,
    heart_disease: false,
    respiratory_disease: false,
    kidney_disease: false,
  },
  previous: {
    date: "2026-07-01",
    systolic: 132,
    heartRate: 78,
    temperature: 36.8,
    spo2: 98,
    glucose: 112,
    symptomSeverity: 2,
  },
  current: {
    date: "2026-08-01",
    systolic: 146,
    heartRate: 94,
    temperature: 37.4,
    spo2: 95,
    glucose: 138,
    symptomSeverity: 5,
  },
};

const stageText: Record<InferenceStage, string> = {
  initializing: "Loading CKKS",
  keygen: "Creating private keys in this browser",
  encoding: "Normalizing 20 model features",
  encrypting: "Encrypting patient features",
  evaluating: "Running the neural network on ciphertext",
  decrypting: "Decrypting the returned score locally",
  verified: "Encrypted prediction verified",
};

const fieldDefinitions: Array<{
  key: keyof Omit<ConsultationMeasurements, "date">;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
}> = [
  { key: "systolic", label: "Systolic BP", unit: "mmHg", min: 70, max: 230, step: 1 },
  { key: "heartRate", label: "Heart rate", unit: "bpm", min: 35, max: 180, step: 1 },
  { key: "temperature", label: "Temperature", unit: "°C", min: 34, max: 42, step: 0.1 },
  { key: "spo2", label: "SpO₂", unit: "%", min: 70, max: 100, step: 1 },
  { key: "glucose", label: "Glucose", unit: "mg/dL", min: 35, max: 450, step: 1 },
  { key: "symptomSeverity", label: "Symptoms", unit: "0–10", min: 0, max: 10, step: 1 },
];

function formatBytes(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)} MB`;
  return `${Math.round(value / 1000)} KB`;
}

export default function CipherLab() {
  const [input, setInput] = useState<ConsultationInput>(defaultInput);
  const [stage, setStage] = useState<InferenceStage | null>(null);
  const [result, setResult] = useState<EncryptedInferenceResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const running = stage !== null && stage !== "verified";

  function updateMeasurement(
    visit: "previous" | "current",
    key: keyof ConsultationMeasurements,
    value: string,
  ) {
    setInput((current) => ({
      ...current,
      [visit]: {
        ...current[visit],
        [key]: key === "date" ? value : Number(value),
      },
    }));
    setResult(null);
  }

  function loadPreset(kind: "stable" | "worsening") {
    setInput((current) => ({
      ...current,
      previous: { ...defaultInput.previous },
      current:
        kind === "stable"
          ? {
              ...defaultInput.current,
              systolic: 128,
              heartRate: 76,
              temperature: 36.8,
              spo2: 98,
              glucose: 110,
              symptomSeverity: 1,
            }
          : {
              ...defaultInput.current,
              systolic: 168,
              heartRate: 112,
              temperature: 38.5,
              spo2: 91,
              glucose: 215,
              symptomSeverity: 8,
            },
    }));
    setResult(null);
    setError(null);
    setStage(null);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setResult(null);
    if (Date.parse(input.current.date) <= Date.parse(input.previous.date)) {
      setError("The current consultation date must be after the previous date.");
      return;
    }
    try {
      const prediction = await runEncryptedInference(input, setStage);
      setResult(prediction);
    } catch (caught) {
      setStage(null);
      setError(caught instanceof Error ? caught.message : "Prediction failed.");
    }
  }

  return (
    <main>
      <header className="site-header">
        <div className="brand"><ShieldCheck size={24} /> Sushruta Private Follow-up</div>
        <div className="header-note"><LockKeyhole size={16} /> CKKS encrypted inference</div>
      </header>

      <section className="intro">
        <p className="eyebrow">PRIVATE MEDICAL-AI PROTOTYPE</p>
        <h1>Should this patient consult a doctor again?</h1>
        <p>
          Compare two consultations, encrypt the numeric features in this browser,
          and run a small neural network without showing the values to the server.
        </p>
      </section>

      <div className="safety-banner">
        <strong>Demonstration only.</strong> The model was trained on synthetic data and
        must not be used for diagnosis, triage, or patient care.
      </div>

      <form onSubmit={submit} className="workspace">
        <section className="panel">
          <div className="section-heading">
            <div><Database size={20} /><div><h2>Patient context</h2><p>Name and blood group are excluded from the model.</p></div></div>
            <div className="preset-actions">
              <button type="button" onClick={() => loadPreset("stable")}>Stable example</button>
              <button type="button" onClick={() => loadPreset("worsening")}>Worsening example</button>
            </div>
          </div>

          <div className="patient-grid">
            <label>Name<input value={input.name} onChange={(event) => setInput({ ...input, name: event.target.value })} /></label>
            <label>Age<input type="number" min="18" max="100" value={input.age} onChange={(event) => setInput({ ...input, age: Number(event.target.value) })} /></label>
            <label>Blood group<select value={input.bloodGroup} onChange={(event) => setInput({ ...input, bloodGroup: event.target.value })}>{["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((group) => <option key={group}>{group}</option>)}</select></label>
            <label>Current medications<input type="number" min="0" max="20" value={input.medicationCount} onChange={(event) => setInput({ ...input, medicationCount: Number(event.target.value) })} /></label>
          </div>

          <fieldset className="conditions">
            <legend>Previous medical conditions</legend>
            {CONDITION_LABELS.map(([key, label]) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={input.conditions[key]}
                  onChange={(event) => setInput({
                    ...input,
                    conditions: { ...input.conditions, [key]: event.target.checked },
                  })}
                />
                {label}
              </label>
            ))}
          </fieldset>
        </section>

        <section className="panel">
          <div className="section-heading compact">
            <div><Activity size={20} /><div><h2>Consultation measurements</h2><p>Previous and current values are normalized before encryption.</p></div></div>
          </div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Consultation</th><th>Date</th>{fieldDefinitions.map((field) => <th key={field.key}>{field.label}<small>{field.unit}</small></th>)}</tr></thead>
              <tbody>
                {(["previous", "current"] as const).map((visit) => (
                  <tr key={visit}>
                    <th>{visit === "previous" ? "Previous" : "Current"}</th>
                    <td><input aria-label={`${visit} date`} type="date" value={input[visit].date} onChange={(event) => updateMeasurement(visit, "date", event.target.value)} /></td>
                    {fieldDefinitions.map((field) => (
                      <td key={field.key}><input aria-label={`${visit} ${field.label}`} type="number" min={field.min} max={field.max} step={field.step} value={input[visit][field.key]} onChange={(event) => updateMeasurement(visit, field.key, event.target.value)} /></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="action-panel">
          <div>
            <LockKeyhole size={22} />
            <div><strong>The private key stays in this browser</strong><span>Only ciphertext and public evaluation keys are sent.</span></div>
          </div>
          <button className="primary-button" disabled={running} type="submit">
            {running ? stageText[stage!] : "Encrypt & predict"}
          </button>
        </section>
      </form>

      {error && <div className="error-message" role="alert">{error}</div>}

      {result && (
        <section className={`result-card ${result.consultationRequired ? "yes" : "no"}`} aria-live="polite">
          <div className="result-main">
            <Stethoscope size={30} />
            <div>
              <span>Synthetic-model result</span>
              <h2>Consultation recommended: {result.consultationRequired ? "YES" : "NO"}</h2>
              <p>Decrypted locally · demo score {(result.probability * 100).toFixed(1)}% · threshold {(result.threshold * 100).toFixed(0)}%</p>
            </div>
          </div>
          <div className="proof-grid">
            <div><span>Encrypted model</span><strong>20 → 6 → 1</strong></div>
            <div><span>Server compute</span><strong>{result.server.computeMs.toFixed(0)} ms</strong></div>
            <div><span>CKKS error</span><strong>{result.absoluteError.toExponential(2)}</strong></div>
            <div><span>Encrypted request</span><strong>{formatBytes(result.requestBytes)}</strong></div>
          </div>
          <details>
            <summary>Encryption proof</summary>
            <p>The evaluator performed {result.server.operations.multiplications} encrypted multiplications and {result.server.operations.rotations} rotations. The decrypted logit differed from the ordinary model by {result.absoluteError.toExponential(4)}.</p>
            <code>{result.ciphertextPreview}…</code>
          </details>
        </section>
      )}

      <section className="model-note">
        <h2>What was trained?</h2>
        <p>
          A six-hidden-neuron network using the CKKS-friendly activation <code>q(z) = z + z²</code>.
          It was trained on {CONSULTATION_MODEL.dataset.rows.toLocaleString()} deterministic synthetic paired consultations.
          On the held-out synthetic test split it achieved {(CONSULTATION_MODEL.testMetrics.sensitivity * 100).toFixed(1)}% sensitivity and {(CONSULTATION_MODEL.testMetrics.specificity * 100).toFixed(1)}% specificity. These numbers do not represent clinical performance.
        </p>
      </section>
    </main>
  );
}
