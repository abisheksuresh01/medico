"use client";

import {
  Activity,
  ArrowDown,
  ArrowRight,
  Binary,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleDot,
  Cpu,
  Database,
  Fingerprint,
  Gauge,
  KeyRound,
  LockKeyhole,
  Play,
  RefreshCcw,
  Server,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
  UnlockKeyhole,
  Waves,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  runEncryptedInference,
  type EncryptedInferenceResult,
  type InferenceStage,
} from "../../lib/ckks-client";
import {
  CKKS_PROFILE,
  PRIVATE_MODEL,
  plaintextInference,
  type FeatureVector,
} from "../../lib/ckks-model";

const PRESETS: Array<{ name: string; values: FeatureVector }> = [
  { name: "Balanced", values: [0.8, -0.4, 0.3, 0.5] },
  { name: "High signal", values: [0.95, -0.75, 0.82, 0.68] },
  { name: "Low signal", values: [-0.4, 0.7, -0.55, 0.1] },
];

const STAGES: Array<{
  id: InferenceStage;
  label: string;
  detail: string;
}> = [
  { id: "initializing", label: "Initialize", detail: "Validate CKKS profile" },
  { id: "keygen", label: "Keygen", detail: "Secret stays local" },
  { id: "encoding", label: "Encode", detail: "Pack 4,096 SIMD slots" },
  { id: "encrypting", label: "Encrypt", detail: "RLWE ciphertext" },
  { id: "evaluating", label: "Evaluate", detail: "Server computes blind" },
  { id: "decrypting", label: "Decrypt", detail: "Client unlocks output" },
  { id: "verified", label: "Verify", detail: "Compare with plaintext" },
];

const FEATURE_NOTES = [
  "Positive influence",
  "Negative influence",
  "Strong positive influence",
  "Light positive influence",
] as const;

function formatMs(value?: number) {
  if (value === undefined) return "—";
  return value >= 1000 ? `${(value / 1000).toFixed(2)}s` : `${value.toFixed(0)}ms`;
}

function formatBytes(value?: number) {
  if (value === undefined) return "—";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)} MB`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)} KB`;
  return `${value} B`;
}

function stageIndex(stage: InferenceStage | "idle" | "error") {
  if (stage === "idle") return -1;
  if (stage === "error") return -1;
  return STAGES.findIndex((item) => item.id === stage);
}

