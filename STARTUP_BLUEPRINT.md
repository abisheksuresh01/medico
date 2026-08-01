# Sushruta: Confidential AI Inference

## Canonical startup thesis and technical blueprint

Status: working foundation extracted from the shared ChatGPT discussion on 2026-08-01.

Source conversation: [ChatGPT — AI Startup Ideas](https://chatgpt.com/share/6a6c6293-c840-83e8-a416-b779747fe140)

## 1. What the source conversation actually establishes

The shared link is a five-message excerpt, not the complete history of the startup discussion. It establishes a technical direction but does not explicitly define the company, target customer, first use case, business model, latency target, or whether the model itself must remain private.

What it does establish is a strong interest in:

- confidential LLM inference;
- homomorphic encryption, especially CKKS;
- Ring Learning With Errors (Ring-LWE);
- SIMD packing, roots of unity, automorphisms, rotations, and encrypted matrix multiplication;
- polynomial replacements for GELU, Softmax, LayerNorm, and RMSNorm;
- transformer architectures designed for homomorphic execution rather than mechanically converted after training;
- Power-Softmax, Encryption-Friendly LLM Architecture, CipherPrune, HE-MAN, OpenFHE, and related research;
- the gap between present systems and fully confidential, GPT-scale inference.

Everything below turns that technical direction into a coherent venture thesis. Where the source is silent, the assumption is marked explicitly.

## 2. The idea, properly phrased

### One sentence

**Sushruta is a confidential AI inference platform that co-designs transformer models and a CKKS homomorphic-encryption runtime so organizations can run sensitive AI workloads on infrastructure that never receives their data in plaintext.**

### Thirty-second pitch

Encryption usually protects data while it is stored or transmitted, but conventional AI inference must decrypt the data before computing on it. That creates a trust bottleneck for healthcare, finance, legal, government, and enterprise workloads. Sushruta gives the customer a client-side key and SDK, transforms a compatible model into an encryption-friendly polynomial circuit, and executes that circuit over encrypted inputs. The server sees ciphertexts and public evaluation material, never the secret key. It returns an encrypted result that only the customer can decrypt.

The central innovation is not simply “put FHE around an existing LLM.” It is the co-design of:

1. an HE-native model whose nonlinearities, normalization, attention, and activation ranges are chosen for low multiplicative depth;
2. a compiler that plans packing, rotations, rescaling, relinearization, and bootstrapping;
3. a runtime that evaluates the planned circuit efficiently using CKKS;
4. a client protocol that keeps tokenization, key custody, decryption, and—when necessary—autoregressive token selection on the customer's device or trusted boundary.

### The practical initial wedge

The defensible near-term product is **not** unrestricted, GPT-scale, end-to-end encrypted chat. The credible wedge is confidential inference for smaller, bounded models and high-value tasks:

- classification and risk scoring over sensitive text;
- private embedding, reranking, and retrieval scoring;
- compact transformer encoders for clinical, financial, or legal workflows;
- private personalization adapters or narrow domain models;
- confidential feature extraction followed by a client-side decision;
- eventually, small autoregressive models with an interactive client-in-the-loop decoding protocol.

This wedge produces the compiler, packing library, parameter planner, HE-native training recipes, and operational knowledge required for more capable models later.

## 3. What the product promises—and what it does not

### Intended guarantee

For a correctly implemented protocol and an honest-but-curious evaluator:

- the customer's raw input is never sent to the inference server in plaintext;
- intermediate activations remain encrypted;
- the server returns an encrypted result;
- only the holder of the secret key can decrypt that result;
- model weights may remain plaintext on the model owner's server and are used as plaintext constants in the encrypted circuit.

### Not automatically guaranteed by FHE

- **Server integrity:** FHE hides data but does not prove that the server ran the promised model. Add signed model manifests, reproducible circuit hashes, trusted execution/attestation, or verifiable-computation techniques if integrity is required.
- **Complete model secrecy:** Keeping weights server-side prevents directly shipping them, but outputs can still support model extraction. Circuit privacy is also a separate property and must be designed deliberately.
- **Traffic-pattern privacy:** Request sizes, timing, tensor shapes, sequence length, and key sizes may leak unless requests are padded and scheduled carefully.
- **Protection against malicious clients:** Basic CKKS deployments are normally designed around a semi-honest/IND-CPA threat model. Ciphertext validation, API isolation, rate limits, output controls, and stronger protocols are needed for active adversaries.
- **Exact arithmetic:** CKKS computes approximate real/complex arithmetic. Every result has encoding, encryption, rescaling, approximation, and bootstrapping error.
- **Low latency by default:** Homomorphic inference can be orders of magnitude more expensive than plaintext inference. Latency is a product constraint, not an implementation detail.

OpenFHE explicitly documents its schemes as IND-CPA and intended for an honest-but-curious model, and describes extra precautions for CKKS decryption and related-ciphertext settings. Production security must follow those constraints rather than advertising “mathematical privacy” without a precise threat model.

## 4. End-to-end protocol

### 4.1 Roles

**Client / data owner**

- owns the plaintext data;
- generates and retains the CKKS secret key;
- tokenizes and preprocesses locally;
- encrypts packed model inputs;
- decrypts the final result;
- optionally performs token sampling during autoregressive decoding.

**Model owner / evaluator**

- owns the model and compiled HE circuit;
- receives the public key and only the evaluation keys required by that circuit;
- evaluates the circuit over ciphertext inputs and plaintext model weights;
- never receives the secret key.

**Compiler/control plane**

- converts a supported model into an HE-compatible intermediate representation;
- replaces or rejects unsupported nonlinear operations;
- selects tensor layouts and rotations;
- plans scale and multiplicative depth;
- emits the exact evaluation-key manifest;
- chooses secure cryptographic parameters through the library/security-standard tooling;
- produces a signed circuit manifest and an accuracy/latency report.

### 4.2 Setup flow

1. The compiler freezes a model version and emits a circuit manifest.
2. The manifest declares ring/security parameters, scale policy, slot count, rotations, relinearization keys, bootstrapping keys, tensor shapes, padding policy, and expected output precision.
3. The client generates `(secret key, public key)` and the required evaluation keys locally.
4. The client uploads the public context and evaluation keys. The secret key never leaves the client trust boundary.
5. The evaluator caches those keys for the authorized session or tenant.

Evaluation keys do not decrypt user data, but they are large, security-sensitive protocol material and must be authenticated, scoped, versioned, and deleted according to policy.

### 4.3 Request flow

1. Tokenize and normalize locally.
2. Resolve the embedding boundary:
   - if the embedding table is public or licensed to the client, compute embeddings locally and encrypt them;
   - if the model owner must hide the embedding table, use a separate private-lookup/PIR/oblivious-transfer design;
   - do not pretend a secret, data-dependent embedding lookup is a cheap CKKS operation.
3. Pack real-valued tensors into CKKS slots.
4. Encrypt and send ciphertexts plus a circuit/version identifier.
5. Evaluate the model with plaintext weights and encrypted activations.
6. Return encrypted logits, scores, embeddings, or output activations.
7. Decrypt locally and apply the final discrete decision—argmax, threshold, or token sampling—when interaction is acceptable.

### 4.4 Autoregressive generation

Autoregressive generation exposes an especially important product choice.

**Interactive design, recommended first:** the server returns encrypted next-token logits; the client decrypts and samples locally, then encrypts the next input/embedding. This avoids evaluating comparison, top-k, and random sampling inside FHE, but incurs at least one client/server round trip per generated token.

**Non-interactive design:** the server homomorphically evaluates token selection. This requires expensive comparison/argmax or CKKS-to-FHEW/TFHE scheme switching and a way to update the encrypted state. It is substantially harder and should not be an MVP assumption.

## 5. The mathematical core

## 5.1 Why CKKS

Neural networks are dominated by approximate real-valued addition and multiplication. CKKS is designed for approximate arithmetic over packed real or complex values. Its defining product property is:

\[
\operatorname{Dec}(\operatorname{Eval}(f,\operatorname{Enc}(z))) \approx f(z)
\]

for an arithmetic circuit `f` made primarily of additions and multiplications, subject to an explicit precision and depth budget.

CKKS is a natural fit for linear algebra and polynomial neural networks, but not for exact comparisons, branches, table lookup, argmax, or arbitrary nonlinear functions.

## 5.2 The cyclotomic ring

Choose `N` as a power of two and define:

\[
R = \mathbb{Z}[X]/(X^N+1), \qquad
R_q = \mathbb{Z}_q[X]/(X^N+1).
\]

For power-of-two `N`, `X^N+1` is the `2N`-th cyclotomic polynomial. Its roots are

\[
\xi_j = \exp\left(\frac{(2j+1)\pi i}{N}\right),
\qquad j=0,\ldots,N-1.
\]

These are the odd `2N`-th roots of unity. A polynomial residue in `R` is represented by a polynomial of degree less than `N`, but it can also be viewed through its evaluations at these roots:

\[
\sigma(a)=\big(a(\xi_0),a(\xi_1),\ldots,a(\xi_{N-1})\big).
\]

This is the canonical embedding. Addition and multiplication in the quotient ring become coordinate-wise addition and multiplication in the evaluation representation:

\[
\sigma(a+b)=\sigma(a)+\sigma(b),
\qquad
\sigma(ab)=\sigma(a)\odot\sigma(b).
\]

That equivalence is the source of CKKS SIMD behavior.

### Correction to the source chat

The source chat says that, for `N=4`, four values such as `[2,3,5,7]` are assigned independently to all four roots of `X^4+1`. That is useful intuition but technically incomplete for CKKS.

Because the encoded polynomial has real/integer coefficients, evaluations at conjugate roots must be conjugates:

\[
a(\overline{\xi})=\overline{a(\xi)}.
\]

The `N` roots therefore form `N/2` conjugate pairs, leaving **`N/2` independent complex slots**. With `N=4`, CKKS has two independent complex slots. To encode four independent real or complex values in the clean toy example, use `N=8`.

This is not cosmetic. It determines capacity, tensor packing, key sizes, and the number of ciphertexts required by every model layer.

## 5.3 Encoding a vector into a polynomial

Let

\[
z=(z_0,\ldots,z_{N/2-1})\in\mathbb{C}^{N/2}
\]

be a slot vector.

1. Extend `z` to an `N`-coordinate conjugate-symmetric vector by placing each `z_j` together with its complex conjugate at the paired embedding.
2. Apply the inverse canonical embedding—an inverse FFT-like linear transform—to obtain a polynomial with real coefficients modulo `X^N+1`.
3. Multiply by a scale `Δ`, usually a large power of two.
4. Randomly or deterministically round the scaled coefficients to integers.

The encoded plaintext is approximately

\[
m(X)=\left\lfloor \Delta\,\sigma^{-1}(z)\right\rceil \in R.
\]

Decoding reverses the process:

\[
\operatorname{Decode}(m)=\frac{1}{\Delta}\,\pi\big(\sigma(m)\big)\approx z,
\]

where `π` keeps one coordinate from each conjugate pair.

The polynomial is therefore constructed from values at the actual roots of `X^N+1`, not from constraints such as `p(1)=z_1`, `p(2)=z_2`, and so on. Interpolation at arbitrary points could produce a polynomial, but it would lose the cyclotomic symmetry that makes cheap slotwise multiplication, automorphisms, rotations, and FFT/NTT implementations possible.

## 5.4 Ring-LWE encryption

The security foundation is the hardness of distinguishing noisy ring equations from uniformly random ones.

Use a small secret polynomial `s`—often sampled from a ternary distribution—and a small error polynomial `e`. Choose `a` uniformly from `R_q` and define a public key, under one common sign convention, as

\[
\operatorname{pk}=(b,a),
\qquad b=-a s + e \pmod q.
\]

To encrypt encoded plaintext `m`, sample small ephemeral `u,e_0,e_1` and compute

\[
c_0=b u+e_0+m, \qquad
c_1=a u+e_1 \pmod q.
\]

Decrypt by evaluating the ciphertext polynomial at the secret key:

\[
c_0+c_1s
=m+eu+e_0+e_1s \pmod q.
\]

The right-hand side is the message plus a small error. Correct approximate decoding succeeds while that error remains sufficiently small relative to the active modulus and desired precision.

This equation is the operational heart of the scheme: the server manipulates ciphertext components so that decryption continues to equal the intended arithmetic result plus controlled error, without learning `s` or `m`.

## 5.5 Homomorphic addition

For ciphertexts `c=(c_0,c_1)` and `d=(d_0,d_1)` at compatible levels and scales:

\[
c+d=(c_0+d_0,c_1+d_1).
\]

Then

\[
\operatorname{Dec}(c+d)\approx m_c+m_d.
\]

Addition is comparatively cheap and usually does not consume a multiplicative level, although scale and level alignment may still be required.

## 5.6 Homomorphic multiplication and relinearization

Multiplying two two-component ciphertexts produces three components:

\[
d_0=c_0c'_0,
\quad d_1=c_0c'_1+c_1c'_0,
\quad d_2=c_1c'_1.
\]

Decryption now uses

\[
d_0+d_1s+d_2s^2,
\]

which approximates the product of the two plaintexts. Repeated multiplication would keep increasing ciphertext degree. Relinearization uses an evaluation key that encrypts a gadget decomposition of `s^2` under `s`, allowing the evaluator to key-switch the `d_2s^2` contribution back into a two-component ciphertext.

Conceptually:

\[
(d_0,d_1,d_2)
\xrightarrow{\text{relinearize}}
(\tilde d_0,\tilde d_1)
\]

with the same approximate decrypted value and some additional noise.

## 5.7 Scale, rescaling, and the modulus chain

Suppose two plaintexts encode `z_1` and `z_2` at scale `Δ`:

\[
m_1\approx\Delta z_1,
\qquad m_2\approx\Delta z_2.
\]

After multiplication:

\[
m_1m_2\approx\Delta^2 z_1z_2.
\]

Leaving the scale at `Δ²` would make subsequent operations incompatible and quickly exhaust the modulus. CKKS therefore uses a modulus chain

\[
Q=q_Lq_{L-1}\cdots q_0
\]

and rescales after multiplication by dropping a prime close to the current scale:

\[
\operatorname{Rescale}(c)
\approx \left\lfloor\frac{c}{q_L}\right\rceil,
\qquad
\Delta'\approx\frac{\Delta^2}{q_L}.
\]

When `q_L≈Δ`, the new scale is again approximately `Δ`. The price is one consumed level and additional rounding error.

This leads directly to the main compiler invariant. Every live tensor must carry metadata such as:

```text
(level, log2(scale), estimated precision, slot layout, ciphertext count)
```

Addition requires compatible level and scale. Ciphertext-ciphertext multiplication increases scale and error, normally requires relinearization, and is followed by rescaling. The complete model must fit within the available chain or schedule a bootstrap.

## 5.8 Bootstrapping

Bootstrapping homomorphically evaluates a form of the decryption/refresh procedure to turn a depleted ciphertext into a ciphertext with a renewed modulus budget. In CKKS this is itself approximate and expensive. A simplified view is:

1. raise the ciphertext into a larger modulus;
2. transform coefficients to slots;
3. approximately reduce the values modulo the plaintext lattice;
4. transform slots back to coefficients;
5. continue computation with refreshed levels.

OpenFHE's CKKS implementation exposes approximate bootstrapping, including setup, rotation/conjugation key generation, precomputation, and evaluation. A production compiler should minimize bootstraps and place them at stable numerical boundaries, not call them automatically after every few graph nodes.

## 5.9 Automorphisms and rotations

For odd `k` modulo `2N`, define the ring automorphism

\[
\kappa_k:a(X)\mapsto a(X^k) \pmod{X^N+1}.
\]

At an embedding root:

\[
(\kappa_k a)(\xi)=a(\xi^k).
\]

Because raising an odd `2N`-th root to an odd power permutes the same root set, `κ_k` permutes the packed slots. With an appropriate canonical ordering, selected powers correspond to cyclic rotations; `k=-1` corresponds to complex conjugation.

Applying `κ_k` to a ciphertext also transforms the secret from `s(X)` to `s(X^k)`. A Galois/rotation key switches the transformed ciphertext back to the original secret key. This is why rotations are available to the server without the secret key but are not free: each needed rotation requires evaluation-key material and a key-switch operation.

The source chat's essential intuition is correct: the special roots are not an implementation detail. They create the algebraic symmetry behind slot permutation. Arbitrary interpolation points such as `1,2,3,4` would not provide this automorphism group.

## 6. Encrypted linear algebra

## 6.1 Element-wise operations

If vectors `x` and `y` share a slot layout, ring multiplication implements

\[
\operatorname{slots}(x\cdot y)=
(x_0y_0,x_1y_1,\ldots).
\]

Model weights should remain plaintext whenever possible. Ciphertext-plaintext multiplication is much cheaper than ciphertext-ciphertext multiplication and does not require relinearization, although scale/level management still matters.

## 6.2 Rotations plus masks

A plaintext mask `m` multiplied slotwise with encrypted `x` selects or scales slots:

\[
m\odot x=(m_0x_0,m_1x_1,\ldots).
\]

Masks do not inspect ciphertext values; they apply fixed linear maps. They are used to:

- isolate a row, column, head, or token region;
- prevent cyclic wraparound after a rotation;
- combine several virtual tensors packed into one ciphertext;
- implement padding and causal structure;
- replicate or aggregate selected slots.

## 6.3 Diagonal matrix method

For `A∈R^{n×n}` and packed encrypted vector `x`, define the cyclic diagonal

\[
d_k[i]=A_{i,(i+k)\bmod n}.
\]

Using a rotation convention where `Rot(x,k)[i]=x[(i+k) mod n]`, matrix-vector multiplication becomes

\[
Ax=\sum_{k=0}^{n-1} d_k\odot\operatorname{Rot}(x,k).
\]

This identity is the bridge between ordinary linear algebra and the operations CKKS actually provides:

- `n` rotations;
- `n` ciphertext-plaintext multiplications;
- `n-1` ciphertext additions.

Baby-step/giant-step decomposition can reduce the number of distinct rotations toward `O(√n)` at the cost of extra plaintext diagonals, memory, and a more involved schedule. Hoisting can amortize the expensive decomposition work across several rotations of the same ciphertext.

For rectangular matrices, batched samples, multi-head layouts, and matrices larger than the slot count, the compiler tiles the operation across ciphertexts and uses masks to stop cyclic wraparound. Packing is therefore a global optimization problem, not a local tensor serialization choice.

## 7. Turning a transformer into an HE circuit

### 7.1 Operation mapping

| Transformer component | HE difficulty | Initial implementation strategy |
|---|---|---|
| Tokenization | String/discrete logic | Run locally on the client |
| Embedding lookup | Secret data-dependent table access | Client-side embedding if permissible; otherwise add PIR/OT or a dedicated protocol |
| Positional encoding | Fixed addition/multiplication | Encode as plaintext constants |
| Q, K, V projections | Linear layers | Packed ciphertext-plaintext matrix multiplication |
| `QKᵀ` and attention-value product | Encrypted-encrypted products plus large tensor movement | Carefully tiled CKKS multiplication, relinearization, rescaling, rotations |
| Softmax | `exp`, sum, reciprocal | HE-native attention plus bounded polynomial reciprocal; avoid direct high-degree approximation when possible |
| GELU | Non-polynomial activation | Low-degree Chebyshev/minimax polynomial over a calibrated interval |
| LayerNorm/RMSNorm | Mean, square, reciprocal square root | Polynomial approximation of `1/√x` on a bounded positive interval |
| Residual connection | Addition | Cheap after level/scale alignment |
| Causal mask | `-∞` convention depends on Softmax | Replace with multiplicative `0/1` masks appropriate to the HE-native attention |
| Argmax/top-k/sampling | Comparison and branching | Decrypt and decide on the client first; consider scheme switching later |

### 7.2 Polynomial nonlinearities

CKKS evaluates polynomials efficiently relative to general functions. For a target nonlinearity `f` over a calibrated interval `[a,b]`, choose

\[
p_d(x)=\sum_{j=0}^{d} c_jT_j(\tilde x),
\]

where `T_j` are Chebyshev polynomials and `x̃` maps `[a,b]` to `[-1,1]`. A minimax/Remez fit may reduce worst-case error further.

The correct objective is not merely the smallest approximation error. The compiler/training system must optimize jointly for:

- polynomial degree;
- multiplicative depth of the evaluation schedule;
- coefficient magnitude and numerical stability;
- encrypted input range;
- downstream model accuracy;
- number and placement of bootstraps.

Paterson-Stockmeyer, balanced evaluation trees, and reuse of powers can lower multiplication count or depth. Horner's rule minimizes temporary powers but has depth roughly linear in degree and is often a poor HE schedule for a high-degree polynomial.

### 7.3 Range calibration is part of the model

A polynomial that is excellent on `[-4,4]` can diverge catastrophically at `x=8`. For each replaced operation:

1. collect activation distributions over representative calibration and stress-test data;
2. choose a conservative interval and an out-of-range policy;
3. add training regularizers that keep inputs inside that interval;
4. fine-tune or distill after replacing the operation;
5. validate the encrypted model, not only the floating-point polynomial surrogate.

The Power-Softmax work follows this broad recipe: change the architecture, minimize the operating ranges of difficult layers, then replace the remaining non-polynomial functions with polynomial approximations. That is much more promising than taking a finished large transformer and blindly approximating every nonlinear operation.

### 7.4 HE-friendly attention

Ordinary attention is

\[
\operatorname{Attn}(Q,K,V)
=\operatorname{Softmax}\left(\frac{QK^T}{\sqrt{d_k}}+M\right)V.
\]

The exponential and reciprocal in Softmax are expensive; the traditional `-∞` causal mask is also incompatible with direct polynomial arithmetic.

A generic HE-friendly alternative uses a polynomial score map `φ` and normalized polynomial weights:

\[
s_{ij}=\frac{q_i^Tk_j}{\sqrt{d_k}},
\qquad
w_{ij}=\frac{\phi(s_{ij})M_{ij}}
{\varepsilon+\sum_t \phi(s_{it})M_{it}},
\qquad
o_i=\sum_j w_{ij}v_j.
\]

`φ` may be an even power or another learned polynomial-friendly map. The reciprocal is evaluated on a bounded interval using a polynomial or iterative method such as Goldschmidt/Newton refinement. `ε>0`, range regularization, and sequence-length-aware scaling keep the denominator away from zero and within the approximation interval.

The exact attention formulation should be selected from a reproducible research baseline and trained accordingly; the equation above is a design family, not a claim that an arbitrary power replacement preserves a pre-trained Softmax model.

### 7.5 RMSNorm/LayerNorm

For RMSNorm,

\[
\operatorname{RMSNorm}(x)
=\gamma\odot x\cdot
\frac{1}{\sqrt{\varepsilon+\frac1d\sum_{j=1}^d x_j^2}}.
\]

Slot rotations and additions compute the sum of squares. The hard part is

\[
g(t)=t^{-1/2}.
\]

Approximate `g` over a calibrated positive interval `[a,b]` with `a>0`. A trainable architecture should keep the norm statistic within this interval. LayerNorm additionally subtracts the encrypted mean, requiring another rotation-and-sum reduction.

### 7.6 GELU

GELU can be replaced by a low-degree polynomial `p_GELU(x)` over a measured interval. The degree should be chosen by end-to-end accuracy/depth tests rather than by approximating the analytic GELU formula as closely as possible in isolation.

## 8. Compiler and runtime architecture

### 8.1 Intermediate representation

The HE compiler should lower supported graphs into a small explicit instruction set:

```text
InputCiphertext
PlaintextConstant
Add / AddPlain
Mul / MulPlain
Rotate(k)
Conjugate
Relinearize
Rescale
ModSwitch
Polynomial(coefficients, schedule)
Bootstrap
Pack / Unpack / Mask / Replicate / ReduceSum
```

Each value in the IR carries:

```text
shape
logical tensor axes
slot map
ciphertext count
level
log_scale
estimated error / precision
key requirements
```

### 8.2 Compiler passes

1. **Graph normalization:** constant-fold model weights, fuse linear/bias operations, and reject data-dependent branches.
2. **Nonlinear lowering:** replace supported activations, normalization, and attention with approved polynomial subgraphs.
3. **Range annotation:** attach calibrated input intervals and precision requirements to every polynomial.
4. **Packing search:** choose ciphertext tiling and slot layouts across whole blocks, not one operator at a time.
5. **Rotation planning:** select diagonal/BSGS schedules, exploit hoisting, and emit the minimum rotation-key set.
6. **Depth and scale planning:** align additions, insert relinearization/rescaling, and schedule bootstraps.
7. **Parameter selection:** derive ring dimension and modulus chain from circuit needs, then validate against current HomomorphicEncryption.org guidance/library security estimators.
8. **Code generation:** emit OpenFHE kernels and serialized plaintext constants.
9. **Verification:** compare plaintext reference, polynomial surrogate, CKKS simulation, and encrypted execution.
10. **Manifest generation:** sign the model hash, circuit hash, parameters, rotations, output semantics, accuracy, and benchmark results.

### 8.3 Core planner invariants

For every graph edge, track:

\[
S=\log_2(\Delta),
\qquad L=\text{active level},
\qquad P=\text{estimated precision bits}.
\]

Approximate planning rules:

- addition: scales and levels must be aligned;
- multiplication: output log-scale is roughly `S_1+S_2` before rescaling;
- rescale by a `b`-bit prime: output log-scale decreases by roughly `b` and one level is consumed;
- ciphertext multiplication adds more error than plaintext multiplication;
- bootstrapping renews depth but introduces approximation error and significant latency.

The planner should optimize an empirical cost model:

\[
\text{cost}
=\alpha R+\beta M_{cc}+\gamma M_{cp}
+\delta B+\eta C+\mu K,
\]

where `R` is rotations, `M_cc` ciphertext multiplications, `M_cp` plaintext multiplications, `B` bootstraps, `C` ciphertext count/memory traffic, and `K` evaluation-key size. Coefficients are measured for each hardware backend.

### 8.4 Why OpenFHE is the recommended first backend

OpenFHE currently exposes the operations this roadmap needs in one open-source system: CKKS approximate arithmetic, rotations, polynomial evaluation, rescaling, bootstrapping, CKKS/FHEW scheme switching, threshold variants, serialization, and security-level configuration. Start in C++ for the critical runtime and use Python bindings only for orchestration and early experiments.

Do not hard-code toy parameters from example programs. Production contexts should request a standard security level such as 128-bit classical security and allow the library/validated parameter tooling to select a ring dimension consistent with the total modulus and secret distribution.

## 9. Reference pseudocode

### 9.1 Compilation

```python
def compile_for_ckks(model, calibration_data, target):
    graph = import_model(model)
    graph = normalize_and_constant_fold(graph)
    graph = lower_to_he_native_ops(graph, target.approved_replacements)

    ranges = calibrate_activation_ranges(graph, calibration_data)
    polynomials = fit_and_validate_polynomials(graph, ranges)
    graph = substitute_polynomials(graph, polynomials)

    layout = search_global_slot_layout(graph, target.hardware_profile)
    schedule = plan_rotations_scales_levels_and_bootstraps(graph, layout)
    params = select_and_validate_ckks_parameters(schedule, target.security_level)
    keys = derive_minimum_evaluation_key_manifest(schedule)

    artifact = codegen_openfhe(graph, layout, schedule, params)
    report = verify_accuracy_precision_and_cost(artifact, calibration_data)
    return sign_manifest(artifact, params, keys, report)
```

### 9.2 Client

```python
manifest = verify_and_load_manifest(model_version)
context = create_ckks_context(manifest.parameters)
secret_key, public_key = keygen(context)
eval_keys = generate_only_required_eval_keys(secret_key, manifest.key_requirements)
register_session(public_key, eval_keys, manifest.id)

tokens = tokenize_locally(user_text)
features = embed_locally(tokens)  # or invoke a separate private-lookup protocol
plaintexts = pack_and_encode(features, manifest.input_layout)
ciphertexts = [encrypt(public_key, p) for p in plaintexts]

encrypted_output = call_inference(manifest.id, ciphertexts)
output = decode_and_decrypt(secret_key, encrypted_output)
```

### 9.3 Evaluator

```python
def infer(session, encrypted_inputs, artifact):
    validate_shapes_levels_and_manifest(session, encrypted_inputs, artifact)
    values = bind_inputs(encrypted_inputs)

    for op in artifact.schedule:
        values = execute_openfhe_op(op, values, artifact.plaintext_constants,
                                    session.eval_keys)

    return designated_outputs_only(values)
```

The final line matters. Do not return arbitrary intermediate ciphertexts or uncleared slots. Output designation, masking, and any required noise-flooding/circuit-privacy measures are part of the security design.

## 10. Build sequence

### Phase 0 — Mathematical reference and benchmarks

Deliverables:

- a small NumPy reference for canonical packing semantics and diagonal matrix multiplication;
- CKKS add/multiply/rotate/rescale examples in OpenFHE;
- correctness tests for slot count, conjugate pairing, rotations, masks, and matrix-vector multiplication;
- microbenchmarks for rotation, ciphertext-plaintext multiplication, ciphertext-ciphertext multiplication, relinearization, rescaling, and bootstrapping;
- ciphertext and evaluation-key size measurements.

Exit criterion: every primitive has a plaintext golden result, measured error, runtime, memory, and key-size record.

### Phase 1 — First sellable primitive

Build encrypted logistic regression or a small MLP over client-encrypted embeddings.

Deliverables:

- client key/encryption SDK;
- evaluator service;
- signed model/circuit manifest;
- end-to-end encrypted request and response;
- 128-bit security configuration through validated parameters;
- accuracy and latency dashboard.

Exit criterion: one real customer-shaped dataset runs with an agreed accuracy drop and a latency/cost envelope that supports a commercial pilot.

### Phase 2 — Compact transformer encoder

Add:

- packed Q/K/V projections;
- one encrypted attention block;
- polynomial GELU;
- polynomial RMSNorm or LayerNorm;
- multi-head packing and ciphertext tiling;
- distillation from a plaintext teacher;
- calibration-aware polynomial fitting.

Exit criterion: a narrow text task beats the MLP baseline enough to justify the transformer cost.

### Phase 3 — HE-native model and compiler

Add:

- HE-friendly attention trained or continually pre-trained for the encrypted circuit;
- whole-block packing search;
- BSGS/hoisting optimization;
- automated scale/depth/key planning;
- optional bootstrapping between blocks;
- ONNX or StableHLO import for the supported operator subset.

Exit criterion: the compiler reproduces hand-tuned performance within a defined margin and rejects unsupported/unsafe graphs with actionable diagnostics.

### Phase 4 — Small autoregressive model

Add client-in-the-loop next-token generation, encrypted KV-state experiments, padding, and per-token latency accounting.

Exit criterion: a small domain model generates useful outputs under a clearly disclosed round-trip and throughput budget. Do not call this “GPT-scale confidential inference.”

### Phase 5 — Production hardening

- tenant isolation and key lifecycle;
- authenticated serialization and replay protection;
- malicious-input handling and resource quotas;
- circuit-privacy review;
- output-slot sanitization;
- deterministic build/manifests;
- security review and cryptographic audit;
- hardware-specific kernels, multi-core/GPU acceleration, caching, and observability that never logs plaintext.

## 11. Tests that must exist

### Mathematical invariants

- `Decode(Encode(z))≈z` within the declared initial error.
- A slot rotation matches the documented permutation, including conjugate-pair behavior.
- Masked rotations do not leak cyclic wraparound into live tensor regions.
- The diagonal method matches `A @ x` for random matrices and all supported tile shapes.
- Relinearized multiplication matches the unrelinearized reference after decryption.
- Rescaling restores the expected scale and consumes exactly the planned level.
- Bootstrap output remains within its declared precision interval.

### Model invariants

- plaintext original versus polynomial surrogate;
- polynomial surrogate versus CKKS simulation;
- CKKS simulation versus real encrypted execution;
- per-layer maximum and percentile error;
- activation range violations on normal and adversarial/stress inputs;
- end-task accuracy and calibration drift;
- sequence-length sensitivity.

### System and security invariants

- server process never receives or logs the secret key or plaintext input;
- the key manifest contains no unused rotations or evaluation keys;
- malformed ciphertexts and manifest mismatches fail closed;
- only designated output slots are returned;
- request length/tensor shapes follow the declared leakage policy;
- serialization is authenticated and versioned;
- cryptographic parameters pass current security guidance/estimation.

## 12. Metrics that decide whether the company is working

For every circuit/model version record:

- classical security level and parameter provenance;
- ring dimension, slot count, modulus-chain bits, scale bits, and multiplicative depth;
- number of ciphertexts per request;
- public/evaluation/bootstrap key sizes;
- request and response bytes;
- rotations, ciphertext-plaintext multiplications, ciphertext-ciphertext multiplications, rescalings, and bootstraps;
- p50/p95 latency and throughput on named hardware;
- peak memory;
- numerical precision at output;
- task accuracy relative to plaintext teacher/baseline;
- infrastructure cost per inference;
- client setup, encryption, upload, decryption, and—if generative—per-token round-trip time.

“It works under FHE” is not a product milestone. The milestone is a useful task inside a customer-approved privacy, accuracy, latency, and cost envelope.

## 13. Defensible moat

The long-term moat is a compound system, not the CKKS primitive itself:

- HE-native model architectures and distillation recipes;
- proprietary activation-range and polynomial-fitting data;
- global tensor packing and rotation planning;
- hardware-calibrated cost models;
- low-level kernels and plaintext-weight encoding/cache strategy;
- parameter and key-manifest automation;
- reproducible security/accuracy/latency certification;
- vertical models and integrations for customers who cannot use plaintext cloud AI.

## 14. Critical unanswered product decisions

These were not present in the shared excerpt and must remain open until decided:

1. Who is the first buyer: hospital, insurer, bank, legal team, government, or AI vendor?
2. What is the first workload and output: classification, score, embedding, reranking, extraction, or generation?
3. Is only user-data privacy required, or must the model/circuit also be hidden from the client?
4. Is client interaction allowed during inference?
5. What sequence length, model size, p95 latency, throughput, and price per request are acceptable?
6. Is a semi-honest evaluator threat model sufficient for the first product?
7. Can the client possess the embedding table, or is private lookup required?
8. Must access patterns and sequence length be hidden?
9. Is the deployment single-tenant, threshold/multiparty, on-premises, or hosted?
10. What accuracy loss is acceptable after HE-native retraining and polynomial replacement?

The first implementation should be selected only after these answers define a circuit small enough to benchmark and a privacy guarantee valuable enough to buy.

## 15. Research position

The current research supports the direction but also argues for disciplined scope:

- The original CKKS construction introduced approximate encrypted addition, multiplication, and rescaling for approximate numbers.
- OpenFHE provides a practical open-source CKKS implementation with rotations, polynomial evaluation, approximate bootstrapping, and scheme switching.
- Power-Softmax demonstrates that architecture modification, range minimization, and polynomial replacement can produce substantially larger polynomial transformers than naive post-training approximation approaches.
- Encryption-Friendly LLM Architecture reports a proof of concept around HE-friendly transformer modifications, LoRA, and Gaussian-kernel choices for private fine-tuning/inference.
- CipherPrune shows that token pruning and variable polynomial complexity can attack the sequence-length and nonlinear-cost bottlenecks.
- HE-MAN demonstrates the product value of compiling ordinary model formats into encrypted inference, while also illustrating that generality without deep model/circuit co-design can carry severe latency costs.

The implication for Sushruta is clear: **start with a valuable bounded task, build the compiler/runtime and HE-native training loop together, and earn the right to scale model capability.**

## 16. Primary references

- Cheon, Kim, Kim, and Song, [Homomorphic Encryption for Arithmetic of Approximate Numbers](https://eprint.iacr.org/2016/421.pdf).
- OpenFHE, [official documentation](https://openfhe-development.readthedocs.io/en/latest/) and [official repository](https://github.com/openfheorg/openfhe-development).
- HomomorphicEncryption.org, [Security Guidelines](https://homomorphicencryption.org/security-guidelines/).
- Zimerman et al., [Power-Softmax: Towards Secure LLM Inference over Encrypted Data](https://arxiv.org/abs/2410.09457).
- Rho et al., [Encryption-Friendly LLM Architecture](https://arxiv.org/abs/2410.02486).
- Zhang et al., [CipherPrune: Efficient and Scalable Private Transformer Inference](https://arxiv.org/abs/2502.16782).
- Nocker et al., [HE-MAN — Homomorphically Encrypted Machine Learning with ONNX Models](https://arxiv.org/abs/2302.08260).

