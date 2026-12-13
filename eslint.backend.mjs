import tseslint from "typescript-eslint";
import eslint from "@eslint/js";
import { defineConfig } from "eslint/config";
import {
    CONSOLE_RESTRICTED_SELECTOR,
    SHARED_CORE_RULES,
    SHARED_SECURITY_CONFIG,
    SHARED_UNUSED_IMPORTS_PLUGIN,
} from "./eslint.base.mjs";

export function createBackendConfig(serviceDirName) {
    return defineConfig([
        { ignores: ["dist/**", "build/**", ".next/**", "node_modules/**", "eslint.config.mjs", "eslint.config.js", "**/directus/schema.ts"] },
        eslint.configs.recommended,
        ...tseslint.configs.recommendedTypeChecked,
        {
            files: ["**/*.js", "**/*.mjs", "**/*.cjs"],
            ...tseslint.configs.disableTypeChecked,
        },
        SHARED_SECURITY_CONFIG,
        {
            files: ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts"],
            languageOptions: {
                parserOptions: {
                    project: true,
                    tsconfigRootDir: serviceDirName,
                },
            },
        },
        {
            files: ["**/*.ts", "**/*.tsx", "**/*.mts", "**/*.cts"],
            plugins: {
                ...SHARED_UNUSED_IMPORTS_PLUGIN,
            },
            rules: {
                ...SHARED_CORE_RULES,
                "@typescript-eslint/require-await": "off",
                "@typescript-eslint/no-explicit-any": "off",
                "@typescript-eslint/no-unsafe-assignment": "off",
                "@typescript-eslint/no-unsafe-member-access": "off",
                "@typescript-eslint/no-unsafe-return": "off",
                "@typescript-eslint/no-unsafe-argument": "off",
                "@typescript-eslint/no-unsafe-call": "off",
                "no-restricted-syntax": [
                    "error",
                    CONSOLE_RESTRICTED_SELECTOR,
                ],
            },
        },
        {
            files: ["src/utils/logger.ts", "src/utils/log-sanitizer.ts", "src/server.ts"],
            rules: {
                "no-restricted-syntax": "off",
                "@typescript-eslint/no-explicit-any": "off",
            },
        },
    ]);
}
