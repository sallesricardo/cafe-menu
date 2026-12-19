import type { NextConfig } from "next";

// Onde está a API FastAPI. Lido na hora do build (o proxy abaixo entra no manifesto de rotas).
const API_URL = process.env.API_URL ?? "http://localhost:8000";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // O navegador fala só com o Next (mesma origem) e o Next repassa /api/* para a API.
  // Assim o cookie de login (httpOnly, SameSite=Lax) funciona sem CORS. Ver docs/adr/0003.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/:path*` }];
  },
};

export default nextConfig;
