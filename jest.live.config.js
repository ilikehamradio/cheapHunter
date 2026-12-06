// Live contract tests (npm run test:live): plain Node with real fetch, no React
// Native preset — jest-expo swaps in RN's fetch polyfill, which can't reach the network.
module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/__tests__/live/**/*-test.ts'],
  transform: { '^.+\\.[jt]sx?$': ['babel-jest', { presets: ['babel-preset-expo'] }] },
  transformIgnorePatterns: ['/node_modules/'],
};
