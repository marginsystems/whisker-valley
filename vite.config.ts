import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths, so a build also runs from a subfolder, such as a game host's /b/<build>/.
  base: './',
  server: { port: 8793, host: true },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'vendor-three';
          if (id.includes('node_modules/@dimforge/rapier3d-compat')) return 'vendor-rapier';
          if (id.includes('node_modules/@mediapipe/tasks-vision')) return 'vendor-mediapipe';
          return undefined;
        },
      },
    },
  },
  optimizeDeps: { exclude: ['@dimforge/rapier3d-compat'] },
  worker: { format: 'iife' },
});
