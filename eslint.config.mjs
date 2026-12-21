import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Use exact package names. A gitignore-style pattern like "ai" also matches "@/lib/ai/...",
// which would flag every correct import of the shared AI client.
const aiMessage =
  "Model calls go only through src/lib/ai/ (AGENTS.md rule 5). Import from @/lib/ai/... instead of the AI SDK or a provider package.";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,

  // Rule 5: no direct AI SDK or provider imports outside src/lib/ai/.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/ai/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "ai", message: aiMessage },
            { name: "@openrouter/ai-sdk-provider", message: aiMessage },
          ],
          patterns: [{ group: ["ai/*", "@ai-sdk/*", "@openrouter/*"], message: aiMessage }],
        },
      ],
    },
  },

  // Neon HTTP driver trap: db.transaction() does not exist. Use db.batch([...]).
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.type='MemberExpression'][callee.property.name='transaction'][callee.object.name='db']",
          message:
            "The Neon HTTP driver has no db.transaction(). Put writes that must succeed together in one db.batch([...]) (docs/AGENT_SAFETY.md section 3).",
        },
      ],
    },
  },

  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);

export default eslintConfig;
