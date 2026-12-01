"use client"; // Los límites de error son componentes de cliente.

import { catchError, type ErrorInfo } from "next/error";
import { useEffect, useRef } from "react";
import { digestDe, textoFallo, type AlcanceFallo } from "@/components/fallo-texto";

const BOTON = "inline-flex min-h-8 items-center border border-neutral-300 bg-white px-3 py-1 text-sm font-medium text-neutral-900 hover:bg-neutral-50";

/**
 * Pantalla de error de una ruta (los `error.tsx`): qué pasó, Reintentar y el código para soporte. Al aparecer lleva el
 * foco a su título para que quien usa teclado o lector de pantalla sepa que la pantalla cambió.
 */
export function PantallaFallo({ error, retry, alcance, children }: {
  error: unknown; retry: () => void; alcance: AlcanceFallo; children?: React.ReactNode;
}) {
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => { titulo.current?.focus(); }, []);
  const digest = digestDe(error);
  const t = textoFallo(alcance);
  return (
    <section role="alert" className="max-w-prose space-y-2 border border-red-300 bg-red-50 p-4 text-sm text-red-900">
      <h1 ref={titulo} tabIndex={-1} className="font-semibold outline-none">{t.titulo}</h1>
      <p>{t.detalle}</p>
      {digest && <p className="text-xs text-red-800">Código para soporte: {digest}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => retry()} className={BOTON}>Reintentar</button>
        {children}
      </div>
    </section>
  );
}

/**
 * Aviso en el lugar de una sección que falló; el resto de la pantalla sigue. Con `titulo` dibuja también la tarjeta
 * con su encabezado (para secciones cuyo título lo pone el propio componente que falló); sin él, va dentro de una
 * tarjeta que ya tiene título. No toma el foco: pueden fallar varias a la vez.
 */
function AvisoSeccion({ titulo, alcance = "seccion" }: { titulo?: string; alcance?: "seccion" | "pie" }, { error, retry }: ErrorInfo) {
  const digest = digestDe(error);
  const t = textoFallo(alcance);
  const aviso = (
    <div role="alert" className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-red-900 ${alcance === "pie" ? "text-xs" : "rounded-md border border-red-200 bg-red-50 p-3 text-sm"}`}>
      <p><span className="font-medium">{t.titulo}</span> {t.detalle}</p>
      <button type="button" onClick={() => retry()} className={BOTON}>Reintentar</button>
      {digest && <p className="w-full text-xs text-red-800">Código para soporte: {digest}</p>}
    </div>
  );
  if (!titulo) return aviso;
  return (
    <section className="rounded-lg border border-neutral-200 bg-white p-4">
      <h2 className="font-medium">{titulo}</h2>
      <div className="mt-4">{aviso}</div>
    </section>
  );
}

/** Límite de error por sección (`catchError` de Next): deja pasar `redirect()` y `notFound()` y se limpia al navegar. */
export const LimiteSeccion = catchError(AvisoSeccion);
