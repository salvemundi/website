const config = {
  workspaces: {
    ".": {
      entry: ["tests/*.test.{mjs,ts}", "apps/mobile/tests/*.test.mjs"]
    },
    "apps/frontend": {
      entry: ["src/sw.ts", "src/**/*.test.ts"],
      next: {
        entry: ["src/app/**/*.{ts,tsx}", "src/pages/**/*.{ts,tsx}", "src/proxy.ts", "next.config.ts"]
      },
      ignoreDependencies: [
        "@serwist/sw",
        "@serwist/webpack-plugin"
      ],
      ignoreExportsUsedInFile: false
    },
    "apps/services/*": {
      entry: ["src/index.ts", "src/server.{ts,mjs}", "test/*.test.{ts,mjs}"]
    },
    "packages/db": {},
    "packages/logging": {},
    "packages/validations": {}
  }
};

export default config;