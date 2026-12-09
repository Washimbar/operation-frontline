import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import globals from "globals";
import tseslint from "typescript-eslint";

const PURE_SIM_FORBIDDEN_PATTERNS = [
  {
    group: ["@babylonjs/*"],
    message: "Pure simulation packages must not import Babylon.js (ADR-0003).",
  },
  {
    group: ["react", "react-*", "react-dom*"],
    message: "Pure simulation packages must not import React (ADR-0003).",
  },
  {
    group: ["colyseus", "@colyseus/*"],
    message: "Pure simulation packages must not import Colyseus (ADR-0003).",
  },
  {
    group: ["mongoose", "mongodb", "ioredis", "redis", "fastify", "@fastify/*"],
    message: "Pure simulation packages must not import backend/DB packages (ADR-0003).",
  },
  {
    group: ["node:*"],
    message: "Pure simulation packages must not import Node built-ins (ADR-0003).",
  },
];

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "**/.turbo/**",
      "**/coverage/**",
      "playwright-report/**",
      "test-results/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/restrict-template-expressions": [
        "error",
        { allowNumber: true, allowBoolean: true },
      ],
    },
  },
  // L0: shared-types must have zero external/internal runtime dependencies
  {
    files: ["packages/shared-types/src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@frontline/*",
                "@babylonjs/*",
                "react*",
                "colyseus*",
                "@colyseus/*",
                "node:*",
              ],
              message: "shared-types is Layer 0 and must not depend on other packages.",
            },
          ],
        },
      ],
    },
  },
  // L1: Pure simulation packages (ADR-0003)
  {
    files: [
      "packages/game-core/src/**/*.ts",
      "packages/game-physics/src/**/*.ts",
      "packages/game-terrain/src/**/*.ts",
      "packages/game-entities/src/**/*.ts",
      "packages/game-player/src/**/*.ts",
      "packages/game-weapons/src/**/*.ts",
      "packages/game-combat/src/**/*.ts",
      "packages/game-inventory/src/**/*.ts",
      "packages/game-loot/src/**/*.ts",
      "packages/game-safe-zone/src/**/*.ts",
      "packages/game-vehicles/src/**/*.ts",
      "packages/game-modes/src/**/*.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: PURE_SIM_FORBIDDEN_PATTERNS,
        },
      ],
      "no-restricted-globals": [
        "error",
        {
          name: "window",
          message: "Pure simulation packages must not access DOM globals (ADR-0003).",
        },
        {
          name: "document",
          message: "Pure simulation packages must not access DOM globals (ADR-0003).",
        },
        {
          name: "navigator",
          message: "Pure simulation packages must not access DOM globals (ADR-0003).",
        },
        {
          name: "process",
          message: "Pure simulation packages must not access Node globals (ADR-0003).",
        },
      ],
    },
  },
  // Game server must not connect to MongoDB directly (ADR-0007)
  {
    files: ["apps/game-server/src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["mongoose", "mongodb"],
              message: "game-server must not import MongoDB/Mongoose directly (ADR-0007).",
            },
          ],
        },
      ],
    },
  },
  // Babylon.js uses mixin base classes for Material/PBRMetallicRoughnessMaterial
  {
    files: ["packages/game-renderer/src/**/*.ts"],
    rules: {
      "@typescript-eslint/no-unsafe-class-instance-assignment": "off",
    },
  },
  // Disable type-checked rules on plain JS/MJS config & script files
  {
    files: ["**/*.js", "**/*.mjs", "**/*.cjs"],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      globals: globals.node,
      parserOptions: {
        projectService: false,
      },
    },
  },
  prettier,
);
