import { createBackendConfig } from "../../eslint.backend.mjs";

export default [
  { ignores: ["eslint.config.mjs", "drizzle/**", "dev/**", "scripts/**"] },
  ...createBackendConfig(import.meta.dirname),
  {
    files: ["src/migrate.ts"],
    rules: {
      "security/detect-non-literal-fs-filename": "off"
    }
  }
];
