import tsParser from '@typescript-eslint/parser';
import tsPlugin from '@typescript-eslint/eslint-plugin';

export default [
  { ignores: ['dist/**', 'node_modules/**', 'supabase/functions/**'] },
  {
    files: [
      'apps/dashboard/src/**/*.{ts,tsx}',
      'src/**/*.ts',
      'mock/**/*.ts',
      'tests/**/*.ts',
      'supabase/functions/_shared/**/*.ts',
    ],
    languageOptions: {
      parser: tsParser,
      parserOptions: { ecmaFeatures: { jsx: true }, sourceType: 'module' },
    },
    plugins: { '@typescript-eslint': tsPlugin },
    rules: { ...tsPlugin.configs.recommended.rules, '@typescript-eslint/no-explicit-any': 'error' },
  },
];
