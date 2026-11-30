"use client"; // Los límites de error de Next son componentes de cliente.

import "./globals.css";
import { PantallaFallo } from "@/components/fallo";

/**
 * Último recurso: falló el propio layout raíz. Reemplaza a ese layout, así que trae su `<html>` y `<body>` y sus estilos
 * (Next no le aplica los globales). No admite `metadata`: el título va con `<title>`.
 */
export default function ErrorGlobal({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="es" className="h-full antialiased">
      <body className="min-h-full bg-neutral-50 font-mono text-neutral-900">
        <title>BIA Foresight · No se pudo cargar</title>
        <main className="flex min-h-screen items-center justify-center p-4">
          <PantallaFallo error={error} retry={retry} alcance="global" />
        </main>
      </body>
    </html>
  );
}
