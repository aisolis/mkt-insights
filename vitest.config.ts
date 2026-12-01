import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { esLocal } from "./scripts/destino";

config({ path: [".env.local", ".env"], quiet: true });

/**
 * Las pruebas de integración crean y borran usuarios, publican y retiran versiones y reescriben configuración. Solo
 * deben correr contra un Supabase local. `.env.local` puede apuntar a la nube, así que si la URL no es local se quitan
 * las llaves: esas pruebas se saltan solas (`describe.skipIf`) y corren únicamente las que no tocan la base.
 * Las variables quedan vacías, no borradas, para que un `dotenv` posterior (algunas pruebas lo cargan) no las reponga.
 * Para correrlas a propósito contra otra base: PRUEBAS_PERMITIR_NUBE=1. El criterio de «local» es el de
 * scripts/destino.ts, el mismo que usan los scripts de operación.
 */
if (!esLocal(process.env.NEXT_PUBLIC_SUPABASE_URL) && process.env.PRUEBAS_PERMITIR_NUBE !== "1") {
  for (const k of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_DB_URL", "OPENROUTER_API_KEY"]) process.env[k] = "";
  console.warn("\n[pruebas] La base configurada no es local: se saltan las pruebas de integración. Usa `supabase start` y variables locales para correrlas.\n");
}

const alias = { "@": fileURLToPath(new URL("./src", import.meta.url)) };

/**
 * Dos grupos: cargas.test.ts publica y retira una versión temporal, así que cambia la "versión vigente" mientras
 * corre. Va en su propio grupo, después de todos los demás (que leen la vigente), para que no se crucen.
 */
export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      {
        resolve: { alias },
        test: { name: "general", include: ["tests/**/*.test.ts"], exclude: ["tests/cargas.test.ts"], environment: "node", sequence: { groupOrder: 0 } },
      },
      {
        resolve: { alias },
        test: { name: "publica-versiones", include: ["tests/cargas.test.ts"], environment: "node", sequence: { groupOrder: 1 } },
      },
    ],
  },
});
