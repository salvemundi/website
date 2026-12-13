import securityPlugin from "eslint-plugin-security";
import unusedImports from "eslint-plugin-unused-imports";

export const SHARED_SECURITY_CONFIG = securityPlugin.configs.recommended;

export const SHARED_UNUSED_IMPORTS_PLUGIN = {
    "unused-imports": unusedImports,
};

export const SHARED_ESLINT_COMMENTS_RULES = {
    "eslint-comments/no-restricted-disable": ["error", "security/detect-object-injection"],
};

export const CONSOLE_RESTRICTED_SELECTOR = {
    selector: "CallExpression[callee.object.name='console'][callee.property.name=/^(log|warn|error|info|debug)$/]",
    message: "Do not use console methods directly. Use safeConsoleError or the centralized logger to ensure logs are tracked correctly.",
};

export const SHARED_CORE_RULES = {
    "@typescript-eslint/no-unnecessary-condition": "error",
    "no-constant-condition": "error",
    "no-eval": "error",
    "no-implied-eval": "error",
    "eqeqeq": ["error", "always"],
    "@typescript-eslint/no-floating-promises": "error",
    "@typescript-eslint/await-thenable": "error",
    "@typescript-eslint/no-misused-promises": "error",
    "@typescript-eslint/ban-ts-comment": "error",
    "@typescript-eslint/no-non-null-assertion": "error",
    "@typescript-eslint/only-throw-error": "error",
    "@typescript-eslint/no-unused-vars": "off",
    "unused-imports/no-unused-imports": "error",
    "unused-imports/no-unused-vars": [
        "error",
        {
            vars: "all",
            varsIgnorePattern: "^_",
            args: "after-used",
            argsIgnorePattern: "^_",
            caughtErrors: "all",
            caughtErrorsIgnorePattern: "^_",
        },
    ],
    "prefer-const": "error",
    "prefer-rest-params": "error",
};
