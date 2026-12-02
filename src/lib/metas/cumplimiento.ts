/**
 * Metas contra lo vendido (G13): contrato de ventas.metas_cumplimiento y el cálculo de cumplimiento que muestra la
 * pantalla. Sin servidor: se prueba en tests/metas.test.ts. No es pronóstico: compara metas dadas por BIA con venta ya
 * facturada.
 */
import { z } from "zod";

const Fila = z.object({
  canal: z.string().nullable(), marca: z.string().nullable(),
  /** null: ahí se vendió y no hay meta. */
  meta: z.number().nullable(), meta_kg: z.number().nullable(),
  real: z.number(), real_kg: z.number(),
});
export type FilaMetaReal = z.infer<typeof Fila>;

export const MetasCumplimiento = z.discriminatedUnion("disponible", [
  z.object({
    disponible: z.literal(false),
    /** sin_meta: el mes no tiene metas cargadas. ambito: el ámbito de datos de la persona no se puede aplicar a las metas. */
    motivo: z.enum(["sin_meta", "ambito"]),
    meses_meta: z.array(z.number().int()),
  }),
  z.object({
    disponible: z.literal(true),
    nivel: z.array(z.enum(["canal", "marca"])),
    con_kg: z.boolean(),
    carga: z.object({ id: z.number().int(), nombre_archivo: z.string(), creado_en: z.string() }),
    mes: z.array(Fila),
    acumulado: z.array(Fila),
    /** Meses del año con meta vigente. */
    meses_meta: z.array(z.number().int()),
    /** Meses que suma el acumulado: con meta y con datos en la versión, hasta el mes pedido. */
    meses_acumulado: z.array(z.number().int()),
    /** Meses hasta el pedido que tienen meta pero la versión no trae. */
    meses_sin_venta: z.array(z.number().int()),
  }),
]);
export type MetasCumplimiento = z.infer<typeof MetasCumplimiento>;

/** Desde qué cumplimiento una meta se considera «cerca» (por debajo es «abajo»; 100 % o más, «cumplida»). */
export const UMBRAL_CERCA = 90;
export type EstadoMeta = "cumplida" | "cerca" | "abajo" | "sin_meta";
export const TEXTO_ESTADO: Record<EstadoMeta, string> = { cumplida: "Cumplida", cerca: "Cerca", abajo: "Por debajo", sin_meta: "Sin meta" };

export function estadoMeta(pct: number | null): EstadoMeta {
  if (pct === null) return "sin_meta";
  return pct >= 100 ? "cumplida" : pct >= UMBRAL_CERCA ? "cerca" : "abajo";
}

export type Cumplimiento = {
  meta: number | null; real: number;
  /** real / meta en %; null sin meta o con meta 0. */
  pct: number | null;
  /** real − meta: negativo = falta. null sin meta. */
  diferencia: number | null;
  estado: EstadoMeta;
};
export type FilaCumplimiento = Cumplimiento & { canal: string | null; marca: string | null; kg: Cumplimiento | null };

const cumplimiento = (meta: number | null, real: number): Cumplimiento => {
  const pct = meta !== null && meta > 0 ? (real / meta) * 100 : null;
  return { meta, real, pct, diferencia: meta === null ? null : real - meta, estado: estadoMeta(pct) };
};

export type Tramo = {
  filas: FilaCumplimiento[];
  /** Solo lo que tiene meta: se compara igual con igual. */
  total: Cumplimiento;
  totalKg: Cumplimiento | null;
  /** Venta en renglones sin meta (no entra en el total). */
  realSinMeta: number;
  /** Metas en renglones sin venta. */
  metasSinVenta: number;
};

/**
 * Cumplimiento de un tramo (el mes o el acumulado), opcionalmente de un solo canal o marca. El total compara la venta
 * de los renglones que tienen meta contra esas metas; lo vendido donde no hay meta se informa aparte.
 */
export function armarTramo(filas: FilaMetaReal[], conKg: boolean, filtro: { canal?: string; marca?: string } = {}): Tramo {
  const mias = filas.filter((f) => (!filtro.canal || f.canal === filtro.canal) && (!filtro.marca || f.marca === filtro.marca));
  const conMeta = mias.filter((f) => f.meta !== null);
  const suma = (xs: FilaMetaReal[], c: (f: FilaMetaReal) => number | null) => xs.reduce((s, f) => s + (c(f) ?? 0), 0);
  const hayKg = conKg && conMeta.some((f) => f.meta_kg !== null);
  return {
    filas: mias.map((f) => ({
      canal: f.canal, marca: f.marca, ...cumplimiento(f.meta, f.real),
      kg: conKg && f.meta_kg !== null ? cumplimiento(f.meta_kg, f.real_kg) : null,
    })),
    total: cumplimiento(conMeta.length ? suma(conMeta, (f) => f.meta) : null, suma(conMeta, (f) => f.real)),
    totalKg: hayKg ? cumplimiento(suma(conMeta, (f) => f.meta_kg), suma(conMeta.filter((f) => f.meta_kg !== null), (f) => f.real_kg)) : null,
    realSinMeta: suma(mias.filter((f) => f.meta === null), (f) => f.real),
    metasSinVenta: conMeta.filter((f) => f.real === 0 && (f.meta ?? 0) > 0).length,
  };
}

/** «92.4 %»; «—» sin meta. */
export const textoCumplimiento = (pct: number | null) => (pct === null ? "—" : `${pct.toFixed(1)} %`);

