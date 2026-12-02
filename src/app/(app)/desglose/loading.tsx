import { Bloque, Cargando, EsqueletoEncabezado, EsqueletoSeccion } from "@/components/esqueleto";

/** Desglose: encabezado, filtros, pestañas de dimensión y la tabla. */
export default function CargandoDesglose() {
  return (
    <Cargando etiqueta="Cargando desglose de ventas…" className="space-y-6">
      <EsqueletoEncabezado />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => <Bloque key={i} className="h-9 w-full" />)}
      </div>
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: 8 }, (_, i) => <Bloque key={i} className="h-8 w-20" />)}
      </div>
      <EsqueletoSeccion filas={12} columnas={6} />
    </Cargando>
  );
}
