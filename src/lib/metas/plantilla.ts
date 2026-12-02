/**
 * Plantilla de metas de venta (G13): leer el archivo que llena BIA y generar la plantilla vacía. Sin dependencias de
 * servidor (se prueba solo). Guardar y comparar lo hace la base (ventas.guardar_metas, ventas.metas_cumplimiento).
 */
import { normalizarEncabezado } from "@/lib/cargas/columnas";
import { mesDe, numeroControl, texto, valor } from "@/lib/cargas/control-bi";

export type NivelMeta = "canal" | "marca";
export type FilaMeta = { anio: number; mes: number; canal: string | null; marca: string | null; venta_neta: number; kg: number | null };
export type LecturaMetas = { filas: FilaMeta[]; nivel: NivelMeta[]; conKg: boolean; meses: { anio: number; mes: number }[] } | { error: string };

export const MAX_FILAS_METAS = 5000;
/** Las server actions aceptan hasta 1 MB por pedido; un año de metas por canal y marca pesa unos pocos KB. */
export const MAX_BYTES_METAS = 900 * 1024;

type Campo = "anio" | "mes" | NivelMeta | "venta_neta" | "kg";
/** Nombres de columna que se aceptan (ya normalizados: sin tildes, minúsculas, signos como espacios). */
const ALIAS: Record<Campo, string[]> = {
  anio: ["ano", "anio", "year"],
  mes: ["mes", "mes nom", "mes num", "mes numero", "month"],
  canal: ["canal", "canal bia"],
  marca: ["marca"],
  venta_neta: ["meta venta neta", "meta venta", "meta de venta", "meta de venta neta", "meta", "meta l", "meta lempiras", "presupuesto", "presupuesto venta neta", "venta neta"],
  kg: ["meta kg", "meta de kg", "meta kilos", "meta volumen", "presupuesto kg", "kg", "kilos"],
};
export const ENCABEZADOS_METAS = ["Año", "Mes", "Canal", "Marca", "Meta Venta Neta", "Meta Kg"] as const;
export const COLUMNAS_METAS = "Año · Mes · Canal (opcional) · Marca (opcional) · Meta Venta Neta · Meta Kg (opcional)";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/**
 * Lee la tabla de metas (filas de celdas). Busca los encabezados en las primeras 20 filas. Reglas:
 *   · Una fila sin meta de venta ni de kg se salta (la plantilla trae filas por llenar); con kg y sin venta es error.
 *   · Canal y marca son opcionales por columna, no por fila: si una fila trae canal, todas las que traen meta lo traen.
 *   · Una sola fila por mes, canal y marca. Las filas «Total» se ignoran. Nada se corrige: lo que no se entiende es un
 *     error con su número de fila.
 */
