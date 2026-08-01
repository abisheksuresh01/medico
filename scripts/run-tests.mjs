import { spawn } from "node:child_process";
import process from "node:process";

const host = "localhost";
const port = 3417;
const baseUrl = `http://${host}:${port}`;
const startupOutput = [];

const server = spawn(
  process.execPath,
  ["node_modules/vinext/dist/cli.js", "dev", "--host", host, "--port", String(port)],
  {
    cwd: process.cwd(),
    env: {
      ...process.env,
      WRANGLER_LOG_PATH: "none",
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);

for (const stream of [server.stdout, server.stderr]) {
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    startupOutput.push(chunk);
    if (startupOutput.join("").length > 12_000) startupOutput.shift();
  });
}

async function waitUntilReady() {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`Test server exited early.\n${startupOutput.join("")}`);
    }

    try {
      const response = await fetch(baseUrl);
      if (response.ok) return;
    } catch {
      // The dev server is still starting.
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`Timed out waiting for ${baseUrl}.\n${startupOutput.join("")}`);
}

function stopServer() {
  if (server.exitCode !== null) return;

  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(server.pid), "/T", "/F"], {
      stdio: "ignore",
    });
  } else {
    server.kill("SIGTERM");
  }
}

try {
  await waitUntilReady();

  const tests = spawn(
    process.execPath,
    [
      "--test",
      "tests/ckks-integration.test.mjs",
      "tests/rendered-html.test.mjs",
    ],
    {
      cwd: process.cwd(),
      env: { ...process.env, TEST_BASE_URL: baseUrl },
      stdio: "inherit",
    },
  );

  const exitCode = await new Promise((resolve, reject) => {
    tests.once("error", reject);
    tests.once("exit", (code) => resolve(code ?? 1));
  });

  process.exitCode = exitCode;
} finally {
  stopServer();
}
