import tseslint from "typescript-eslint";
export default [
  { ignores: ["dist/**", "src/generated/**", "coverage/**"] },
  ...tseslint.configs.recommended,
];
