import assert from "node:assert/strict";
import test from "node:test";

async function render() {
  const baseUrl = process.env.TEST_BASE_URL ?? "http://localhost:3417";
  return fetch(baseUrl, { headers: { accept: "text/html" } });
}

test("server-renders the two-consultation encrypted prediction form", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Sushruta Private Follow-up/);
  assert.match(html, /Should this patient consult a doctor again/);
  assert.match(html, /Patient context/);
  assert.match(html, /Previous medical conditions/);
  assert.match(html, /Consultation measurements/);
  assert.match(html, /Previous/);
  assert.match(html, /Current/);
  assert.match(html, /Encrypt &amp; predict/);
});

test("discloses the synthetic-data and clinical-safety boundaries", async () => {
  const response = await render();
  const html = await response.text();

  assert.match(html, /trained on synthetic data/i);
  assert.match(html, /must not be used for diagnosis, triage, or patient care/i);
  assert.match(html, /Name and blood group are excluded from the model/i);
  assert.match(html, /private key stays in this browser/i);
  assert.match(html, /six-hidden-neuron network/i);
  assert.match(html, /q\(z\) = z \+ z²/);
  assert.doesNotMatch(html, /The equations are the product|Blind evaluator|Client key vault/);
});