/** Valores distintos de una dimensión entre las filas con meta, para los filtros de la pantalla. */
export function opcionesMeta(filas: FilaMetaReal[], dim: "canal" | "marca"): string[] {
  return [...new Set(filas.filter((f) => f.meta !== null).map((f) => f[dim]).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, "es"));
}

/** Lo que Inicio muestra de las metas con los filtros del dashboard. */
export type MetasInicio =
  /** Sin metas del mes, o el ámbito de la persona no admite compararlas: la sección no aparece. */
  | { tipo: "oculto" }
  /** Hay metas, pero no a un nivel que admita los filtros puestos. */
  | { tipo: "sin_comparar"; motivo: string }
  | { tipo: "ok"; mes: Tramo; acumulado: Tramo; filtro: { canal?: string; marca?: string }; mesesAcumulado: number[] };

const igual = (a: string) => a.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Metas para Inicio. Las metas van al nivel en que BIA las cargó (total, canal, marca o canal y marca): un filtro del
 * dashboard solo se puede aplicar si las metas traen esa dimensión; con ruta, producto o empresa no hay meta comparable
 * y se dice, en vez de mostrar el total contra una venta filtrada.
 */
export function metasInicio(m: MetasCumplimiento, filtros: { canal?: string; marca?: string; ruta?: string; art_codigo?: string; empresa?: string }): MetasInicio {
  if (!m.disponible) return { tipo: "oculto" };
  const nivel = m.nivel.length ? `por ${m.nivel.join(" y ")}` : "en un total por mes";
  const fuera = [
    filtros.ruta && "ruta", filtros.art_codigo && "producto", filtros.empresa && "empresa",
    filtros.canal && !m.nivel.includes("canal") && "canal", filtros.marca && !m.nivel.includes("marca") && "marca",
  ].filter((x): x is string => !!x);
  if (fuera.length) return { tipo: "sin_comparar", motivo: `Las metas están cargadas ${nivel}: con el filtro de ${fuera.join(" y ")} no hay una meta comparable.` };
  // El nombre del filtro viene del catálogo de la versión; el de la fila, de la venta o de la plantilla: se emparejan sin tildes ni mayúsculas.
  const nombre = (dim: "canal" | "marca") => {
    const pedido = filtros[dim];
    if (!pedido) return undefined;
    return [...m.mes, ...m.acumulado].find((f) => f[dim] !== null && igual(f[dim]!) === igual(pedido))?.[dim] ?? pedido;
  };
  const filtro = { canal: nombre("canal"), marca: nombre("marca") };
  return { tipo: "ok", mes: armarTramo(m.mes, m.con_kg, filtro), acumulado: armarTramo(m.acumulado, m.con_kg, filtro), filtro, mesesAcumulado: m.meses_acumulado };
}

/** Lo que el resumen del mes dice de las metas: los dos totales y, si las metas van por canal o marca, cuántas se cumplieron. */
export type MetasResumen = {
  mes: Cumplimiento; acumulado: Cumplimiento; mesesAcumulado: number[];
  /** «canal», «marca» o «canal y marca»; null si la meta es un total por mes. */
  nivel: string | null;
  /** Renglones con meta del mes y cuántos la cumplieron (0 y 0 con meta total). */
  conMeta: number; cumplidas: number;
  /** Hasta tres renglones con meta que quedaron más lejos de cumplirla, del más lejano al menos. */
  rezagadas: { nombre: string; pct: number }[];
  /** Venta del mes donde no hay meta (no entra en el cumplimiento). */
  realSinMeta: number;
  frase: string;
};

/**
 * Metas para el resumen del mes, sin filtros. null si el mes no tiene metas (o el ámbito de quien consulta no las
 * admite): el resumen sale igual, sin ese bloque. `dinero` da formato a los lempiras (lo pasa quien llama para no atar
 * este módulo al formato de pantalla).
 */
export function metasResumen(m: MetasCumplimiento, nombreMes: string, dinero: (v: number) => string): MetasResumen | null {
  if (!m.disponible) return null;
  const mes = armarTramo(m.mes, m.con_kg), acumulado = armarTramo(m.acumulado, m.con_kg);
  if (mes.total.meta === null) return null;
  const filas = m.nivel.length ? mes.filas.filter((f) => f.meta !== null && f.pct !== null) : [];
  const rezagadas = filas.filter((f) => f.estado !== "cumplida").sort((a, b) => a.pct! - b.pct!).slice(0, 3)
    .map((f) => ({ nombre: [f.canal, f.marca].filter(Boolean).join(" · "), pct: f.pct! }));
  const c = mes.total;
  const frase = c.pct === null
    ? `La meta de ${nombreMes} es de ${dinero(c.meta ?? 0)} y se vendieron ${dinero(c.real)}.`
    : `Meta de ${nombreMes}: ${textoCumplimiento(c.pct)} de cumplimiento (${dinero(c.real)} de ${dinero(c.meta ?? 0)}; ${(c.diferencia ?? 0) >= 0 ? `${dinero(c.diferencia ?? 0)} por encima` : `faltan ${dinero(Math.abs(c.diferencia ?? 0))}`}).`;
  return {
    mes: c, acumulado: acumulado.total, mesesAcumulado: m.meses_acumulado, nivel: m.nivel.length ? m.nivel.join(" y ") : null,
    conMeta: filas.length, cumplidas: filas.filter((f) => f.estado === "cumplida").length, rezagadas, realSinMeta: mes.realSinMeta, frase,
  };
}
