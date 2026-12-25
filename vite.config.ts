import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
  // Local git worktrees under .claude/ hold other checkouts of this repo; never test them here.
  test: { environment: 'node', exclude: [...configDefaults.exclude, '.claude/**'] },
});
