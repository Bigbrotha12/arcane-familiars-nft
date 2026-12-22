import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.cache/**',
      '**/build/**',
      '**/.wrangler/**',
      '**/package-lock.json',
      '**/worker-configuration.d.ts',
      'docs/**',
      '.github/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    // Node CommonJS config files (vite/tailwind/postcss) use module/require.
    files: ['**/*.{js,cjs}'],
    languageOptions: {
      globals: {
        module: 'readonly',
        require: 'readonly',
        process: 'readonly',
        __dirname: 'readonly',
      },
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  {
    // Island's Node scripts also run code inside the page through Playwright.
    files: ['island/scripts/**/*.{mjs,ts}'],
    languageOptions: {
      globals: Object.fromEntries(
        [
          ...['process', 'console', 'setTimeout', 'clearTimeout', 'performance', 'Buffer', 'URL', '__game'],
          ...['window', 'document', 'localStorage', 'location', 'requestAnimationFrame'],
        ].map((name) => [name, 'readonly'])
      ),
    },
  },
  prettier
);
