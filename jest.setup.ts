// Shared Jest setup: mocks for native modules that have no JS fallback.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
