// Flat config for the backend (src/, shared/). The client lints with oxlint.
import security from 'eslint-plugin-security';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/', 'coverage/', 'client/', 'node_modules/'] },
  tseslint.configs.recommended,
  // Lab 10: Node security rules (object injection, unsafe regex, child_process, eval, timing attacks...).
  security.configs.recommended,
  {
    rules: {
      // CLAUDE.md: no `any`.
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      eqeqeq: 'error',
      'no-console': ['error', { allow: ['error'] }],
    },
  },
  {
    // Tests index fixtures and label maps with typed keys; they are not attack surface, and this
    // rule flags every `obj[key]`. Application code keeps it on.
    files: ['**/__tests__/**', 'src/test/**', 'e2e/**'],
    rules: { 'security/detect-object-injection': 'off' },
  },
  {
    // Process entry points and tooling may log progress.
    files: ['src/server.ts', 'src/config/**', 'src/scripts/**'],
    rules: { 'no-console': 'off' },
  },
);
