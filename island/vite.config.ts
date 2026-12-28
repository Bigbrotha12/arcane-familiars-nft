import { defineConfig } from 'vitest/config';
const ITCH = process.env.VITE_EDITION === 'itch';

export default defineConfig({
  plugins: [
    {
      name: 'edition-name',
      transformIndexHtml: (html) =>
        ITCH ? html.replaceAll('Arcane Familiars: Skybound Meadow', 'Arcane Familiars: First Journey') : html,
    },
  ],
  base: './',
  server: { open: false },
  build: { target: 'es2022' },
  test: { include: ['src/**/*.test.ts'] },
});
