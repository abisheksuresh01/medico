import assert from "node:assert/strict";
import test from "node:test";

async function render(path = "/") {
  const baseUrl = process.env.TEST_BASE_URL ?? "http://localhost:3417";
  return fetch(new URL(path, baseUrl), {
    headers: { accept: "text/html" },
  });
}

test("server-renders the Sushruta cipher laboratory", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Sushruta Cipher Lab/);
  assert.match(html, /Compute on data\./);
  assert.match(html, /Never expose it\./);
  assert.match(html, /Real CKKS encrypted inference/);
  assert.match(html, /Client key vault/);
  assert.match(html, /Blind evaluator/);
  assert.match(html, /Decrypt &amp; verify/);
  assert.match(html, /The equations are the product/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape|react-loading-skeleton/i);
});

test("renders a useful no-JavaScript explanation before hydration", async () => {
  const response = await render();
  const html = await response.text();

  assert.match(html, /Secret key never transmitted/);
  assert.match(html, /Plaintext visibility/);
  assert.match(html, /p\(z\) = 0\.5 \+ 0\.197z/);
  assert.match(html, /128-bit CKKS parameter profile/);
  assert.match(html, /not an audited production cryptosystem/i);
});
