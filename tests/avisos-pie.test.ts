/**
 * Pie de Inicio: qué avisos van según si la sección «Acumulado del año» se ve (avisosPie en analisis.ts). Con la
 * sección oculta el acumulado ni se pide, así que sus avisos tampoco van. Lógica pura: no toca la base.
 */
import { describe, expect, it } from "vitest";
import { advertenciasAcumulado, avisosPie } from "@/lib/dashboard/analisis";
import { advertencias } from "@/lib/dashboard/params";
import type { Acumulado, PeriodoMeta } from "@/lib/semantic/contracts";

const periodos: PeriodoMeta[] = [
  ...Array.from({ length: 12 }, (_, i) => ({ anio: 2025, mes: i + 1, dias: 26, ultimo_dia: `2025-${String(i + 1).padStart(2, "0")}-28`, cerrado: true })),
  ...Array.from({ length: 9 }, (_, i) => ({ anio: 2026, mes: i + 1, dias: 26, ultimo_dia: `2026-${String(i + 1).padStart(2, "0")}-28`, cerrado: true })),
  { anio: 2026, mes: 10, dias: 12, ultimo_dia: "2026-10-15", cerrado: false },
];

// Acumulado ene–oct 2026 contra ene–oct 2025 sin enero 2025: tramo incompleto, octubre parcial y meses sin certificar.
const acumulado: Acumulado = {
  anio: 2026, mes: 10, venta_neta: 1, kg: 1, precio_kg: 1, clientes_con_compra: 1,
  venta_neta_cmp: 1, kg_cmp: 1, precio_kg_cmp: 1, clientes_con_compra_cmp: 1,
  meses: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], meses_cmp: [2, 3, 4, 5, 6, 7, 8, 9, 10],
};
const periodo = { anio: 2026, mes: 10 }, cmp = { anio: 2026, mes: 9 };
const base = advertencias(periodo, cmp, periodos);

describe("avisosPie", () => {
  it("con la sección del acumulado visible: los del periodo y después los del acumulado, como antes", () => {
    const delAcumulado = advertenciasAcumulado(acumulado, periodos);
    expect(delAcumulado.join(" ")).toMatch(/incompleto/);
    expect(delAcumulado.join(" ")).toMatch(/el acumulado lo suma tal como está/);
    expect(delAcumulado.join(" ")).toMatch(/El acumulado incluye meses sin certificar/);
    expect(avisosPie(base, acumulado, periodos, false, cmp)).toEqual([...base, ...delAcumulado]);
  });

  it("con el acumulado oculto (null): solo los del periodo, ninguno que hable del acumulado", () => {
    const avisos = avisosPie(base, null, periodos, false, cmp);
    expect(avisos).toEqual(base);
    expect(avisos.join(" ")).toMatch(/Octubre 2026 parcial: 12 días con venta/); // el del mes elegido sigue
    expect(avisos.join(" ")).not.toMatch(/acumulado|ene–oct/i);
  });

  it("sin base de comparación quita el aviso del mes comparado sin datos (ya lo dice el recuadro), con o sin acumulado", () => {
    const sinDatos = { anio: 2024, mes: 12 };
    const b = advertencias({ anio: 2025, mes: 1 }, sinDatos, periodos);
    expect(b.join(" ")).toMatch(/Diciembre 2024 no tiene datos/);
    expect(avisosPie(b, null, periodos, true, sinDatos).join(" ")).not.toMatch(/Diciembre 2024 no tiene datos/);
    expect(avisosPie(b, acumulado, periodos, true, sinDatos).join(" ")).not.toMatch(/Diciembre 2024 no tiene datos/);
    expect(avisosPie(b, null, periodos, false, sinDatos).join(" ")).toMatch(/Diciembre 2024 no tiene datos/);
  });
});
