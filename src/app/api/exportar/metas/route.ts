import { registrarEvento } from "@/lib/auditoria";
import { accesoApi } from "@/lib/auth/acceso";
import { celdaCsv } from "@/lib/csv";
import { leerParams } from "@/lib/dashboard/params";
import { opcionesMeta } from "@/lib/metas/cumplimiento";
import { CABECERA_METAS_CSV, filasMetasCsv } from "@/lib/metas/exportar";
import { metasCumplimiento, versionVigente } from "@/lib/semantic/queries";

/**
 * Exporta «Metas vs. real» (/metas) con el mes y los filtros de la URL: el mes y el acumulado, renglón por renglón,
 * con cifras exactas. Cada fila lleva versión, corte y el archivo de metas para trazabilidad. Las cifras salen de la
 * misma función que la pantalla, con el ámbito de quien exporta.
 */
export async function GET(request: Request) {
  const usuario = await accesoApi();
  if (usuario instanceof Response) return usuario;
  const version = await versionVigente(usuario); // con la credencial que ya verificó accesoApi
  if (!version) return new Response("Sin versión publicada", { status: 404 });

  const sp = new URL(request.url).searchParams;
  const { periodo } = leerParams({ periodo: sp.get("periodo") ?? undefined }, version.metadatos.periodos);
  const m = await metasCumplimiento({ version: version.version, periodo });
  if (!m.disponible) return new Response(m.motivo === "ambito" ? "Las metas no se pueden comparar con tu ámbito de datos" : "Ese mes no tiene metas cargadas", { status: 404 });

  // Igual que la pantalla: un filtro que no existe entre las metas se ignora.
  const todas = m.acumulado.concat(m.mes);
  const canal = opcionesMeta(todas, "canal").find((c) => c === sp.get("canal"));
  const marca = opcionesMeta(todas, "marca").find((x) => x === sp.get("marca"));
  const filas = filasMetasCsv(m, { periodo, version: version.version, fecha_corte: version.fecha_corte, conciliada_bi: version.conciliada_bi }, { canal, marca });

  const p = `${periodo.anio}-${String(periodo.mes).padStart(2, "0")}`;
  const filtros = [canal && `canal=${canal}`, marca && `marca=${marca}`].filter(Boolean).join("; ");
  await registrarEvento(usuario.id, "exportacion", { que: "metas vs. real (CSV)", periodo: p, filtros, version: version.version, filas: filas.length });
  // BOM para que Excel abra el UTF-8 con tildes correctamente. Los nombres vienen de archivos cargados: sin fórmulas (celdaCsv).
  return new Response("﻿" + [CABECERA_METAS_CSV.join(","), ...filas.map((f) => f.map(celdaCsv).join(","))].join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="metas-vs-real-${p}-v${version.version}.csv"`, "Cache-Control": "private, no-store" },
  });
}
