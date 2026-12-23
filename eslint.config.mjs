import hmppsConfig from '@ministryofjustice/eslint-config-hmpps'

/**
 * `eslint-plugin-import` is overridden with its fork `eslint-plugin-import-x` in package.json because the original
 * does not work with minimatch 11. The fork registers itself as `import-x`, so restore the `import` names that the
 * shared HMPPS config uses.
 */
const useImportNamespace = config => {
  const { 'import-x': importPlugin, ...plugins } = config.plugins ?? {}
  if (!importPlugin) return config

  const rename = entries =>
    Object.fromEntries(
      Object.entries(entries ?? {}).map(([key, value]) => [key.replace(/^import-x\//, 'import/'), value]),
    )
  const settings = Object.fromEntries(
    Object.entries(config.settings ?? {}).map(([key, value]) => [key.replace(/^import\//, 'import-x/'), value]),
  )

  return { ...config, plugins: { ...plugins, import: importPlugin }, rules: rename(config.rules), settings }
}

export default [
  ...hmppsConfig({
    extraIgnorePaths: [
      'public',
      'assets',
      'cypress.json',
      'reporter-config.json',
      'e2e-tests/playwright-report',
      'esbuild-configs',
    ],
  }).map(useImportNamespace),
  {
    name: 'import-x-overrides',
    // the fork's recommended config lowers this to a warning
    rules: { 'import/no-self-import': 'error' },
  },
  {
    name: 'CAS2v2-specific rules',
    files: ['**/*.ts'],
    ignores: ['**/*.js'],
    rules: {
      'import/prefer-default-export': 'off',
      'max-classes-per-file': 'off',
      '@typescript-eslint/no-empty-interface': 'off',
      '@typescript-eslint/no-unused-vars': [
        1,
        {
          argsIgnorePattern: 'res|next|^err|_',
          ignoreRestSiblings: true,
          caughtErrors: 'none',
        },
      ],
      'no-param-reassign': ['error', { props: false }],
      'no-underscore-dangle': [2, { allowAfterThis: true }],
      'no-empty-function': ['error', { allow: ['constructors'] }],
    },
  },
]
