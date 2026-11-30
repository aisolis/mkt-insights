"use client"; // Los límites de error de Next son componentes de cliente.

import Link from "next/link";
import { PantallaFallo } from "@/components/fallo";

/**
 * Falla el marco de una de las áreas (por ejemplo, el layout con sesión no pudo verificar el acceso o leer la versión):
 * no hay menú que mostrar, así que solo Reintentar y la salida a la entrada. Lo que falla dentro de una pantalla lo
 * atrapan los `error.tsx` más cercanos; lo que falla en el layout raíz, `global-error.tsx`.
 */
export default function ErrorRaiz({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <PantallaFallo error={error} retry={retry} alcance="marco">
        <Link href="/" className="text-sm text-neutral-700 underline underline-offset-2">Ir a Inicio</Link>
      </PantallaFallo>
    </main>
  );
}
