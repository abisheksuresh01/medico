declare module "node-seal/throws_wasm_cf_worker_es" {
  const SEAL: (wasm: WebAssembly.Module) => Promise<any>;
  export default SEAL;
}

declare module "node-seal/seal_throws_wasm_cf_worker.wasm" {
  const wasm: WebAssembly.Module;
  export default wasm;
}

