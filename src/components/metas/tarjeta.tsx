import { conteo, lempirasCompacto } from "@/lib/format";
import { TEXTO_ESTADO, textoCumplimiento, type Cumplimiento, type EstadoMeta, type Tramo } from "@/lib/metas/cumplimiento";

/** Piezas de cumplimiento de metas (G13) que comparten la pantalla «Metas vs. real» e Inicio. */
export const kilos = (v: number) => `${conteo(Math.round(v))} kg`;

const TONO: Record<EstadoMeta, { barra: string; texto: string; etiqueta: string }> = {
  cumplida: { barra: "bg-emerald-600", texto: "text-emerald-700", etiqueta: "border-emerald-300 bg-emerald-50 text-emerald-800" },
  cerca: { barra: "bg-amber-500", texto: "text-amber-700", etiqueta: "border-amber-300 bg-amber-50 text-amber-900" },
  abajo: { barra: "bg-red-600", texto: "text-red-700", etiqueta: "border-red-300 bg-red-50 text-red-800" },
  sin_meta: { barra: "bg-neutral-300", texto: "text-neutral-500", etiqueta: "border-neutral-300 bg-neutral-50 text-neutral-600" },
};

export const Etiqueta = ({ estado }: { estado: EstadoMeta }) => (
  <span className={`inline-block border px-2 py-0.5 text-xs whitespace-nowrap ${TONO[estado].etiqueta}`}>{TEXTO_ESTADO[estado]}</span>
);

/** Barra de 0 a 100 % de la meta, con el porcentaje al lado (el texto lleva el dato; la barra es decorativa). */
export function Barra({ c, grande = false }: { c: Cumplimiento; grande?: boolean }) {
  return (
    <div className="flex min-w-36 items-center gap-2">
      <div aria-hidden className={`flex-1 bg-neutral-100 ${grande ? "h-3" : "h-2"}`}>
        <div className={`h-full ${TONO[c.estado].barra}`} style={{ width: `${Math.max(0, Math.min(100, c.pct ?? 0))}%` }} />
      </div>
      {!grande && <span className="w-16 text-right">{textoCumplimiento(c.pct)}</span>}
    </div>
  );
}

export function Tarjeta({ titulo, sub, t }: { titulo: string; sub: string; t: Tramo }) {
  const c = t.total;
  return (
    <section className="space-y-3 border border-neutral-200 bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">{titulo}</h2>
          <div className="text-xs text-neutral-500">{sub}</div>
        </div>
        <Etiqueta estado={c.estado} />
      </div>
      {c.meta === null ? (
        <p className="text-sm text-neutral-500">Sin meta para esta selección.</p>
      ) : (
        <>
          <div className={`text-3xl font-semibold tabular-nums ${TONO[c.estado].texto}`}>{textoCumplimiento(c.pct)}</div>
          <Barra c={c} grande />
          <dl className="grid grid-cols-3 gap-2 text-sm tabular-nums">
            <div><dt className="text-xs text-neutral-500">Vendido</dt><dd className="font-medium">{lempirasCompacto(c.real)}</dd></div>
            <div><dt className="text-xs text-neutral-500">Meta</dt><dd className="font-medium">{lempirasCompacto(c.meta)}</dd></div>
            <div>
              <dt className="text-xs text-neutral-500">{(c.diferencia ?? 0) >= 0 ? "Por encima" : "Falta"}</dt>
              <dd className={`font-medium ${(c.diferencia ?? 0) >= 0 ? "text-emerald-700" : "text-red-700"}`}>{lempirasCompacto(Math.abs(c.diferencia ?? 0))}</dd>
            </div>
          </dl>
          {t.totalKg && (
            <p className="text-xs text-neutral-600">
              Kg: {textoCumplimiento(t.totalKg.pct)} · {kilos(t.totalKg.real)} de una meta de {kilos(t.totalKg.meta ?? 0)}
            </p>
          )}
        </>
      )}
    </section>
  );
}
