import { registrarEvento } from "@/lib/auditoria";
import { accesoApi } from "@/lib/auth/acceso";
import { celdaCsv } from "@/lib/csv";
import { armarDesglose, INFO_DESGLOSE, leerDesglose } from "@/lib/dashboard/desglose";
import { leerParams, periodoComparado } from "@/lib/dashboard/params";
import { variacionPorDimension, versionVigente } from "@/lib/semantic/queries";

/**
 * Exporta el desglose de ventas (/desglose) completo, con los filtros de la URL y cifras exactas, de mayor a menor
 * venta. Cada fila lleva versión y corte para trazabilidad. Solo agregados: sin clientes.
 */
export async function GET(request: Request) {
  const usuario = await accesoApi();
  if (usuario instanceof Response) return usuario;
  const version = await versionVigente(usuario); // con la credencial que ya verificó accesoApi
  if (!version) return new Response("Sin versión publicada", { status: 404 });

  const sp = Object.fromEntries(new URL(request.url).searchParams);
  const estado = leerParams(sp, version.metadatos.periodos);
  const cmp = periodoComparado(estado.periodo, estado.comparar);
  const por = leerDesglose(sp.por);
  const crudas = await variacionPorDimension({ version: version.version, dimension: INFO_DESGLOSE[por].dimension, periodo: estado.periodo, comparar: cmp, filtros: estado.filtros });
  const descripciones = por === "producto" ? new Map(version.metadatos.producto.map((x) => [x.codigo, x.descripcion])) : null;
  const { filas } = armarDesglose(crudas, "venta");

  const p = (x: { anio: number; mes: number }) => `${x.anio}-${String(x.mes).padStart(2, "0")}`;
  const filtros = Object.entries(estado.filtros).map(([k, v]) => `${k}=${v}`).join("; ");
  const fraccion = (v: number | null) => (v === null ? "" : v.toFixed(6));
  const cab = [por, ...(descripciones ? ["descripcion"] : []), "periodo", "periodo_comparado", "venta_neta", "venta_neta_comparado", "variacion", "variacion_pct",
    "participacion", "participacion_acumulada", "filtros", "version", "fecha_corte", "conciliada_bi"];
  const lineas = filas.map((f) => [f.valor, ...(descripciones ? [descripciones.get(f.valor) ?? ""] : []), p(estado.periodo), p(cmp),
    f.actual.toFixed(2), f.anterior.toFixed(2), f.variacion.toFixed(2), f.pct === null ? "" : f.pct.toFixed(2), fraccion(f.participacion), fraccion(f.acumulado),
    filtros, `v${version.version}`, version.fecha_corte, version.conciliada_bi ? "si" : "no"].map(celdaCsv).join(","));

  const nombre = `desglose-${por}-${p(estado.periodo)}-vs-${p(cmp)}-v${version.version}.csv`;
  await registrarEvento(usuario.id, "exportacion", { que: `desglose por ${por} (CSV)`, periodo: p(estado.periodo), comparado: p(cmp), filtros, version: version.version, filas: filas.length });
  // BOM para que Excel abra el UTF-8 con tildes correctamente. Los nombres vienen del Excel cargado: sin fórmulas (celdaCsv).
  return new Response("﻿" +[cab.join(","), ...lineas].join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${nombre}"`, "Cache-Control": "private, no-store" },
  });
}
