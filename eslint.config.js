import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // dashboard/ is its own Next.js app with its own lint config; desktop/ reuses these rules from its own
  // config (it needs its own packages, Electron's types among them).
  { ignores: ['node_modules/', 'dist/', 'data/', 'spike/', 'src/generated/', 'dashboard/', 'desktop/'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['eslint.config.js'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    rules: {
      // Express needs a 4-argument error handler even when `next` is unused.
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['eslint.config.js'],
    ...tseslint.configs.disableTypeChecked,
  },
);
