import eslintComments from "eslint-plugin-eslint-comments";
import nextConfig from "eslint-config-next";
import tsEslint from "@typescript-eslint/eslint-plugin";
import tailwindPlugin from "eslint-plugin-tailwindcss";
import {
    CONSOLE_RESTRICTED_SELECTOR,
    SHARED_CORE_RULES,
    SHARED_ESLINT_COMMENTS_RULES,
    SHARED_SECURITY_CONFIG,
    SHARED_UNUSED_IMPORTS_PLUGIN,
} from "../../eslint.base.mjs";

const NON_COLOR_JSX_ATTRS = new Set([
    "href",
    "id",
    "to",
    "src",
    "key",
    "name",
    "htmlFor",
    "d",
    "viewBox",
    "placeholder",
    "title",
    "alt",
    "label",
    "description",
]);

const HEX_COLOR_RE = /(?:^|[^&\w-])#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?![0-9a-fA-F\w-])/;

const noHardcodedHexColorRule = {
    meta: {
        type: "suggestion",
        docs: {
            description: "Disallow hardcoded hex colors in JSX props in favor of Mantine theme tokens and Brandguide CSS variables.",
        },
        schema: [],
    },
    create(context) {
        function getAttrName(attr) {
            return attr.name && attr.name.type === "JSXIdentifier" ? attr.name.name : null;
        }

        function isIgnoredAttr(name) {
            return !name || NON_COLOR_JSX_ATTRS.has(name) || name.startsWith("aria-") || name.startsWith("data-");
        }

        function checkStringValue(node, value) {
            if (typeof value === "string" && HEX_COLOR_RE.test(value)) {
                context.report({
                    node,
                    message: "Hardcoded hex colors in JSX props are forbidden. Use Mantine theme tokens (e.g. 'brand', 'accent', 'dimmed') or Brandguide CSS variables (var(--mantine-color-...)) instead.",
                });
            }
        }

        function inspectExpression(node) {
            if (!node) return;
            switch (node.type) {
                case "Literal":
                    checkStringValue(node, node.value);
                    break;
                case "TemplateLiteral":
                    for (const quasi of node.quasis) {
                        checkStringValue(quasi, quasi.value.raw);
                    }
                    for (const expr of node.expressions) {
                        inspectExpression(expr);
                    }
                    break;
                case "ConditionalExpression":
                    inspectExpression(node.consequent);
                    inspectExpression(node.alternate);
                    break;
                case "LogicalExpression":
                    inspectExpression(node.left);
                    inspectExpression(node.right);
                    break;
                case "ObjectExpression":
                    for (const prop of node.properties) {
                        if (prop.type === "Property") {
                            inspectExpression(prop.value);
                        }
                    }
                    break;
                case "ArrayExpression":
                    for (const el of node.elements) {
                        inspectExpression(el);
                    }
                    break;
                default:
                    break;
            }
        }

        return {
            JSXAttribute(attr) {
                const name = getAttrName(attr);
                if (isIgnoredAttr(name) || !attr.value) return;
                if (attr.value.type === "Literal") {
                    checkStringValue(attr.value, attr.value.value);
                } else if (attr.value.type === "JSXExpressionContainer") {
                    inspectExpression(attr.value.expression);
                }
            },
        };
    },
};

const salveMundiPlugin = {
    rules: {
        "no-hardcoded-hex-color": noHardcodedHexColorRule,
    },
};

