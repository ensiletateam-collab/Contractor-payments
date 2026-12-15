import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  // Make non-VITE server secrets from .env available to server functions in
  // the local Vite runtime. These keys are not exposed through import.meta.env.
  const serverEnv = loadEnv(mode, process.cwd(), "");
  for (const key of [
    "OPENAI_API_KEY",
    "OPENAI_MODEL",
    "SUPABASE_URL",
    "SUPABASE_PUBLISHABLE_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
  ]) {
    if (!process.env[key] && serverEnv[key]) process.env[key] = serverEnv[key];
  }

  return {
    nitro: {
      // Keep the local Node server output, but emit Vercel's build-output
      // format in CI so the deployment is treated as an SSR app instead of a
      // static Vite site expecting dist/.
      preset: process.env.VERCEL ? "vercel" : "node-server",
    },
    tanstackStart: {
      server: { entry: "server" },
    },
  };
});
