/**
 * Estado del dashboard en la URL (?periodo=2026-09&comparar=anio&canal=…&ruta=…&marca=…&producto=…&bloques=…).
 * La misma cadena viaja al asistente ("Preguntar al asistente") y a la exportación, así heredan los filtros.
 * `bloques` es solo de Inicio: qué secciones se ven y en qué orden. Va en la misma cadena para que las vistas
 * guardadas lo conserven; el asistente y la exportación lo ignoran.
 */
import { capital, fechaCorta, periodoLargo } from "@/lib/format";
import type { Comparacion, Filtros, Periodo, PeriodoMeta } from "@/lib/semantic/contracts";

/** Secciones de Inicio, en su orden de fábrica. El identificador viaja en la URL: no se renombra. */
export const BLOQUES_INICIO = ["indicadores", "metas", "acumulado", "serie", "canal", "rutas", "puente", "atipicas"] as const;
export type BloqueInicio = (typeof BLOQUES_INICIO)[number];
export const NOMBRE_BLOQUE: Record<BloqueInicio, string> = {
  indicadores: "Indicadores del periodo",
  metas: "Metas del mes",
  acumulado: "Acumulado del año",
  serie: "Venta neta mensual",
  canal: "Variación por canal",
  rutas: "Rutas que más contribuyen",
  puente: "Precio, volumen y mezcla",
  atipicas: "Rutas fuera de lo normal",
};

/** `bloques`: las secciones visibles de Inicio, en orden. Sin él (undefined), todas en el orden de fábrica. */
export type EstadoDashboard = { periodo: Periodo; comparar: Comparacion; filtros: Filtros; bloques?: BloqueInicio[] };
type SearchParams = Record<string, string | string[] | undefined>;

/** Parámetro de URL → clave de Filtros. "producto" es art_codigo en el contrato. */
const FILTROS_URL = [["canal", "canal"], ["ruta", "ruta"], ["marca", "marca"], ["producto", "art_codigo"]] as const;

/**
 * S1: la hoja "Ene 025-Ago 026" trae exactamente 1,000,000 filas. El resumen trimestral que envió BIA (6-nov-2026)
 * coincide al centavo desde jul-2025; ene–jun 2025 difiere en L 415 mil (0.05 %). Solo esos meses quedan marcados.
 */
export const S1_SIN_CERTIFICAR_HASTA: Periodo = { anio: 2025, mes: 6 };

const uno = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
const clave = (p: Periodo) => p.anio * 100 + p.mes;

/**
 * "indicadores,serie" → la lista sin repetidos ni nombres desconocidos. Vacía, inválida o igual a la de fábrica es
 * undefined: así la URL y las vistas guardadas solo llevan `bloques` cuando alguien cambió algo.
 */
export function leerBloques(v: string | undefined): BloqueInicio[] | undefined {
  if (!v) return undefined;
  const lista = [...new Set(v.split(",").map((x) => x.trim()))].filter((x): x is BloqueInicio => (BLOQUES_INICIO as readonly string[]).includes(x));
  if (!lista.length || (lista.length === BLOQUES_INICIO.length && lista.every((x, i) => x === BLOQUES_INICIO[i]))) return undefined;
  return lista;
}

/** Las secciones que se muestran, en orden. */
export const bloquesVisibles = (e: Pick<EstadoDashboard, "bloques">): BloqueInicio[] => e.bloques ?? [...BLOQUES_INICIO];

export function leerParams(sp: SearchParams, periodos: PeriodoMeta[]): EstadoDashboard {
  const pedido = /^(\d{4})-(\d{2})$/.exec(uno(sp.periodo) ?? "");
  const disponible = pedido && periodos.find((p) => p.anio === +pedido[1] && p.mes === +pedido[2]);
  // S7: por defecto el último mes cerrado; si no hay ninguno, el último disponible.
  const porDefecto = periodos.findLast((p) => p.cerrado) ?? periodos.at(-1);
  const elegido = disponible || porDefecto;
  const filtros: Filtros = {};
  for (const [url, campo] of FILTROS_URL) {
    const v = uno(sp[url]);
    if (v) filtros[campo] = v;
  }
  return {
    periodo: elegido ? { anio: elegido.anio, mes: elegido.mes } : { anio: new Date().getFullYear(), mes: 1 },
    comparar: uno(sp.comparar) === "anio" ? "anio" : "anterior",
    filtros,
    ...(leerBloques(uno(sp.bloques)) ? { bloques: leerBloques(uno(sp.bloques)) } : {}),
  };
}

export function periodoComparado(p: Periodo, comparar: Comparacion): Periodo {
  if (comparar === "anio") return { anio: p.anio - 1, mes: p.mes };
  return p.mes === 1 ? { anio: p.anio - 1, mes: 12 } : { anio: p.anio, mes: p.mes - 1 };
}

export function queryString(e: EstadoDashboard): string {
  const q = new URLSearchParams();
  q.set("periodo", `${e.periodo.anio}-${String(e.periodo.mes).padStart(2, "0")}`);
  if (e.comparar !== "anterior") q.set("comparar", e.comparar);
  for (const [url, campo] of FILTROS_URL) {
    const v = e.filtros[campo];
    if (v) q.set(url, v);
  }
  const bloques = leerBloques(e.bloques?.join(","));
  if (bloques) q.set("bloques", bloques.join(","));
  return q.toString();
}

/** Advertencias que acompañan las cifras (pie del dashboard y evidencia del asistente). */
export function advertencias(periodo: Periodo, comparado: Periodo, periodos: PeriodoMeta[]): string[] {
  const out: string[] = [];
  for (const p of [periodo, comparado]) {
    const meta = periodos.find((m) => m.anio === p.anio && m.mes === p.mes);
    if (!meta) out.push(`${capital(periodoLargo(p))} no tiene datos en esta versión: la comparación es contra cero.`);
    else if (!meta.cerrado) out.push(`${capital(periodoLargo(p))} parcial: ${meta.dias} días con venta, corte ${fechaCorta(meta.ultimo_dia)}.`);
  }
  // Solo los meses que la versión tiene: uno sin datos ya tiene su propio aviso.
  const sinCertificar = [periodo, comparado]
    .filter((p) => clave(p) <= clave(S1_SIN_CERTIFICAR_HASTA) && periodos.some((m) => m.anio === p.anio && m.mes === p.mes))
    .map((p, i) => (i === 0 ? capital(periodoLargo(p)) : periodoLargo(p)));
  if (sinCertificar.length)
    out.push(`${sinCertificar.join(" y ")} sin certificar, con diferencias menores contra el resumen trimestral que envió BIA: ene–jun 2025 suma L 415 mil más ahí (0.05 %) (S1).`);
  return [...new Set(out)];
}
