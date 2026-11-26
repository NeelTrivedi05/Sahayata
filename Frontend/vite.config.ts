import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const API = 'http://localhost:8000';

// In development the Vite server proxies the API, WebSocket and photos, so the browser
// sees one origin (as in production, where FastAPI serves the built app).
export default defineConfig({
  plugins: [tailwindcss(), react()],
  resolve: { alias: { '@': '/src' } },
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': API,
      '/media': API,
      '/ws': { target: API.replace('http', 'ws'), ws: true },
    },
  },
});
