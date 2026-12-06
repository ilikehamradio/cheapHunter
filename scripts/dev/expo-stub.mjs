// Minimal stand-ins for Expo native modules when running src/lib in Node.
export const openDatabaseAsync = async () => ({
  execAsync: async () => {},
  getAllAsync: async () => [],
  getFirstAsync: async () => null,
  runAsync: async () => ({ changes: 0, lastInsertRowId: 0 }),
});
export class File {}
export class Directory {}
export const Paths = { document: { uri: 'file:///tmp/' }, cache: { uri: 'file:///tmp/' } };
export default {};
