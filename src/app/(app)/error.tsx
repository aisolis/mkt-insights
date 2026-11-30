"use client"; // Los límites de error de Next son componentes de cliente.

import { PantallaFallo } from "@/components/fallo";

/**
 * Cualquier pantalla con sesión que no pudo leer lo suyo (por ejemplo, un tiempo de espera de la base) cae aquí, dentro
 * del marco: el menú sigue visible para ir a otra pantalla. Las rutas con un `error.tsx` propio (Cargas) usan el suyo.
 * En producción el mensaje real no llega al navegador; queda en el log del servidor con el código `digest`.
 */
export default function ErrorApp({ error, retry }: { error: unknown; retry: () => void }) {
  return <PantallaFallo error={error} retry={retry} alcance="pagina" />;
}
