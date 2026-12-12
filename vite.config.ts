import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  // Make non-VITE server secrets from .env available to server functions in
  // the local Vite runtime. These keys are not exposed through import.meta.env.
  const serverEnv = loadEnv(mode, process.cwd(), "");
  for (const key of ["OPENAI_API_KEY", "OPENAI_MODEL"]) {
    if (!process.env[key] && serverEnv[key]) process.env[key] = serverEnv[key];
  }

  return {
    nitro: {
      preset: "node-server",
    },
    tanstackStart: {
      server: { entry: "server" },
    },
  };
});
