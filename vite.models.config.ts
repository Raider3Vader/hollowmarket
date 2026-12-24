import { defineConfig } from 'vite';
// The character comparison page, built apart from the game.
export default defineConfig({ root: 'models', publicDir: '../public', base: './', build: { outDir: '../dist-models', emptyOutDir: true, chunkSizeWarningLimit: 6000 } });
