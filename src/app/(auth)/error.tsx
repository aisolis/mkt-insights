"use client"; // Los límites de error de Next son componentes de cliente.

import Link from "next/link";
import { PantallaFallo } from "@/components/fallo";

/** Un fallo en la entrada, la clave o el 2FA: se queda en la tarjeta de acceso con Reintentar y la vuelta al login. */
export default function ErrorAuth({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <PantallaFallo error={error} retry={retry} alcance="acceso">
      <Link href="/login" className="text-sm text-neutral-700 underline underline-offset-2">Volver a la entrada</Link>
    </PantallaFallo>
  );
}