export function CipherLab() {
  const [features, setFeatures] = useState<FeatureVector>(PRESETS[0].values);
  const [activePreset, setActivePreset] = useState(PRESETS[0].name);
  const [stage, setStage] = useState<InferenceStage | "idle" | "error">("idle");
  const [result, setResult] = useState<EncryptedInferenceResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isRunning = stage !== "idle" && stage !== "verified" && stage !== "error";
  const currentStage = stageIndex(stage);
  const preview = useMemo(() => plaintextInference(features), [features]);

  function updateFeature(index: number, value: number) {
    setFeatures((current) => {
      const next = [...current] as FeatureVector;
      next[index] = value;
      return next;
    });
    setActivePreset("Custom");
    setResult(null);
    if (stage === "verified" || stage === "error") setStage("idle");
  }

  function selectPreset(name: string, values: FeatureVector) {
    setActivePreset(name);
    setFeatures([...values] as FeatureVector);
    setResult(null);
    setError(null);
    setStage("idle");
  }

  async function runDemo() {
    if (isRunning) return;
    setError(null);
    setResult(null);
    try {
      const next = await runEncryptedInference(features, setStage);
      setResult(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Encrypted inference failed.");
      setStage("error");
    }
  }

  return (
    <main className="site-shell">
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />

      <header className="topbar">
        <a className="brand" href="#top" aria-label="Sushruta home">
          <span className="brand-mark" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <span>SUSHRUTA</span>
          <small>cipher lab</small>
        </a>
        <nav aria-label="Primary navigation">
          <a href="#lab">Live lab</a>
          <a href="#math">The math</a>
          <a href="#proof">Proof</a>
        </nav>
        <div className="security-pill">
          <span className="live-dot" />
          {CKKS_PROFILE.securityBits}-bit security profile
        </div>
      </header>

      <section className="hero" id="top">
        <div className="hero-copy">
          <div className="eyebrow">
            <ShieldCheck size={16} />
            Real CKKS encrypted inference
          </div>
          <h1>
            Compute on data.
            <span>Never expose it.</span>
          </h1>
          <p>
            A working confidential-AI laboratory. Your browser creates the secret key,
            the evaluator receives only ciphertext, and Microsoft SEAL computes a
            polynomial model without decrypting the input.
          </p>
          <div className="hero-actions">
            <button className="primary-button" onClick={runDemo} disabled={isRunning}>
              {isRunning ? <RefreshCcw className="spin" size={18} /> : <Play size={18} fill="currentColor" />}
              {isRunning ? "Computing under encryption" : "Run encrypted inference"}
            </button>
            <a className="text-link" href="#math">
              Inspect the math <ArrowDown size={16} />
            </a>
          </div>
          <div className="hero-trust">
            <span><Check size={14} /> Secret key never transmitted</span>
            <span><Check size={14} /> No plaintext server logging</span>
            <span><Check size={14} /> Result numerically verified</span>
          </div>
        </div>

        <div className="hero-visual" aria-label="Encrypted computation overview">
          <div className="orbit orbit-a" />
          <div className="orbit orbit-b" />
          <div className="crypto-core">
            <div className="core-label">CKKS</div>
            <strong>N = 8,192</strong>
            <span>4,096 slots</span>
          </div>
          <div className="floating-card float-client">
            <KeyRound size={17} />
            <div><small>Client vault</small><strong>sk stays here</strong></div>
          </div>
          <div className="floating-card float-server">
            <Server size={17} />
            <div><small>Evaluator</small><strong>sees ciphertext</strong></div>
          </div>
          <div className="floating-card float-proof">
            <CheckCircle2 size={17} />
            <div><small>Verification</small><strong>{result ? `${result.absoluteError.toExponential(1)} error` : "pending run"}</strong></div>
          </div>
          <div className="bitstream" aria-hidden="true">
            <span>9f</span><span>0a</span><span>c7</span><span>42</span><span>d1</span>
          </div>
        </div>
      </section>

      <section className="lab-section" id="lab">
        <div className="section-heading">
          <div>
            <div className="eyebrow"><Activity size={16} /> Live protocol</div>
            <h2>Watch privacy survive the entire computation.</h2>
          </div>
          <p>One request. Three trust zones. Zero plaintext on the evaluator.</p>
        </div>

        <div className={`lab-grid stage-${stage}`}>
          <article className="protocol-card client-card">
            <div className="card-topline">
              <span className="step-number">01</span>
              <div>
                <small>Trusted zone</small>
                <h3>Client key vault</h3>
              </div>
              <LockKeyhole className="card-icon" size={20} />
            </div>

            <div className="preset-row" aria-label="Input presets">
              {PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  className={activePreset === preset.name ? "active" : ""}
                  onClick={() => selectPreset(preset.name, preset.values)}
                >
                  {preset.name}
                </button>
              ))}
              {activePreset === "Custom" && <span className="custom-chip">Custom</span>}
            </div>

            <div className="feature-list">
              {features.map((value, index) => (
                <label className="feature-control" key={PRIVATE_MODEL.featureLabels[index]}>
                  <span>
                    <span className="feature-name">{PRIVATE_MODEL.featureLabels[index]}</span>
                    <small>{FEATURE_NOTES[index]}</small>
                  </span>
                  <output>{value >= 0 ? "+" : ""}{value.toFixed(2)}</output>
                  <input
                    type="range"
                    min="-1"
                    max="1"
                    step="0.01"
                    value={value}
                    onChange={(event) => updateFeature(index, Number(event.target.value))}
                    aria-label={`${PRIVATE_MODEL.featureLabels[index]} value`}
                  />
                </label>
              ))}
            </div>

            <div className="local-only">
              <Fingerprint size={16} />
              <span><strong>Secret key</strong> generated and retained in this browser</span>
              <span className="never-badge">NEVER SENT</span>
            </div>
          </article>

          <div className="protocol-arrow" aria-hidden="true">
            <div className="arrow-line"><span /></div>
            <small>ciphertext only</small>
            <ArrowRight size={18} />
          </div>

          <article className="protocol-card server-card">
            <div className="card-topline">
              <span className="step-number">02</span>
              <div>
                <small>Untrusted zone</small>
                <h3>Blind evaluator</h3>
              </div>
              <Server className="card-icon" size={20} />
            </div>

            <div className="server-window">
              <div className="window-bar">
                <span /><span /><span />
                <small>evaluator / request</small>
                <div className="no-key"><KeyRound size={12} /> no sk</div>
              </div>
              <div className="ciphertext-view">
                <div className="cipher-label"><Binary size={14} /> RECEIVED CIPHERTEXT</div>
                <code>
                  {result?.ciphertextPreview ??
                    "9f0ac742d1e8 · 71be3a0c92f4 · c0684dbe... encrypted payload waiting"}
                </code>
              </div>
              <div className="operation-stack">
                {[
                  ["01", "Multiply plaintext weights", "ct × pt"],
                  ["02", "Rotate + accumulate", "ρ₁, ρ₂"],
                  ["03", "Polynomial activation", "0.5 + .197z − .004z³"],
                  ["04", "Return encrypted result", "ct′"],
                ].map(([number, label, detail], index) => (
                  <div className={currentStage >= 4 || result ? "operation active" : "operation"} key={number}>
                    <span>{number}</span><strong>{label}</strong><code>{detail}</code>
                    {result && <Check size={13} />}
                    {!result && isRunning && currentStage >= 4 && index === 0 && <CircleDot className="pulse" size={13} />}
                  </div>
                ))}
              </div>
            </div>

            <div className="visibility-meter">
              <div>
                <span>Plaintext visibility</span>
                <strong>0%</strong>
              </div>
              <div className="meter-track"><span /></div>
              <small>The route contains no decryptor and receives no secret key.</small>
            </div>
          </article>

          <div className="protocol-arrow" aria-hidden="true">
            <div className="arrow-line"><span /></div>
            <small>encrypted output</small>
            <ArrowRight size={18} />
          </div>

          <article className="protocol-card result-card">
            <div className="card-topline">
              <span className="step-number">03</span>
              <div>
                <small>Trusted zone</small>
                <h3>Decrypt & verify</h3>
              </div>
              <UnlockKeyhole className="card-icon" size={20} />
            </div>

            <div className={`result-orb ${result ? "verified" : ""}`}>
              <div className="orb-ring" />
              {result ? (
                <>
                  <small>DECRYPTED OUTPUT</small>
                  <strong>{result.decryptedOutput.toFixed(6)}</strong>
                  <span><CheckCircle2 size={15} /> verified</span>
                </>
              ) : (
                <>
                  <small>EXPECTED RANGE</small>
                  <strong>{preview.output.toFixed(4)}</strong>
                  <span>plaintext reference</span>
                </>
              )}
            </div>

            <div className="verification-table">
              <div><span>Plaintext model</span><strong>{(result?.plaintextOutput ?? preview.output).toFixed(8)}</strong></div>
              <div><span>CKKS decrypted</span><strong>{result ? result.decryptedOutput.toFixed(8) : "run to measure"}</strong></div>
              <div className="error-row"><span>Absolute error</span><strong>{result ? result.absoluteError.toExponential(2) : "—"}</strong></div>
            </div>

            <button className="run-button" onClick={runDemo} disabled={isRunning}>
              {isRunning ? <RefreshCcw className="spin" size={17} /> : result ? <RefreshCcw size={17} /> : <Play size={17} fill="currentColor" />}
              {isRunning ? "Running protocol" : result ? "Run again" : "Run encrypted inference"}
            </button>
            {error && <div className="error-message" role="alert">{error}</div>}
          </article>
        </div>

        <div className="stage-rail" aria-label="Inference progress">
          {STAGES.map((item, index) => {
            const complete = result || (stage !== "error" && currentStage > index);
            const active = !result && currentStage === index;
            return (
              <div className={`stage-item ${complete ? "complete" : ""} ${active ? "active" : ""}`} key={item.id}>
                <div className="stage-node">{complete ? <Check size={13} /> : index + 1}</div>
                <div><strong>{item.label}</strong><small>{item.detail}</small></div>
              </div>
            );
          })}
        </div>

        <div className="metric-strip">
          <div><Gauge size={17} /><span>Total round trip</span><strong>{formatMs(result?.totalMs)}</strong></div>
          <div><Cpu size={17} /><span>Blind compute</span><strong>{formatMs(result?.server.computeMs)}</strong></div>
          <div><Database size={17} /><span>Request payload</span><strong>{formatBytes(result?.requestBytes)}</strong></div>
          <div><Waves size={17} /><span>Precision</span><strong>{result ? `${result.precisionDigits}+ digits` : "—"}</strong></div>
          <div><ShieldCheck size={17} /><span>Security check</span><strong>{result ? "Passed" : "Ready"}</strong></div>
        </div>
      </section>

      <section className="math-section" id="math">
        <div className="section-heading math-heading">
          <div>
            <div className="eyebrow"><Sparkles size={16} /> Under the hood</div>
            <h2>The equations are the product.</h2>
          </div>
          <p>Every visual stage maps to a concrete CKKS operation in the running code.</p>
        </div>

        <div className="math-grid">
          <article className="math-card featured-math">
            <div className="math-card-index">01 / RING</div>
            <h3>4,096 values ride inside one ciphertext.</h3>
            <div className="equation">R<sub>q</sub> = ℤ<sub>q</sub>[X] / (X<sup>8192</sup> + 1)</div>
            <p>Degree 8,192 gives 4,096 independent complex SIMD slots through conjugate-paired cyclotomic embeddings.</p>
            <div className="slot-visual" aria-hidden="true">
              {Array.from({ length: 18 }).map((_, index) => <span key={index}>{index < 4 ? features[index].toFixed(1) : "·"}</span>)}
            </div>
          </article>

          <article className="math-card">
            <div className="math-card-index">02 / ENCRYPT</div>
            <h3>Ring-LWE hides the packed message.</h3>
            <div className="equation small-equation">c₀ = bu + e₀ + m<br />c₁ = au + e₁</div>
            <p>Decryption recovers <code>m + small error</code>. The evaluator gets neither <code>m</code> nor the secret polynomial <code>s</code>.</p>
          </article>

          <article className="math-card">
            <div className="math-card-index">03 / LINEAR</div>
            <h3>Rotations turn SIMD into a dot product.</h3>
            <div className="equation small-equation">z = b + Σ wᵢxᵢ</div>
            <p>Slotwise plaintext multiplication is followed by Galois rotations <code>ρ₁</code> and <code>ρ₂</code>, then additions.</p>
          </article>

          <article className="math-card wide-math">
            <div className="math-card-index">04 / NONLINEAR</div>
            <div>
              <h3>A neural activation with no forbidden branch.</h3>
              <p>CKKS supports approximate addition and multiplication, so the model uses a degree-three polynomial activation evaluated entirely over ciphertext.</p>
            </div>
            <div className="equation activation-equation">p(z) = 0.5 + 0.197z − 0.004z³</div>
            <div className="depth-chart" aria-label="Multiplicative depth schedule">
              <span><i>0</i> encrypt</span><b /><span><i>1</i> linear</span><b /><span><i>2</i> square</span><b /><span><i>3</i> cubic</span>
            </div>
          </article>
        </div>
      </section>

      <section className="proof-section" id="proof">
        <div className="proof-copy">
          <div className="eyebrow"><TerminalSquare size={16} /> Verifiable by design</div>
          <h2>Trust the boundary.<br />Then test the numbers.</h2>
          <p>
            The evaluator accepts a serialized ciphertext, two narrowly scoped evaluation-key sets,
            and a model identifier. It has no decrypt operation. After the encrypted result returns,
            the browser independently compares it with the same plaintext polynomial.
          </p>
          <div className="proof-list">
            {[
              ["Parameter safety", `215 modulus bits ≤ ${result?.security.maximumModulusBits ?? 218}-bit SEAL limit`],
              ["Circuit depth", "3 levels consumed by the polynomial model"],
              ["Key minimization", "Only rotations +1 and +2 are generated"],
              ["Numeric fidelity", result ? `${result.absoluteError.toExponential(2)} measured absolute error` : "Measured after every live run"],
            ].map(([title, detail]) => (
              <div key={title}><CheckCircle2 size={17} /><span><strong>{title}</strong><small>{detail}</small></span></div>
            ))}
          </div>
        </div>

        <div className="trace-console">
          <div className="console-header">
            <span><TerminalSquare size={15} /> evaluator trace</span>
            <small>{result ? "completed" : "waiting"}</small>
          </div>
          <div className="console-body">
            {(result?.server.trace ?? [
              "ciphertext accepted",
              "secret key absent",
              "plaintext weights encoded",
              "multiply plaintext weights",
              "rotate +1 · rotate +2",
              "evaluate cubic polynomial",
              "return ciphertext",
            ]).map((line, index) => (
              <div key={`${line}-${index}`}>
                <span>{String(index + 1).padStart(2, "0")}</span>
                <code>{line}</code>
                {result ? <Check size={13} /> : <ChevronRight size={13} />}
              </div>
            ))}
          </div>
          <div className="console-footer">
            <span><LockKeyhole size={14} /> plaintext_access</span>
            <strong>false</strong>
          </div>
        </div>
      </section>

      <section className="disclosure">
        <ShieldCheck size={28} />
        <div>
          <strong>This is a cryptographically real reference implementation.</strong>
          <p>It uses Microsoft SEAL through WebAssembly with a 128-bit CKKS parameter profile. It is a demonstrator, not an audited production cryptosystem or a claim of protection against malicious evaluators, traffic analysis, or endpoint compromise.</p>
        </div>
        <a href="https://github.com/microsoft/SEAL" target="_blank" rel="noreferrer">Microsoft SEAL <ArrowRight size={15} /></a>
      </section>

      <footer>
        <a className="brand footer-brand" href="#top">
          <span className="brand-mark" aria-hidden="true"><span /><span /><span /></span>
          <span>SUSHRUTA</span>
        </a>
        <p>Confidential computation, made visible.</p>
        <span>CKKS LAB · {new Date().getFullYear()}</span>
      </footer>
    </main>
  );
}

