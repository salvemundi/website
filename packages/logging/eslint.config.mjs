import { createBackendConfig } from "../../eslint.backend.mjs";

export default [
  { ignores: ["eslint.config.mjs", "vitest.config.ts", "build.mjs"] },
  ...createBackendConfig(import.meta.dirname)
];
