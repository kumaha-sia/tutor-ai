import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// Dev server: port bebas (Vite mencari port kosong bila 5173 terpakai).
// Proxy /v1 opsional: set VITE_API_BASE=http://localhost:8080 di .env.local
// agar request same-origin /v1/... diteruskan ke backend Go saat dev,
// tanpa CORS. Di produksi hasil `vite build` adalah file statis murni;
// API base produksi selalu same-origin; override ?api= hanya di dev
// (import.meta.env.DEV, target localhost) — lihat src/infrastructure/api/apiBase.ts.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  const proxyTarget = env.VITE_API_BASE?.trim();
  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: false,
      ...(proxyTarget
        ? { proxy: { "/v1": { target: proxyTarget, changeOrigin: true } } }
        : {}),
    },
    preview: { port: 4173, strictPort: false },
  };
});
