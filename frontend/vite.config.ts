import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import svgr from 'vite-plugin-svgr';
import path from 'path';

export default defineConfig(({ mode }) => ({
  plugins: [react(), svgr()],
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  server: {
    port: 8080,
    open: true,
    allowedHosts: process.env.VITE_ALLOW_ALL_HOSTS === '1' ? true : undefined,
  },
  build: {
    outDir: 'dist',
    sourcemap: mode !== 'production',
  },
}));
