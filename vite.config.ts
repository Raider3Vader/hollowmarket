import { defineConfig } from 'vite';
// Relative paths, so the build works in a GitHub Pages subfolder.
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 4000 } });
