import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Logic without a screen (live state, selectors, latency). No DOM environment needed.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
