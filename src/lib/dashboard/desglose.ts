/**
 * Desglose de ventas (/desglose): la venta neta del periodo repartida por una dimensión, contra el periodo comparado.
 * Las cifras salen de ventas.variacion_por_dimension (la misma función del dashboard y del asistente); aquí solo se
 * ordenan y se les agrega participación, acumulado y concentración. Sin servidor: se prueba en tests/desglose.test.ts.
 */
import type { Dimension, Filtros, VariacionFila } from "@/lib/semantic/contracts";
import { variacionPct } from "@/lib/semantic/contracts";

/** Valores de `?por=`, en el orden de las pestañas. El identificador viaja en la URL: no se renombra. */
export const DESGLOSES = ["marca", "categoria", "producto", "canal", "ruta", "zona", "sucursal", "empresa"] as const;
export type Desglose = (typeof DESGLOSES)[number];

type InfoDesglose = {
  /** Encabezado de la columna y pestaña. */ nombre: string;
  /** «12 de 85 marcas». */ plural: string;
  dimension: Dimension;
  /** Filtro del dashboard al que lleva cada renglón; sin él, el renglón no enlaza (la dimensión no es filtro). */
  filtro?: keyof Filtros;
};
export const INFO_DESGLOSE: Record<Desglose, InfoDesglose> = {
  marca: { nombre: "Marca", plural: "marcas", dimension: "marca", filtro: "marca" },
  categoria: { nombre: "Categoría", plural: "categorías", dimension: "categoria" },
  producto: { nombre: "Producto", plural: "productos", dimension: "art_codigo", filtro: "art_codigo" },
  canal: { nombre: "Canal", plural: "canales", dimension: "canal", filtro: "canal" },
  ruta: { nombre: "Ruta", plural: "rutas", dimension: "ruta", filtro: "ruta" },
  zona: { nombre: "Zona", plural: "zonas", dimension: "zona" },
  sucursal: { nombre: "Sucursal", plural: "sucursales", dimension: "sucursal" },
  empresa: { nombre: "Empresa", plural: "empresas", dimension: "empresa" },
};

export const ORDENES = ["venta", "variacion"] as const;
export type Orden = (typeof ORDENES)[number];

const uno = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim();
export const leerDesglose = (v: string | string[] | undefined): Desglose =>
  (DESGLOSES as readonly string[]).includes(uno(v) ?? "") ? (uno(v) as Desglose) : "marca";
export const leerOrden = (v: string | string[] | undefined): Orden => (uno(v) === "variacion" ? "variacion" : "venta");

/** Parte de la venta que define «los que hacen la mayor parte» (regla 80/20). */
export const CORTE_CONCENTRACION = 0.8;

export type FilaDesglose = {
  valor: string;
  /** Lo que se muestra: el valor, o «descripción · código» en productos. */
  etiqueta: string;
  actual: number;
  anterior: number;
  variacion: number;
  /** Variación en %; null si no había venta en el periodo comparado. */
  pct: number | null;
  /** Fracción de la venta del periodo (0.25 = 25 %); null si el total no es positivo. */
  participacion: number | null;
  /** Participación sumada desde el que más vende hasta este renglón; null si el total no es positivo. */
  acumulado: number | null;
};

export type ResultadoDesglose = {
  filas: FilaDesglose[];
  total: { actual: number; anterior: number; variacion: number; pct: number | null };
  /** Cuántos renglones, de mayor a menor venta, hacen falta para llegar al 80 % de la venta; null sin venta positiva. */
  concentracion: number | null;
  /** Renglones con venta en el periodo. */
  conVenta: number;
};

/**
 * Ordena y completa las filas. El acumulado y la concentración se calculan siempre de mayor a menor venta, sea cual
 * sea el orden pedido, para que cada renglón conserve el mismo acumulado al cambiar de orden.
 */
export function armarDesglose(filas: VariacionFila[], orden: Orden, etiquetas?: Map<string, string>): ResultadoDesglose {
  const actual = filas.reduce((s, f) => s + f.actual, 0);
  const anterior = filas.reduce((s, f) => s + f.anterior, 0);
  const porVenta = [...filas].sort((a, b) => b.actual - a.actual || a.valor.localeCompare(b.valor));

  let suma = 0, concentracion: number | null = null;
  const completas: FilaDesglose[] = porVenta.map((f, i) => {
    suma += f.actual;
    if (actual > 0 && concentracion === null && suma / actual >= CORTE_CONCENTRACION) concentracion = i + 1;
    return {
      ...f,
      etiqueta: etiquetas?.get(f.valor) ?? (f.valor.trim() || "(sin dato)"),
      pct: variacionPct(f.actual, f.anterior),
      participacion: actual > 0 ? f.actual / actual : null,
      acumulado: actual > 0 ? suma / actual : null,
    };
  });
  if (orden === "variacion") completas.sort((a, b) => Math.abs(b.variacion) - Math.abs(a.variacion) || a.valor.localeCompare(b.valor));

  return {
    filas: completas,
    total: { actual, anterior, variacion: actual - anterior, pct: variacionPct(actual, anterior) },
    concentracion,
    conVenta: filas.filter((f) => f.actual > 0).length,
  };
}

/** «5 de 42 marcas con venta hacen el 80 % de la venta del periodo.»; null si no aplica. */
export function textoConcentracion(r: ResultadoDesglose, d: Desglose): string | null {
  // Si hacen falta todos para llegar al 80 %, no hay concentración que contar.
  if (r.concentracion === null || r.concentracion >= r.conVenta) return null;
  const n = r.concentracion;
  return `${n} de ${r.conVenta} ${INFO_DESGLOSE[d].plural} con venta ${n === 1 ? "hace" : "hacen"} el ${Math.round(CORTE_CONCENTRACION * 100)} % de la venta del periodo.`;
}

/** «+12.3 %», «−4.0 %», «nuevo» (no había venta antes) o «—» (sin venta en ninguno de los dos). */
export function textoPct(f: Pick<FilaDesglose, "pct" | "actual">): string {
  if (f.pct === null) return f.actual !== 0 ? "nuevo" : "—";
  return `${f.pct < 0 ? "−" : "+"}${Math.abs(f.pct).toFixed(1)} %`;
}
