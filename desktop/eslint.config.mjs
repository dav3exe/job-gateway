// The gateway's lint rules (../eslint.config.js), run against this app's own tsconfig and packages.
// ESLint comes from the repository root: run `npm ci` there first.
import root from '../eslint.config.js';

export default [
  { ignores: ['node_modules/', 'build/', 'app/', 'release/', 'scripts/', 'eslint.config.mjs'] },
  ...root,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
];
