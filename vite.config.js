import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { createApi } from './server/api.js';

// Banco JSON local (data/db.json) servido pelo próprio Vite em /api
const api = createApi(fileURLToPath(new URL('./data', import.meta.url)));
const bancoLocal = {
  name: 'banco-json-local',
  configureServer(s) { s.middlewares.use(api); },
  configurePreviewServer(s) { s.middlewares.use(api); },
};

export default defineConfig({
  plugins: [bancoLocal],
  server: { port: 5173, watch: { ignored: ['**/data/**'] } },
});
