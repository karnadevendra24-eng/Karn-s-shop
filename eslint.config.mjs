import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', 'server/data/**/*', 'server/storage/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
