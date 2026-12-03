// Lint rules: Next's recommended set with its React, hooks, and accessibility checks.
// Run with: npm run lint (CI runs it too).
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const config = [
  ...nextVitals,
  ...nextTs,
  {
    // These four are written for the React Compiler, which this app doesn't use.
    // They flag working patterns everywhere (loading data in an effect, reading
    // a ref to skip a repeat), so they're off; the classic hooks rules stay on.
    rules: {
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/refs": "off",
      "react-hooks/purity": "off",
      "react-hooks/immutability": "off",
    },
  },
  {
    ignores: [
      ".next/**", "node_modules/**", ".venv/**", "data/**", "public/**", "marketing/**",
      "supabase/functions/**", "next-env.d.ts",
    ],
  },
];

export default config;
