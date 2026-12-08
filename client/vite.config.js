import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

// Where a PRODUCTION build points when API_URL is not set (the hosted site). A dev server never falls back to it: `npm run dev` without a .env talks to a
// server on this computer, so trying the app locally can never write into the live database.
const PRODUCTION_API = "https://mydailyos-268d.onrender.com";
const LOCAL_API = "http://localhost:5001";

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), "");

  return {
    plugins: [react()],
    // Only VITE_* variables are exposed to the browser bundle. (It used to also expose every API_* variable; API_URL, the one that is needed,
    // is passed explicitly below, so nothing else with that prefix can leak into the shipped JavaScript.)
    envPrefix: ["VITE_"],
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      "import.meta.env.API_URL": JSON.stringify(
        env.API_URL || (command === "serve" ? LOCAL_API : PRODUCTION_API)
      ),
    },
  };
});
