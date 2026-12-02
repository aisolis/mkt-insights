import "server-only";
import { createHash } from "node:crypto";
import { tablaCsv } from "@/lib/cargas/control-bi";
import { tablasXlsx } from "@/lib/cargas/control-servidor";
import { mesCorto } from "@/lib/format";
import { createServiceClient } from "@/lib/supabase/server";
import { leerMetas, MAX_BYTES_METAS, MAX_FILAS_METAS, textoNivel, type LecturaMetas, type NivelMeta } from "./plantilla";

const MAX_FILA = MAX_FILAS_METAS + 50;

/** La primera hoja del libro que se lee como plantilla de metas. */
async function leerXlsx(bytes: Buffer): Promise<LecturaMetas> {
  const libro = await tablasXlsx(bytes, MAX_FILA);
  if ("error" in libro) return { error: "El archivo es demasiado grande para una plantilla de metas: van por mes, canal y marca, no por producto ni por cliente." };
  let primera: LecturaMetas | null = null;
  for (const tabla of libro.tablas) {
    const l = leerMetas(tabla);
    if (!("error" in l)) return l;
    primera ??= l;
  }
  return primera ?? { error: "El libro no tiene hojas." };
}

/** «ene–dic 2026», «sep 2026», «nov 2026–feb 2027». */
function tramo(meses: { anio: number; mes: number }[]): string {
  const a = meses[0], b = meses.at(-1)!;
  if (a.anio === b.anio) return a.mes === b.mes ? `${mesCorto(a.mes)} ${a.anio}` : `${mesCorto(a.mes)}–${mesCorto(b.mes)} ${a.anio}`;
  return `${mesCorto(a.mes)} ${a.anio}–${mesCorto(b.mes)} ${b.anio}`;
}

/**
 * Guarda una plantilla de metas. Quien llama ya comprobó el rol (admin o aprobador). La meta vigente de cada mes que
 * trae el archivo pasa a ser la de esta subida; los meses que no trae quedan como estaban.
 */
export async function subirMetas(archivo: File, nota: string | null, usuario: string): Promise<{ error?: string; ok?: string }> {
  const ext = archivo.name.toLowerCase().match(/\.(xlsx|csv)$/)?.[1];
  if (!ext) return { error: "La plantilla debe ser .xlsx o .csv." };
  if (archivo.size > MAX_BYTES_METAS) return { error: "La plantilla pasa de 900 KB: las metas van por mes, canal y marca, no por producto ni por cliente." };
  const bytes = Buffer.from(await archivo.arrayBuffer());
  let lectura: LecturaMetas;
  try {
    lectura = ext === "xlsx" ? await leerXlsx(bytes) : leerMetas(tablaCsv(bytes.toString("utf8")).slice(0, MAX_FILA));
  } catch {
    return { error: "No se pudo leer el archivo. ¿Es un Excel o CSV válido?" };
  }
  if ("error" in lectura) return { error: lectura.error };

  const g = await createServiceClient().schema("ventas").rpc("guardar_metas", {
    p_usuario: usuario, p_filas: lectura.filas,
    p_meta: { nombre_archivo: archivo.name, sha256: createHash("sha256").update(bytes).digest("hex"), nivel: lectura.nivel, con_kg: lectura.conKg, nota },
  });
  if (g.error) return { error: g.error.message.charAt(0).toUpperCase() + g.error.message.slice(1) + "." };
  const n = lectura.filas.length;
  return { ok: `Metas guardadas: ${n.toLocaleString("es-HN")} ${n === 1 ? "meta" : "metas"} ${textoNivel(lectura.nivel)}, ${tramo(lectura.meses)}.` };
}

export type SubidaMetas = { id: number; nombre_archivo: string; nivel: NivelMeta[]; con_kg: boolean; filas: number; nota: string | null; creado_en: string; quien: string | null };

/** Últimas subidas de metas con el nombre de quien las subió (solo para gestores: lo verifica la página). */
export async function subidasDeMetas(limite = 10): Promise<SubidaMetas[]> {
  const svc = createServiceClient();
  const { data, error } = await svc.schema("ventas").from("meta_carga")
    .select("id, nombre_archivo, nivel, con_kg, filas, nota, creado_en, subido_por").order("id", { ascending: false }).limit(limite);
  if (error) throw new Error(`meta_carga: ${error.message}`);
  const ids = [...new Set(data.map((d) => d.subido_por as string | null).filter((x): x is string => !!x))];
  const nombres = new Map<string, string>();
  if (ids.length) {
    const p = await svc.from("perfil").select("user_id, nombre").in("user_id", ids);
    for (const f of p.data ?? []) nombres.set(f.user_id as string, f.nombre as string);
  }
  return data.map((d) => ({
    id: d.id as number, nombre_archivo: d.nombre_archivo as string, nivel: d.nivel as NivelMeta[], con_kg: d.con_kg as boolean, filas: d.filas as number,
    nota: d.nota as string | null, creado_en: d.creado_en as string, quien: d.subido_por ? nombres.get(d.subido_por as string) ?? null : null,
  }));
}
