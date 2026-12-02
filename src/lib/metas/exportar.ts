/**
 * Exportación del cumplimiento de metas a CSV (G13). Sin servidor: se prueba en tests/metas.test.ts. Una fila por
 * renglón de meta (canal, marca) y por tramo (el mes y el acumulado), con cifras exactas y de dónde salieron.
 */
import { armarTramo, TEXTO_ESTADO, type MetasCumplimiento } from "./cumplimiento";

export const CABECERA_METAS_CSV = [
  "tramo", "periodo", "meses", "canal", "marca", "meta", "vendido", "cumplimiento_pct", "diferencia", "estado",
  "meta_kg", "vendido_kg", "cumplimiento_kg_pct", "version", "fecha_corte", "conciliada_bi", "archivo_metas",
] as const;

type Disponible = Extract<MetasCumplimiento, { disponible: true }>;
export type OrigenMetasCsv = { periodo: { anio: number; mes: number }; version: number; fecha_corte: string; conciliada_bi: boolean };

const dos = (v: number | null) => (v === null ? "" : v.toFixed(2));

/**
 * Filas del CSV (sin cabecera ni escapar: eso lo hace quien arma el archivo). `filtro` es el de la pantalla. En el
 * tramo «acumulado», `meses` lista los que suma (solo los que tienen meta y ventas publicadas). Un renglón vendido sin
 * meta sale con la meta vacía y estado «Sin meta»: no se inventa un cumplimiento.
 */
export function filasMetasCsv(m: Disponible, o: OrigenMetasCsv, filtro: { canal?: string; marca?: string } = {}): string[][] {
  const periodo = `${o.periodo.anio}-${String(o.periodo.mes).padStart(2, "0")}`;
  const origen = [`v${o.version}`, o.fecha_corte, o.conciliada_bi ? "si" : "no", m.carga.nombre_archivo];
  const tramos = [
    { nombre: "mes", meses: String(o.periodo.mes), t: armarTramo(m.mes, m.con_kg, filtro) },
    { nombre: "acumulado", meses: m.meses_acumulado.join(" "), t: armarTramo(m.acumulado, m.con_kg, filtro) },
  ];
  return tramos.flatMap(({ nombre, meses, t }) => t.filas.map((f) => [
    nombre, periodo, meses, f.canal ?? "", f.marca ?? "", dos(f.meta), dos(f.real), dos(f.pct), dos(f.diferencia), TEXTO_ESTADO[f.estado],
    dos(f.kg?.meta ?? null), f.kg ? f.kg.real.toFixed(2) : "", dos(f.kg?.pct ?? null), ...origen,
  ]));
}