export function leerMetas(tabla: unknown[][]): LecturaMetas {
  const campos = Object.keys(ALIAS) as Campo[];
  let cab = -1;
  let idx: Partial<Record<Campo, number>> = {};
  for (let r = 0; r < Math.min(tabla.length, 20) && cab < 0; r++) {
    const nombres = (tabla[r] ?? []).map((c) => normalizarEncabezado(texto(c)));
    const encontrados: typeof idx = {};
    for (const campo of campos) {
      const i = nombres.findIndex((n) => ALIAS[campo].includes(n));
      if (i >= 0) encontrados[campo] = i;
    }
    if (encontrados.anio !== undefined && encontrados.mes !== undefined && encontrados.venta_neta !== undefined) { cab = r; idx = encontrados; }
  }
  if (cab < 0) return { error: `No se encontraron las columnas de la plantilla. Se esperan: ${COLUMNAS_METAS}.` };

  type Cruda = FilaMeta & { n: number };
  const crudas: Cruda[] = [];
  for (let r = cab + 1; r < tabla.length; r++) {
    const fila = tabla[r] ?? [];
    const celda = (c: Campo) => (idx[c] === undefined ? undefined : fila[idx[c]!]);
    if (fila.every((c) => texto(c) === "")) continue;
    if (fila.some((c) => /^(gran )?total/i.test(texto(c)))) continue;
    const n = r + 1;
    const venta = numeroControl(celda("venta_neta")), kg = idx.kg === undefined ? null : numeroControl(celda("kg"));
    if (Number.isNaN(venta)) return { error: `Fila ${n}: la meta de venta no es un número (usa punto decimal, p. ej. 1234567.50).` };
    if (Number.isNaN(kg)) return { error: `Fila ${n}: la meta de kg no es un número (usa punto decimal, p. ej. 1234.5).` };
    if (venta === null && kg === null) continue; // fila de la plantilla sin llenar
    if (venta === null) return { error: `Fila ${n}: trae meta de kg pero falta la meta de venta.` };
    if (venta < 0 || (kg ?? 0) < 0) return { error: `Fila ${n}: las metas no pueden ser negativas.` };
    const anioTxt = texto(valor(celda("anio")));
    const anio = Number(anioTxt);
    if (!/^\d{4}$/.test(anioTxt) || anio < 2000 || anio > 2100) return { error: `Fila ${n}: año inválido «${anioTxt}».` };
    const mes = mesDe(celda("mes"));
    if (!mes) return { error: `Fila ${n}: mes inválido «${texto(valor(celda("mes")))}» (número 1–12 o nombre del mes).` };
    crudas.push({ n, anio, mes, canal: texto(valor(celda("canal"))) || null, marca: texto(valor(celda("marca"))) || null, venta_neta: venta, kg });
    if (crudas.length > MAX_FILAS_METAS) return { error: `La plantilla pasa de ${MAX_FILAS_METAS.toLocaleString("es-HN")} filas: las metas van por mes, canal y marca, no por producto ni por cliente.` };
  }
  if (!crudas.length) return { error: "La plantilla no trae ninguna meta: llena la columna «Meta Venta Neta»." };

  // El nivel sale de las columnas que alguien llenó; una columna a medias es un error (mezclaría metas de distinto nivel).
  const nivel = (["canal", "marca"] as const).filter((d) => crudas.some((f) => f[d]));
  for (const d of nivel) {
    const falta = crudas.find((f) => !f[d]);
    if (falta) return { error: `Fila ${falta.n}: falta ${d === "canal" ? "el canal" : "la marca"}. Si unas filas lo traen, todas deben traerlo.` };
  }
  const claves = new Set<string>();
  for (const f of crudas) {
    const clave = [f.anio, f.mes, normalizarEncabezado(f.canal ?? ""), normalizarEncabezado(f.marca ?? "")].join("|");
    if (claves.has(clave)) return { error: `Fila ${f.n}: ${[MESES[f.mes - 1], f.anio, f.canal, f.marca].filter(Boolean).join(" ")} aparece dos veces; va una sola meta por mes${nivel.length ? `, ${nivel.join(" y ")}` : ""}.` };
    claves.add(clave);
  }
  const conKg = crudas.some((f) => f.kg !== null);
  const meses = [...new Map(crudas.map((f) => [f.anio * 100 + f.mes, { anio: f.anio, mes: f.mes }])).entries()].sort((a, b) => a[0] - b[0]).map(([, m]) => m);
  return { filas: crudas.map(({ anio, mes, canal, marca, venta_neta, kg }) => ({ anio, mes, canal, marca, venta_neta, kg })), nivel: [...nivel], conKg, meses };
}

/**
 * Plantilla vacía en CSV: una fila por mes del año y por canal (los de la versión vigente), con marca y metas por
 * llenar. Quien quiera una meta total por mes borra la columna Canal o la deja vacía en todas las filas.
 */
export function plantillaCsv(anio: number, canales: string[], celda: (v: string) => string = (v) => v): string {
  const filas: string[][] = [];
  for (let mes = 1; mes <= 12; mes++) {
    for (const canal of canales.length ? canales : [""]) filas.push([String(anio), String(mes), canal, "", "", ""]);
  }
  return [ENCABEZADOS_METAS as readonly string[], ...filas].map((f) => f.map(celda).join(",")).join("\r\n");
}

/** «por canal y marca», «total por mes». */
export const textoNivel = (nivel: readonly NivelMeta[]) => (nivel.length ? `por ${nivel.join(" y ")}` : "total por mes");
