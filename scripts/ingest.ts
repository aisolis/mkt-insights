/**
 * Ingesta desde disco del XLSX del cubo → ventas.hecho. Para archivos grandes (la exportación completa de 128 MB)
 * que no pasan por la app; los archivos del mes se suben desde "Cargas y versiones".
 * Uso: npx tsx scripts/ingest.ts [ruta.xlsx]   (después: publicar desde la app o con scripts/publicar.ts)
 *      npx tsx scripts/ingest.ts --cerrar <carga_id>   (reanuda el cierre de una carga cuyas filas ya están cargadas)
 * El cierre va mes por mes: con el histórico completo, cerrarlo de una vez tarda más de lo que admite una llamada.
 * Si el cierre se interrumpe, las filas no se borran: la carga queda «procesando» y se reanuda con --cerrar.
 * Requiere SUPABASE_SERVICE_ROLE_KEY. La lógica es la misma de la app (src/lib/cargas/ingesta.ts).
 * Si NEXT_PUBLIC_SUPABASE_URL no es local, no escribe nada sin --nube (o CONFIRMAR_NUBE=1): ver scripts/destino.ts.
 *      npx tsx scripts/ingest.ts [ruta.xlsx] --nube   (contra la nube)
 */
import { config } from "dotenv";
config({ path: [".env.local", ".env"], quiet: true });
import { createHash } from "node:crypto";
import { createReadStream, statSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { cerrarCarga, cerrarPorMeses, fallarCarga, ingerirXlsx } from "../src/lib/cargas/ingesta";
import { confirmarDestino } from "./destino";

const args = process.argv.slice(2).filter((a) => a !== "--nube");
const REANUDAR = args[0] === "--cerrar" ? args[1] : null;
const XLSX = args[0] ?? process.env.XLSX_PATH!;
confirmarDestino(args[0] === "--cerrar" ? `reanudar el cierre de la carga ${REANUDAR ?? "(falta carga_id)"} en ventas` : `cargar ${XLSX} en ventas.carga y ventas.hecho`);
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

function sha256(path: string) {
  return new Promise<string>((res, rej) => {
    const h = createHash("sha256");
    createReadStream(path).on("data", (d) => h.update(d)).on("end", () => res(h.digest("hex"))).on("error", rej);
  });
}

const avance = (hecho: number, total: number, mes: string) => console.log(`cerrado ${mes} (${hecho} de ${total})`);

/** Reanuda el cierre de una carga del script que se quedó «procesando» con sus filas ya cargadas. */
async function reanudar(id: string) {
  const { data: carga, error } = await sb.schema("ventas").from("carga").select("id, estado, nombre_archivo, ruta_archivo, filas_cargadas").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!carga) throw new Error(`la carga ${id} no existe`);
  if (carga.ruta_archivo) throw new Error("esa carga se subió desde la app: se reintenta desde «Cargas y versiones», no con este script");
  if (carga.estado !== "procesando") throw new Error(`la carga está «${carga.estado}»: solo se reanuda una que quedó «procesando»`);
  await cerrarPorMeses(sb, id, avance);
  console.log({ carga: id, archivo: carga.nombre_archivo, filas: carga.filas_cargadas, estado: "validada" });
}

async function main() {
  if (args[0] === "--cerrar") {
    if (!REANUDAR) throw new Error("Uso: npx tsx scripts/ingest.ts --cerrar <carga_id>");
    return reanudar(REANUDAR);
  }
  const hash = await sha256(XLSX);
  const bytes = statSync(XLSX).size;
  console.log("archivo", XLSX, bytes, "bytes", hash);

  const { data: existente } = await sb.schema("ventas").from("carga").select("id,estado").eq("sha256", hash).neq("estado", "con_errores").maybeSingle();
  if (existente) { console.log("ya cargado:", existente); return; } // idempotencia por hash (AT07)

  const { data: carga, error } = await sb.schema("ventas").from("carga")
    .insert({ nombre_archivo: XLSX.split(/[\\/]/).pop(), sha256: hash, bytes, estado: "procesando" }).select().single();
  if (error) throw error;
  let c;
  try {
    c = await ingerirXlsx(sb, carga.id, XLSX, (n) => { if (n % 50000 === 0) console.log("cargadas", n); });
  } catch (e) {
    await fallarCarga(sb, carga.id, e instanceof Error ? e.message : String(e));
    throw e;
  }
  try {
    await cerrarCarga(sb, carga.id, c, undefined, avance);
  } catch (e) {
    // Las filas ya están cargadas: no se borran. La carga queda «procesando» y el cierre se reanuda donde quedó.
    await sb.schema("ventas").from("carga").update({ etapa: "cierre interrumpido: reanudar con scripts/ingest.ts --cerrar" }).eq("id", carga.id);
    console.error(`El cierre se interrumpió. Las filas quedaron cargadas; reanúdalo con: npx tsx scripts/ingest.ts --cerrar ${carga.id}`);
    throw e;
  }
  console.log({ carga: carga.id, ...c });
  console.log("Control de la exportación completa (analisis/perfil.json): 1073421 cargadas · 5744 duplicados · 153 discrepancias · 23994 seriales");
}

main().catch((e) => { console.error(e); process.exit(1); });
