import { Bloque, Cargando, EsqueletoEncabezado, EsqueletoFilas, EsqueletoTarjetas } from "@/components/esqueleto";

/** Metas vs. real: selector de mes, dos tarjetas de cumplimiento y la tabla por canal o marca. */
export default function CargandoMetas() {
  return (
    <Cargando etiqueta="Cargando las metas…" className="space-y-6">
      <EsqueletoEncabezado />
      <div className="flex flex-wrap items-end gap-3 border border-neutral-200 bg-white p-3">
        <Bloque className="h-9 w-40" />
        <Bloque className="h-9 w-14" />
      </div>
      <EsqueletoTarjetas cantidad={2} columnas="grid-cols-1 lg:grid-cols-2" />
      <section className="border border-neutral-200 bg-white p-3">
        <EsqueletoFilas filas={6} columnas={5} />
      </section>
    </Cargando>
  );
}
