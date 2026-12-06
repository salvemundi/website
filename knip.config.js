const config = {
  exclude: ["exports", "types"],
  ignore: ["apps/frontend/public/**"],
  workspaces: {
    ".": {
      entry: ["tests/*.test.{mjs,ts}", "apps/mobile/tests/*.test.mjs"]
    },
    "apps/frontend": {
      entry: ["src/sw.ts", "src/**/*.test.ts"],
      next: {
        entry: ["src/app/**/*.{ts,tsx}", "src/pages/**/*.{ts,tsx}", "next.config.ts"]
      },
      ignore: [
        "public/map/worker/**"
      ],
      ignoreDependencies: [
        "@serwist/sw",
        "@serwist/webpack-plugin"
      ],
      ignoreExportsUsedInFile: false
    },
    "apps/services/*": {
      entry: ["src/index.ts", "src/server.ts"]
    },
    "packages/db": {},
    "packages/logging": {},
    "packages/validations": {}
  }
};

export default config;