"use client";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { COLUMNAS_METAS, MAX_BYTES_METAS } from "@/lib/metas/plantilla";
import { subirMetasAccion } from "./acciones";

/** Subida de la plantilla de metas (admin o aprobador). */
export function FormMetas() {
  const [estado, accion, enviando] = useActionState(subirMetasAccion, null);
  const [nombre, setNombre] = useState<string | null>(null);
  const [grande, setGrande] = useState(false);
  return (
    <form action={accion} className="max-w-prose space-y-2">
      <p className="text-xs text-neutral-600">
        Columnas: {COLUMNAS_METAS}. Una fila por mes (y por canal o marca si los traes), en lempiras, con punto decimal. Las filas sin meta y las de total se ignoran.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex h-8 cursor-pointer items-center border border-neutral-300 bg-white px-3 text-sm font-medium hover:bg-neutral-50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
          Elegir plantilla
          <input name="archivo" type="file" required accept=".xlsx,.csv" className="sr-only" onChange={(e) => {
            const f = e.target.files?.[0];
            setGrande(!!f && f.size > MAX_BYTES_METAS);
            setNombre(f?.name ?? null);
          }} />
        </label>
        <span className="min-w-0 truncate text-sm text-neutral-600" aria-live="polite">{nombre ?? "Ningún archivo elegido"}</span>
      </div>
      {grande && <p role="alert" className="text-sm text-red-700">El archivo pasa de 900 KB: las metas van por mes, canal y marca, no por producto ni por cliente.</p>}
      <label className="block space-y-1 text-sm">
        <span className="font-medium">Nota (opcional)</span>
        <Input name="nota" maxLength={300} placeholder="P. ej. «Presupuesto 2027 aprobado por Dirección»" />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={enviando || !nombre || grande}>{enviando ? "Guardando…" : "Subir metas"}</Button>
        {estado?.error && <p role="alert" className="text-sm text-red-700">{estado.error}</p>}
        {estado?.ok && <p role="status" className="text-sm text-emerald-700">{estado.ok}</p>}
      </div>
    </form>
  );
}
