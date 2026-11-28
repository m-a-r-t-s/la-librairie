// La LibrAIrie frontend - Vite config (owner: Faiz)
//
// The app only uses relative URLs (/api/..., /graphql), as agreed in docs/contracts.md section 9.
// In development, Vite forwards those paths to the API gateway, so the browser never needs CORS:
//   npm run dev                                  -> gateway at http://localhost:8080 (docker compose)
//   GATEWAY_URL=http://localhost:3000 npm run dev -> e.g. straight to the monolith
// In Docker, NGINX does the same forwarding (see nginx/default.conf.template).
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const gateway = process.env.GATEWAY_URL || 'http://localhost:8080';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: gateway, changeOrigin: true },
      '/graphql': { target: gateway, changeOrigin: true },
    },
  },
});
