"use client";
import { Popover } from "@base-ui/react/popover";
import { ArrowDownIcon, ArrowUpIcon, SquaresFourIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { BLOQUES_INICIO, NOMBRE_BLOQUE, bloquesVisibles, leerBloques, type BloqueInicio, type EstadoDashboard } from "@/lib/dashboard/params";

/**
 * "Secciones" de la barra de filtros: qué secciones de Inicio se ven y en qué orden. El arreglo viaja en la URL
 * (`bloques`), así que se comparte con el enlace y queda en la vista guardada. Una sección oculta no se consulta.
 */
export function BloquesInicio({ estado, aplicar }: { estado: EstadoDashboard; aplicar: (bloques: BloqueInicio[] | undefined) => void }) {
  const [abierto, setAbierto] = useState(false);
  // Borrador: las visibles en su orden y, después, las ocultas en el orden de fábrica.
  const inicial = () => {
    const visibles = bloquesVisibles(estado);
    return { orden: [...visibles, ...BLOQUES_INICIO.filter((b) => !visibles.includes(b))], visibles: new Set<BloqueInicio>(visibles) };
  };
  const [borrador, setBorrador] = useState(inicial);
  const { orden, visibles } = borrador;

  const mover = (i: number, d: -1 | 1) => setBorrador((b) => {
    const j = i + d;
    if (j < 0 || j >= b.orden.length) return b;
    const o = [...b.orden];
    [o[i], o[j]] = [o[j], o[i]];
    return { ...b, orden: o };
  });
  const alternar = (id: BloqueInicio) => setBorrador((b) => {
    const v = new Set(b.visibles);
    if (v.has(id)) v.delete(id); else v.add(id);
    return { ...b, visibles: v };
  });
  const elegidos = orden.filter((b) => visibles.has(b));
  const personalizado = !!leerBloques(bloquesVisibles(estado).join(","));

  return (
    <Popover.Root open={abierto} onOpenChange={(o) => { setAbierto(o); if (o) setBorrador(inicial()); }}>
      <Popover.Trigger render={<Button variant="outline" size="sm" className="bg-white" />}>
        <SquaresFourIcon /> Secciones{personalizado && <span className="sr-only"> (personalizadas)</span>}
        {personalizado && <span aria-hidden className="ml-0.5 size-1.5 rounded-full bg-neutral-900" />}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={6} className="isolate z-50">
          <Popover.Popup className="w-[min(22rem,calc(100vw-2rem))] max-h-(--available-height) overflow-y-auto bg-popover text-xs text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none">
            <Popover.Title className="border-b px-3 py-2 text-sm font-medium">Secciones de Inicio</Popover.Title>
            <Popover.Description className="px-3 pt-2 text-neutral-500">
              Marca las que quieres ver y ordénalas con las flechas. Las que ocultes no se consultan.
            </Popover.Description>
            <ul className="px-3 py-2">
              {orden.map((id, i) => (
                <li key={id} className="flex items-center gap-2 py-1">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4 accent-neutral-900" checked={visibles.has(id)} onChange={() => alternar(id)} />
                    <span className={`truncate ${visibles.has(id) ? "" : "text-neutral-400"}`}>{NOMBRE_BLOQUE[id]}</span>
                  </label>
                  <button type="button" onClick={() => mover(i, -1)} disabled={i === 0} aria-label={`Subir ${NOMBRE_BLOQUE[id]}`}
                    className="rounded p-1 text-neutral-600 hover:bg-neutral-100 disabled:opacity-30"><ArrowUpIcon className="size-3.5" /></button>
                  <button type="button" onClick={() => mover(i, 1)} disabled={i === orden.length - 1} aria-label={`Bajar ${NOMBRE_BLOQUE[id]}`}
                    className="rounded p-1 text-neutral-600 hover:bg-neutral-100 disabled:opacity-30"><ArrowDownIcon className="size-3.5" /></button>
                </li>
              ))}
            </ul>
            {elegidos.length === 0 && <p role="alert" className="px-3 pb-2 text-amber-800">Deja al menos una sección visible.</p>}
            <div className="flex items-center justify-between gap-2 border-t px-3 py-2">
              <button type="button" className="text-neutral-600 underline-offset-4 hover:underline"
                onClick={() => setBorrador({ orden: [...BLOQUES_INICIO], visibles: new Set(BLOQUES_INICIO) })}>
                Restablecer
              </button>
              <Button size="sm" disabled={elegidos.length === 0} onClick={() => { setAbierto(false); aplicar(leerBloques(elegidos.join(","))); }}>
                Aplicar
              </Button>
            </div>
            <p className="border-t px-3 py-2 text-neutral-500">Para conservar este arreglo, guárdalo como vista en «Vistas».</p>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
