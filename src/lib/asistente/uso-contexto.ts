/**
 * Cuánto del contexto del modelo ocupó una pregunta: lo que el modelo leyó en su llamada más grande (instrucciones,
 * memoria, últimos turnos, resultados de las consultas, documentos y adjuntos) frente a lo máximo que le cabe.
 * Sirve para que la persona vea cuándo conviene empezar otra conversación o adjuntar menos. Sin modelo (análisis
 * automático por reglas) no hay contexto que medir.
 */
export type UsoContexto = { tokens: number; limite: number; pct: number };

/** null si no hay dato de la llamada o no se conoce el tamaño de contexto del modelo. */
export function usoContexto(tokens: number, limite: number | null | undefined): UsoContexto | null {
  if (!Number.isFinite(tokens) || tokens <= 0 || !limite || !Number.isFinite(limite) || limite <= 0) return null;
  return { tokens: Math.round(tokens), limite: Math.round(limite), pct: Math.min(100, (tokens / limite) * 100) };
}

/** A partir de aquí conviene empezar otra conversación: el modelo empieza a perder detalle. */
export const CONTEXTO_ALTO = 70;

export const nivelContexto = (pct: number): "bajo" | "medio" | "alto" => (pct >= CONTEXTO_ALTO ? "alto" : pct >= 40 ? "medio" : "bajo");

/** «3 %», «<1 %», «42 %». */
export const pctContexto = (pct: number) => (pct > 0 && pct < 1 ? "<1 %" : `${Math.round(pct)} %`);

/** «850», «12,4 mil», «128 mil», «1 M», «1,5 M». */
export function tokensTexto(n: number): string {
  const corto = (v: number) => (v >= 100 || Number.isInteger(Number(v.toFixed(1))) ? String(Math.round(v)) : v.toFixed(1).replace(".", ","));
  if (n < 1000) return String(Math.round(n));
  if (n < 999_500) return `${corto(n / 1000)} mil`;
  return `${corto(n / 1e6)} M`;
}

/** «12,4 mil de 128 mil tokens». */
export const detalleContexto = (u: UsoContexto) => `${tokensTexto(u.tokens)} de ${tokensTexto(u.limite)} tokens`;