const eslintConfig = [
    { ignores: [".next/", "node_modules/", "dist/", "public/sw.js", "public/workbox-*.js"] },
    ...nextConfig,
    SHARED_SECURITY_CONFIG,
    tailwindPlugin.configs.recommended,
    {
        settings: {
            tailwindcss: {
                callees: ["cn", "clsx", "cva"],
                cssConfigPath: "src/app/globals.css",
            },
        },
        rules: {
            "tailwindcss/no-custom-classname": "off",
        },
    },
    {
        files: ["src/**/*.{js,mjs,cjs,ts,jsx,tsx}"],
        languageOptions: {
            parserOptions: {
                project: true,
                tsconfigRootDir: import.meta.dirname,
            },
        },
        plugins: {
            ...SHARED_UNUSED_IMPORTS_PLUGIN,
            "eslint-comments": eslintComments,
            "@typescript-eslint": tsEslint,
            "salvemundi": salveMundiPlugin,
        },
        rules: {
            ...SHARED_CORE_RULES,
            ...SHARED_ESLINT_COMMENTS_RULES,

            "react/no-danger": "error",
            "react/jsx-no-target-blank": "error",

            "@typescript-eslint/no-explicit-any": "error",
            "@typescript-eslint/no-unsafe-assignment": "error",
            "@typescript-eslint/no-unsafe-member-access": "error",
            "@typescript-eslint/no-unsafe-return": "error",
            "@typescript-eslint/no-unsafe-argument": "error",
            "@typescript-eslint/no-non-null-asserted-optional-chain": "error",

            "react/no-unescaped-entities": "error",
            "@next/next/no-html-link-for-pages": "error",

            "salvemundi/no-hardcoded-hex-color": "error",

            "no-restricted-syntax": [
                "error",
                {
                    ...CONSOLE_RESTRICTED_SELECTOR,
                    message: "Do not use console methods directly. Use safeConsoleError or logInternalError from '@/server/utils/logger' to ensure PII is sanitized and logs are centralized.",
                },
                {
                    selector: "CallExpression[callee.object.object.name='auth'][callee.object.property.name='api'][callee.property.name='getSession']",
                    message: "Direct calls to auth.api.getSession are strictly forbidden in the frontend. Always use await getEnrichedSession() from '@/server/auth/auth-utils' instead.",
                },
                {
                    selector: "TSTypeReference[typeName.name='Record']:has(TSTypeParameterInstantiation > TSStringKeyword + TSUnknownKeyword)",
                    message: "No Record<string, unknown>: Strictly forbidden in the project. Use explicit interfaces, Zod-inferred types, or unknown with type guards.",
                },
                {
                    selector: "JSXIdentifier[name='Suspense']",
                    message: "Zero-Skeleton rendering: `<Suspense>` is strictly forbidden. Await data directly at the component/page level to ensure atomic page loads without intermediate loading states.",
                },
                {
                    selector: "JSXOpeningElement[name.name=/^(button|input|select|textarea)$/]",
                    message: "Raw HTML form and button elements (<button>, <input>, <select>, <textarea>) are forbidden. Use Mantine v9 equivalents (Button/ActionIcon, TextInput, Select, Textarea) instead.",
                },
                {
                    selector: "JSXOpeningElement[name.name=/^(div|span|p|h[1-6]|option|details|summary|section|header|footer|nav|main|aside|article|ul|ol|li|table|thead|tbody|tfoot|tr|th|td|label|form|a|hr|strong|b|em|i|u|br|wbr|style|svg|path|polyline)$/]",
                    message: "Raw HTML layout, typography, table, list, style, and SVG elements are forbidden. Use Mantine components (Box, Flex, Group, Stack, Grid, SimpleGrid, Text, Title, Table, List, Spoiler, VisuallyHidden) or lucide-react icons instead.",
                },
                {
                    selector: "JSXOpeningElement[name.name=/^(Box|Flex|Group|Stack|Grid|GridCol|SimpleGrid|Container|Center|Card|Paper|Button|ActionIcon|CloseButton|UnstyledButton|Text|Title|Anchor|Badge|Pill|Avatar|ThemeIcon|Alert|Modal|Drawer|Tabs|NavLink|Spoiler|Divider|TextInput|Select|NativeSelect|Textarea|Checkbox|Switch|Radio|NumberInput|ColorInput|PasswordInput|FileInput|MultiSelect|DateInput|SegmentedControl|Table|List|Menu|Popover|Tooltip|Loader|Progress|ScrollArea|Typography|Link|ActiveLink|InstagramIcon|FacebookIcon|TiktokIcon|LinkedinIcon|DiscordIcon|SiInstagram|SiFacebook|SiTiktok|FaLinkedin)$/] > JSXAttribute[name.name='className']",
                    message: "Passing className to Mantine components, Link, or icons is forbidden. Use Mantine style props (p, px, py, gap, fz, fw, c, bg, visibleFrom, hiddenFrom, mod, style) and global theme configuration in theme.ts instead.",
                },
                {
                    selector: "JSXOpeningElement[name.name=/^(Button|ActionIcon|CloseButton|UnstyledButton|Card|Paper|Container|Alert|Badge|Pill|ThemeIcon|Modal|Drawer|Switch|Checkbox|Radio|Progress|TextInput|Select|NativeSelect|Textarea|NumberInput|ColorInput|PasswordInput|FileInput|MultiSelect|DateInput|SegmentedControl|Tabs|ScrollArea)$/] > JSXAttribute[name.name='radius']",
                    message: "Passing a manual radius prop to Mantine components is forbidden. Radius is managed centrally via the dynamic scale in theme/radius.ts.",
                },
                {
                    selector: "JSXElement:has(> JSXOpeningElement[name.name='Text']:not(:has(> JSXAttribute[name.name='component'][value.value='div']))) JSXOpeningElement[name.name='SafeMarkdown']",
                    message: "Do not nest <SafeMarkdown> inside <Text> (renders <p> inside <p>, causing hydration errors). Use <Box> or <Text component=\"div\"> instead.",
                },
                {
                    selector: "JSXOpeningElement[name.name='script']:not(:has(> JSXAttribute[name.name='nonce']))",
                    message: "Inline <script> elements must pass a CSP `nonce` prop to avoid being blocked on nonce-protected routes.",
                },
                {
                    selector: "JSXOpeningElement[name.name='html'] > JSXAttribute[name.name='data-mantine-color-scheme']",
                    message: "Do not hardcode data-mantine-color-scheme on <html>; it fights Mantine's localStorage theme manager on refresh. Use <ColorSchemeScript> in <head> instead.",
                },
            ],

            "react-hooks/set-state-in-effect": "off",
            "react-hooks/incompatible-library": "off",
        },
    },
    {
        files: ["src/server/utils/logger.ts", "src/server/utils/log-sanitizer.ts"],
        rules: {
            "no-restricted-syntax": "off",
        },
    },
    {
        files: ["src/server/auth/auth-utils.ts", "src/server/auth/redis-session-plugin.ts", "src/server/auth/auth.ts"],
        rules: {
            "@typescript-eslint/no-explicit-any": "off",
            "@typescript-eslint/no-unsafe-assignment": "off",
            "@typescript-eslint/no-unsafe-member-access": "off",
            "@typescript-eslint/no-unsafe-return": "off",
            "@typescript-eslint/no-unsafe-argument": "off",
            "no-restricted-syntax": "off",
        },
    },
    {
        files: ["src/server/actions/**/*"],
        rules: {
            "security/detect-object-injection": "off",
        },
    },
    {
        files: ["src/app/**/opengraph-image.tsx", "src/app/**/twitter-image.tsx", "src/lib/utils/og-utils.tsx", "src/shared/icons/social.tsx"],
        rules: {
            "@next/next/no-img-element": "off",
            "no-restricted-syntax": "off",
            "salvemundi/no-hardcoded-hex-color": "off",
        },
    },
];

export default eslintConfig;
