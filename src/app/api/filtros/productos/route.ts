import { accesoApi } from "@/lib/auth/acceso";
import { versionVigente } from "@/lib/semantic/queries";

/**
 * Catálogo de productos para el filtro «Producto» (Inicio y Clientes). Antes viajaba en cada render de la página
 * (≈25 KB en cada cambio de filtro); ahora el navegador lo pide una vez por persona y versión y lo guarda en memoria
 * (components/dashboard/productos.ts). Sale de la versión vigente de quien consulta, ya recortada a su ámbito.
 *
 * Sin caché HTTP (private, no-store): la caché del navegador es por URL, no por persona, y al salir y entrar con
 * otra cuenta en el mismo navegador podría servirse la lista de la anterior. La que se reusa es la de memoria, que
 * lleva la persona en la clave.
 */
export async function GET() {
  const usuario = await accesoApi();
  if (usuario instanceof Response) return usuario;
  const version = await versionVigente(usuario);
  return Response.json({ productos: version?.metadatos.producto ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
}
