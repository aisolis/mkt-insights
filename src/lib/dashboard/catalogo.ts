import "server-only";
import { createHash } from "node:crypto";
import type { Filtros, VersionVigente } from "@/lib/semantic/contracts";

/**
 * Lo que el filtro «Producto» recibe en cada render (components/dashboard/productos.ts): la clave de la lista que el
 * navegador guarda en memoria y el producto elegido, para mostrar su nombre mientras la lista llega. La lista
 * completa ya no va en la página.
 *
 * La clave cambia con la versión, la persona y su ámbito; va resumida (hash) para no mandar el id de la persona ni
 * el ámbito en claro al navegador.
 */
export function filtroProductos(version: VersionVigente, usuarioId: string, filtros: Filtros) {
  const clave = createHash("sha256")
    .update(JSON.stringify([version.version, usuarioId, version.alcance ?? null]))
    .digest("base64url").slice(0, 22);
  const elegido = filtros.art_codigo ? version.metadatos.producto.find((p) => p.codigo === filtros.art_codigo) ?? null : null;
  return { clave, elegido };
}
