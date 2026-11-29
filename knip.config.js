const config = {
  exclude: ["exports", "types"],
  workspaces: {
    "apps/frontend": {
      entry: ["src/sw.ts"],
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
    "packages/db": {
      entry: ["src/migrate.ts"]
    },
    "packages/logging": {},
    "packages/validations": {}
  }
};

export default config;