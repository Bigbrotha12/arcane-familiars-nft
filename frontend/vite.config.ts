import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { defineConfig, runnerImport, type Plugin } from 'vite';
import react from '@vitejs/plugin-react-swc';
import svgr from 'vite-plugin-svgr';
import path from 'path';

const ISLAND = path.resolve(__dirname, '../island');

/**
 * `virtual:codex`: the codex pages as plain data, worked out from the game's own source.
 * The game runs here, at build time, so visitors download its numbers and not the game.
 */
function codexData(): Plugin {
  const id = 'virtual:codex';
  return {
    name: 'codex-data',
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    async load(resolved) {
      if (resolved !== `\0${id}`) return undefined;
      const entry = path.join(ISLAND, 'src/codex/build.ts');
      const { module, dependencies } = await runnerImport<typeof import('../island/src/codex/build.ts')>(entry, {
        configFile: false,
        root: ISLAND,
        logLevel: 'error',
      });
      for (const file of [entry, ...dependencies]) this.addWatchFile(file);
      return { code: `export default ${JSON.stringify(module.codex)}`, moduleType: 'js' };
    },
  };
}

const TYPES: Record<string, string> = {
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.bin': 'application/octet-stream',
};

/** On the live site the game's build puts these files under /skybound/. */
function gameFiles(): Plugin {
  const root = path.join(ISLAND, 'public');
  return {
    name: 'game-files',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/skybound', async (req, res, next) => {
        const { pathname } = new URL(req.url ?? '/', 'http://localhost');
        const file = path.join(root, path.normalize(decodeURIComponent(pathname)));
        const type = TYPES[path.extname(file)];
        const found = type && file.startsWith(root + path.sep) && (await stat(file).catch(() => null))?.isFile();
        if (!found) return next();
        res.setHeader('Content-Type', type);
        createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), svgr(), codexData(), gameFiles()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      three: path.join(ISLAND, 'node_modules/three'),
    },
  },
  server: {
    port: 8080,
    open: true,
    allowedHosts: process.env.VITE_ALLOW_ALL_HOSTS === '1' ? true : undefined,
    fs: { allow: [path.resolve(__dirname, '..')] },
  },
  build: {
    outDir: 'dist',
    sourcemap: mode !== 'production',
  },
}));
