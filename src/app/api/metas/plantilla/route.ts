import { accesoApi } from "@/lib/auth/acceso";
import { gestionaCargas } from "@/lib/auth/reglas";
import { celdaCsv } from "@/lib/csv";
import { plantillaCsv } from "@/lib/metas/plantilla";
import { versionVigente } from "@/lib/semantic/queries";

/**
 * Plantilla de metas por llenar (G13): los doce meses del año pedido por cada canal de la versión vigente. No trae
 * cifras de venta; la bajan quienes pueden subir metas (admin o aprobador).
 */
export async function GET(request: Request) {
  const usuario = await accesoApi();
  if (usuario instanceof Response) return usuario;
  if (!gestionaCargas(usuario)) return new Response("Solo quien administra las cargas puede bajar la plantilla de metas", { status: 403 });
  const version = await versionVigente(usuario);
  const pedido = Number(new URL(request.url).searchParams.get("anio"));
  const anio = Number.isInteger(pedido) && pedido >= 2000 && pedido <= 2100 ? pedido : new Date().getFullYear();
  const canales = (version?.metadatos.canal ?? []).filter((c) => c.trim());
  // BOM para que Excel abra el UTF-8 con tildes correctamente.
  return new Response("﻿" + plantillaCsv(anio, canales, celdaCsv), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="plantilla-metas-${anio}.csv"`, "Cache-Control": "private, no-store" },
  });
}
