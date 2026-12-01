/**
 * Guarda de destino para los scripts de operación. `.env.local` puede apuntar a la nube (producción): antes de escribir,
 * un script llama a `confirmarDestino`. Si la base no es local, muestra el host (nunca llaves) y lo que va a hacer, y
 * exige confirmación explícita con la bandera `--nube` o `CONFIRMAR_NUBE=1`; si falta, termina con código 1.
 * Sin preguntas interactivas: los scripts también corren sin terminal.
 * `esLocal` es el mismo criterio que usa `vitest.config.ts` para saltarse las pruebas de integración.
 */

/** Base local: 127.0.0.1, localhost o [::1], con o sin puerto. Sin URL cuenta como local (no hay a dónde escribir). */
export function esLocal(url: string | undefined): boolean {
  const destino = url?.trim();
  return !destino || /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/.test(destino);
}

export type Destino = { local: true } | { local: false; host: string; confirmado: boolean };

/** Decisión pura: a dónde apunta la URL y si quien corre el script confirmó la nube. */
export function decidirDestino(url: string | undefined, args: readonly string[], env: Record<string, string | undefined>): Destino {
  if (esLocal(url)) return { local: true };
  let host: string;
  try {
    host = new URL(url!.trim()).host;
  } catch {
    host = "(URL no válida)";
  }
  return { local: false, host, confirmado: args.includes("--nube") || env.CONFIRMAR_NUBE === "1" };
}

/**
 * Llamar antes de la primera escritura. `accion` dice en pocas palabras qué hará el script.
 * Con `soloLee` no exige confirmación: solo informa el destino.
 */
export function confirmarDestino(accion: string, { soloLee = false } = {}) {
  const d = decidirDestino(process.env.NEXT_PUBLIC_SUPABASE_URL, process.argv.slice(2), process.env);
  if (d.local) return;
  if (soloLee) {
    console.log(`Destino: ${d.host} (NO es local; solo lectura) · ${accion}`);
    return;
  }
  if (!d.confirmado) {
    console.error(`La base configurada NO es local: ${d.host}`);
    console.error(`Este script va a: ${accion}.`);
    console.error("Si de verdad es contra la nube, vuelve a correrlo con --nube (o CONFIRMAR_NUBE=1). No se hizo ningún cambio.");
    process.exit(1);
  }
  console.log(`Destino: ${d.host} (nube, confirmado) · ${accion}`);
}
