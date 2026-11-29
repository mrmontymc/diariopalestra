import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, '.'),
    },
  },
  test: {
    environment: 'node',
    setupFiles: ['./src/tests/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    isolate: true,
    clearMocks: true,
    restoreMocks: true,
    reporters: ['default'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      reportsDirectory: './coverage',
      include: [
        'src/data/progressionPrograms.ts',
        'src/utils/progression.ts',
        'src/utils/bodyweight.ts',
        'src/utils/calorieCalculator.ts',
        'src/utils/storagePersistence.ts',
        'src/utils/backupService.ts',
        'src/utils/restTimerEngine.ts',
        'src/utils/heartRateZones.ts',
        'src/utils/bleLifecycle.ts',
      ],
    },
  },
});
