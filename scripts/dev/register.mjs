// Lets plain Node run the app's src/lib TypeScript for debugging the data pipeline:
// stubs Expo native modules and resolves extensionless relative imports to .ts files.
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const STUB = new URL('./expo-stub.mjs', import.meta.url).href;

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('expo-') || spec.startsWith('@react-native-async-storage/')) return { url: STUB, shortCircuit: true };
    if (spec.startsWith('.') && ctx.parentURL?.endsWith('.ts')) {
      const p = fileURLToPath(new URL(spec, ctx.parentURL));
      for (const c of [`${p}.ts`, `${p}.tsx`, p]) if (existsSync(c)) return { url: pathToFileURL(c).href, shortCircuit: true };
    }
    return next(spec, ctx);
  },
});
