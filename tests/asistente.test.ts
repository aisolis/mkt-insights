import { describe, expect, it, vi } from "vitest";
import { fueraDeAlcance } from "@/lib/asistente/alcance";
import { interpretar, llamadas } from "@/lib/asistente/determinista";
import { ejecutar, ErrorHerramienta, herramientasModelo } from "@/lib/asistente/herramientas";
import { responder } from "@/lib/asistente/responder";
import type { Contexto, Fuente } from "@/lib/asistente/tipos";
import { cifrasNoVerificadas, cifrasPermitidas } from "@/lib/asistente/verificar";
import type { Encontrado } from "@/lib/conocimiento/tipos";
import type { VersionVigente } from "@/lib/semantic/contracts";

const meta: VersionVigente["metadatos"] = {
  periodos: [
    { anio: 2025, mes: 9, dias: 26, ultimo_dia: "2025-09-30", cerrado: true },
    { anio: 2026, mes: 8, dias: 26, ultimo_dia: "2026-08-31", cerrado: true },
    { anio: 2026, mes: 9, dias: 26, ultimo_dia: "2026-09-30", cerrado: true },
    { anio: 2026, mes: 10, dias: 12, ultimo_dia: "2026-10-15", cerrado: false },
  ],
  canal: ["Detalle", "Mayoreo", "Moderno"],
  ruta: ["127 - EL PARAÍSO", "103 - WALMART ZC"],
  marca: ["ORO", "Cafe Oro", "MAYA", "CREMA MAYA"],
  producto: [{ codigo: "1001", descripcion: "CAFE ORO 400G" }],
  rutas_total: 2,
};
const version: VersionVigente = { version: 1, fecha_corte: "2026-10-15", conciliada_bi: false, publicado_en: "2026-10-28T00:00:00Z", archivo: "Data Historica.xlsx", metadatos: meta };

const fuente: Fuente = {
  kpiPeriodo: async () => ({ venta_neta: 90, kg: 9, precio_kg: 10, clientes_con_compra: 50, venta_neta_cmp: 100, kg_cmp: 10, precio_kg_cmp: 10, clientes_con_compra_cmp: 48, rutas_con_venta: 2, rutas_total: 2 }),
  variacionPorDimension: async () => [
    { valor: "Mayoreo", actual: 60, anterior: 68, variacion: -8 },
    { valor: "Detalle", actual: 20, anterior: 23, variacion: -3 },
    { valor: "Moderno", actual: 10, anterior: 9, variacion: 1 },
  ],
  topContribuyentes: async () => [{ ruta: "127 - EL PARAÍSO", canal: "Mayoreo", actual: 30, anterior: 37, variacion: -7 }],
  serieMensual: async ({ anio }) => [{ anio, mes: 9, venta_neta: 90, kg: 9 }],
  descomposicion: async () => ({
    actual: { venta_neta: 90, kg: 9, lineas: 10, clientes: 50, facturas: 100, facturas_por_cliente: 2, ticket_factura: 0.9, venta_por_cliente: 1.8 },
    anterior: { venta_neta: 100, kg: 10, lineas: 10, clientes: 48, facturas: 101, facturas_por_cliente: 2.1, ticket_factura: 0.99, venta_por_cliente: 2.08 },
  }),
};
const ctx = (over: Partial<Contexto["estado"]> = {}): Contexto => ({
  fuente, version, estado: { periodo: { anio: 2026, mes: 9 }, comparar: "anterior", filtros: {}, ...over },
});

describe("alcance", () => {
  it.each([
    "¿Cuál es nuestro market share en café?",
    "¿Cuánto vamos a vender en noviembre?",
    "¿Cuántas visitas hicimos en la ruta 127?",
    "¿Cuántos pedidos hubo en septiembre?",
    "¿Qué clientes dejaron de comprar?",
    "Dame los principales clientes de Mayoreo",
    "¿Cómo estamos contra la competencia?",
  ])("bloquea: %s", (p) => expect(fueraDeAlcance(p)).not.toBeNull());

  it.each([
    "¿Dónde se concentra la caída de septiembre?",
    "¿Cuántos clientes compraron en septiembre?",
    "¿Bajó el número de facturas o el ticket?",
    "Evolución mensual de 2025",
  ])("permite: %s", (p) => expect(fueraDeAlcance(p)).toBeNull());
});

describe("intérprete", () => {
  it("hereda periodo y filtros del dashboard y arma el diagnóstico", () => {
    const plan = interpretar("¿Dónde se concentra la caída?", ctx({ filtros: { canal: "Mayoreo" } }));
    expect(plan).toMatchObject({ tipo: "diagnostico", periodo: { anio: 2026, mes: 9 }, comparado: { anio: 2026, mes: 8 }, filtros: { canal: "Mayoreo" } });
    // Con canal filtrado no abre por canal.
    expect(llamadas(plan).map((l) => l.herramienta)).toEqual(["kpi_periodo", "descomposicion", "top_rutas", "variacion_por_dimension"]);
  });

  it("lee marca, canal, mes y comparación interanual de la pregunta", () => {
    const plan = interpretar("¿Cómo le fue a la marca ORO en Mayoreo en septiembre vs. el año anterior?", ctx());
    expect(plan.filtros).toEqual({ marca: "ORO", canal: "Mayoreo" });
    expect(plan.comparado).toEqual({ anio: 2025, mes: 9 });
  });

  it("un mes después de 'vs.' es el comparado", () => {
    expect(interpretar("¿Por qué cayó vs. agosto?", ctx())).toMatchObject({ periodo: { anio: 2026, mes: 9 }, comparado: { anio: 2026, mes: 8 } });
    expect(interpretar("octubre contra septiembre", ctx())).toMatchObject({ periodo: { anio: 2026, mes: 10 }, comparado: { anio: 2026, mes: 9 } });
  });

  it("prefiere la marca más larga y no confunde 'detalle' con el canal", () => {
    expect(interpretar("variación de CREMA MAYA", ctx()).filtros).toEqual({ marca: "CREMA MAYA" });
    expect(interpretar("dame el detalle por ruta", ctx()).filtros).toEqual({});
    expect(interpretar("¿qué pasó en Detalle?", ctx()).filtros).toEqual({ canal: "Detalle" });
  });

  it("serie, kpi y dimensión", () => {
    expect(interpretar("Evolución mensual de 2025", ctx()).tipo).toBe("serie");
    expect(interpretar("Evolución mensual de 2025", ctx()).periodo.anio).toBe(2025);
    expect(interpretar("¿Cuánto vendimos en agosto 2026?", ctx())).toMatchObject({ tipo: "kpi", periodo: { anio: 2026, mes: 8 } });
    expect(interpretar("variación por zona", ctx())).toMatchObject({ tipo: "dimension", dimensiones: ["zona"] });
  });
});

describe("herramientas", () => {
  it("normalizan filtros contra el catálogo y rechazan valores inexistentes", async () => {
    const r = await ejecutar("kpi_periodo", { periodo: "2026-09", comparado: "2026-08", filtros: { ruta: "el paraiso", marca: "oro" } }, ctx(), "c1");
    expect(r.filtros).toEqual({ ruta: "127 - EL PARAÍSO", marca: "ORO" });
    await expect(ejecutar("kpi_periodo", { periodo: "2026-09", comparado: "2026-08", filtros: { canal: "Mayorista" } }, ctx(), "c1")).rejects.toThrow(ErrorHerramienta);
    await expect(ejecutar("kpi_periodo", { periodo: "2024-01", comparado: "2026-08" }, ctx(), "c1")).rejects.toThrow(/no tiene datos/);
    await expect(ejecutar("borrar_todo", {}, ctx(), "c1")).rejects.toThrow(/desconocida/);
  });

  it("calculan la participación en la variación sin que la calcule el modelo", async () => {
    const r = await ejecutar("variacion_por_dimension", { dimension: "canal", periodo: "2026-09", comparado: "2026-08" }, ctx(), "c1");
    expect(r.hechos[0]).toContain("Mayoreo (−L 8, 80.0% de la variación)");
    expect(JSON.stringify(r.resumen)).not.toMatch(/cliente_(codigo|nombre)|subgrupo/);
  });

  it("se publican al modelo como funciones con JSON Schema", () => {
    const defs = herramientasModelo();
    expect(defs.map((d) => d.function.name)).toEqual([
      "kpi_periodo", "variacion_por_dimension", "top_rutas", "serie_mensual", "descomposicion",
      "puente_precio_volumen_mezcla", "acumulado_anio", "rutas_atipicas", // G9
    ]);
    expect(defs[1].function.parameters).toMatchObject({ type: "object", required: ["dimension", "periodo", "comparado"] });
  });
});

describe("verificador de cifras", () => {
  const ok = cifrasPermitidas([{ variacion: "−L 8.4 M", pct: "−6.9%", clientes: "15,867" }, ["Venta neta L 140.2 M"]]);

  it("acepta cifras presentes en las consultas", () => {
    expect(cifrasNoVerificadas("Cayó 6.9% (−L 8.4 M) en septiembre 2026, a L 140.2 M, con 15,867 clientes.", ok)).toEqual([]);
  });

  it("tolera redondeos en cualquier sentido", () => {
    expect(cifrasNoVerificadas("Cayó cerca de 7% (unos L 8.35 M); la venta quedó en L 140 M.", ok)).toEqual([]);
  });

  it("rechaza cifras que no salen de ninguna consulta", () => {
    expect(cifrasNoVerificadas("Cayó 7.2%, unos L 8.2 M, con 15,900 clientes.", ok)).toEqual(["7.2", "8.2", "15,900"]);
  });

  it("coma decimal: 6,9% es 6.9%, no 69; la coma de miles sigue igual", () => {
    expect(cifrasNoVerificadas("Cayó 6,9% (−L 8,4 M) con 15,867 clientes.", ok)).toEqual([]);
    expect(cifrasNoVerificadas("Bajó un 6,9 % y quedó en L 140,2 M.", ok)).toEqual([]);
    expect(cifrasNoVerificadas("Cayó 69%.", ok)).toEqual(["69"]);
    const miles = cifrasPermitidas(["L 140,170,115.00", "L 1,344.1 M"]);
    expect(cifrasNoVerificadas("Fueron L 140,170,115.00 y en el acumulado L 1,344.1 M (L 1.344,1 M).", miles)).toEqual([]);
  });

  it("signo explícito: tiene que coincidir con el de la consulta", () => {
    expect(cifrasNoVerificadas("Variación de −L 8.4 M (-6.9%).", ok)).toEqual([]);
    expect(cifrasNoVerificadas("Variación de +L 8.4 M.", ok)).toEqual(["8.4"]);
    expect(cifrasNoVerificadas("Variación de +6.9%.", ok)).toEqual(["6.9"]);
    // Una cifra sin signo en la consulta (venta actual, participación) no dice el sentido: acepta cualquiera.
    expect(cifrasNoVerificadas("Quedó en +L 140.2 M.", ok)).toEqual([]);
    // Un guion entre cifras no es signo.
    expect(cifrasNoVerificadas("Septiembre (2026-09) vs. agosto.", ok)).toEqual([]);
  });

  it("verbo pegado a la cifra: 'subió' no puede contradecir una variación negativa", () => {
    expect(cifrasNoVerificadas("La venta subió L 8.4 M.", ok)).toEqual(["8.4"]);
    expect(cifrasNoVerificadas("La venta creció 6.9%.", ok)).toEqual(["6.9"]);
    expect(cifrasNoVerificadas("La venta cayó L 8.4 M, es decir, bajó cerca de 7%.", ok)).toEqual([]);
    // Sin verbo pegado, o con un nivel ("subió a"), no se infiere el sentido.
    expect(cifrasNoVerificadas("Subió la caída: L 8.4 M.", ok)).toEqual([]);
    expect(cifrasNoVerificadas("La venta subió a L 140.2 M.", ok)).toEqual([]);
    const ambos = cifrasPermitidas(["+2.8%", "−2.8%"]);
    expect(cifrasNoVerificadas("Subió 2.8%.", ambos)).toEqual([]);
  });

  it("unidad: un porcentaje no se verifica con un monto ni al revés", () => {
    expect(cifrasNoVerificadas("Cayó 8.4%.", ok)).toEqual(["8.4"]);
    expect(cifrasNoVerificadas("Cayó L 6.9 M.", ok)).toEqual(["6.9"]);
    expect(cifrasNoVerificadas("Cayó 8.4 por ciento.", ok)).toEqual(["8.4"]);
    // Sin unidad vale contra cualquiera, y "lempiras" escrito también es monto.
    expect(cifrasNoVerificadas("Cayó 8.4 millones de lempiras, unos 6.9 puntos.", ok)).toEqual([]);
  });

  it("enteros chicos: sueltos pasan, con unidad se verifican", () => {
    expect(cifrasNoVerificadas("Top 10 rutas al 15 de octubre de 2026, en 3 canales; ene–sep 2025.", ok)).toEqual([]);
    expect(cifrasNoVerificadas("Cayó L 25 M.", ok)).toEqual(["25"]);
    expect(cifrasNoVerificadas("Cayó 20 por ciento.", ok)).toEqual(["20"]);
    expect(cifrasNoVerificadas("Cayó 12%, unos 3 puntos y 25 millones.", ok)).toEqual(["12", "3", "25"]);
  });

  it("los códigos de ruta, de producto y los ids no son cifras", () => {
    const conCodigos = cifrasPermitidas([{ ruta: "105 - EL PARAÍSO", canal: "Mayoreo", variacion: "−L 1.2 M" }, ["Mayor efecto precio: CAFE ORO 400G (1001)."], { id: "c12" }]);
    expect(cifrasNoVerificadas("Cayó L 105 M.", conCodigos)).toEqual(["105"]);
    expect(cifrasNoVerificadas("Cayó 1001%.", conCodigos)).toEqual(["1001"]);
    expect(cifrasNoVerificadas("Cayó L 12 M.", conCodigos)).toEqual(["12"]);
    // Pero el modelo puede nombrarlos como códigos sin que se tomen por cifras.
    expect(cifrasNoVerificadas("La ruta 105 - EL PARAÍSO (−L 1.2 M) y CAFE ORO 400G (1001) según c12 [d1].", conCodigos)).toEqual([]);
    expect(cifrasNoVerificadas("En la ruta 105 cayó L 1.2 M.", conCodigos)).toEqual([]);
    // El código de una ruta o un producto de las consultas, suelto (caso real: «rutas vecinas (533, 144, 520)»).
    const rutas = cifrasPermitidas([{ ruta: "533 - PV SRC-LA ENTRADA" }, { ruta: "144 - MAYOREO VALLE-CHOLUTECA" }, { ruta: "520 - WALMART ZN" }, ["CAFE ORO 400G (1001)."]]);
    expect(cifrasNoVerificadas("El alza simultánea de rutas vecinas (533, 144, 520) sugiere un reacomodo.", rutas)).toEqual([]);
    expect(cifrasNoVerificadas("Destacan la 533 y la 144, y el producto 1001.", rutas)).toEqual([]);
    // Un número suelto que no es código de nada sigue sin pasar, y el código no vale como monto ni porcentaje.
    expect(cifrasNoVerificadas("Rutas vecinas (533, 999).", rutas)).toEqual(["999"]);
    expect(cifrasNoVerificadas("Subió L 533 M y 144%.", rutas)).toEqual(["533", "144"]);
    expect(cifrasNoVerificadas("Fueron 520 mil.", rutas)).toEqual(["520"]);
  });

  it("revisa cada texto por separado (texto e hipótesis)", () => {
    expect(cifrasNoVerificadas(["La venta cayó 6.9%.", "Posible falta de producto; 12.5% menos visitas."], ok)).toEqual(["12.5"]);
  });
});

describe("responder", () => {
  it("fuera de alcance: no consulta ni muestra cifras", async () => {
    const spy = vi.spyOn(fuente, "kpiPeriodo");
    const r = await responder("¿Cuál es el market share de ORO?", [], ctx(), null);
    expect(r).toMatchObject({ estado: "fuera_de_alcance", hechos: [], visuales: [], consultas: [] });
    expect(spy).not.toHaveBeenCalled();
  });

  it("determinista: texto, hechos, hipótesis y evidencia completa", async () => {
    const r = await responder("¿Dónde se concentra la caída?", [], ctx(), null);
    expect(r.modo).toBe("determinista");
    expect(r.texto).toMatch(/cayó 10.0% vs. agosto 2026/);
    expect(r.texto).toContain("canal en Mayoreo");
    expect(r.hipotesis.length).toBeGreaterThan(0);
    expect(r.hipotesis.join(" ")).not.toMatch(/\d/);
    expect(r.evidencia).toMatchObject({ version: 1, cobertura: "2/2 rutas con venta en el periodo", periodo: "septiembre 2026 vs. agosto 2026", filtros: "sin filtros (Honduras, todos los canales)" });
    expect(r.evidencia.advertencias.join(" ")).toMatch(/no conciliadas/);
    expect(r.consultas.map((c) => c.calculo)).toContain("ventas.descomposicion");
  });

  it("modelo: ejecuta las herramientas que pide y usa su texto si las cifras cuadran", async () => {
    const fetch = respuestasModelo([
      { tool_calls: [{ id: "t1", type: "function", function: { name: "variacion_por_dimension", arguments: JSON.stringify({ dimension: "canal", periodo: "2026-09", comparado: "2026-08" }) } }] },
      { content: JSON.stringify({ texto: "La caída se concentra en Mayoreo (−L 8, 80.0% de la variación).", hipotesis: ["Menos rotación en mayoristas."], visuales: ["c1"] }) },
    ]);
    const r = await responder("¿Dónde cae?", [], ctx(), { apiKey: "test", modelo: "m", fetch });
    expect(r.modo).toBe("modelo");
    expect(r.texto).toBe("La caída se concentra en Mayoreo (−L 8, 80.0% de la variación).");
    expect(r.visuales[0]).toMatchObject({ tipo: "variacion" });
    // Agrega kpi_periodo para la cobertura de la evidencia.
    expect(r.consultas.map((c) => c.herramienta)).toEqual(["variacion_por_dimension", "kpi_periodo"]);
    expect(r.evidencia.cobertura).not.toBeNull();
    const cuerpo = JSON.parse((fetch.mock.calls[1][1] as RequestInit).body as string);
    expect(cuerpo.messages.at(-1)).toMatchObject({ role: "tool", tool_call_id: "t1" });
  });

  it("modelo: si inventa una cifra se descarta su texto", async () => {
    const fetch = respuestasModelo([
      { tool_calls: [{ id: "t1", type: "function", function: { name: "kpi_periodo", arguments: JSON.stringify({ periodo: "2026-09", comparado: "2026-08" }) } }] },
      { content: JSON.stringify({ texto: "Cayó 12.3% por la competencia.", hipotesis: [], visuales: [] }) },
    ]);
    const r = await responder("¿Cuánto cayó?", [], ctx(), { apiKey: "test", modelo: "m", fetch });
    expect(r.texto).not.toContain("12.3");
    expect(r.evidencia.advertencias[0]).toMatch(/cifras que no salen de las consultas \(12.3\)/);
  });

  it("modelo: una cifra con coma decimal correcta no descarta el texto", async () => {
    const fetch = respuestasModelo([
      { tool_calls: [{ id: "t1", type: "function", function: { name: "kpi_periodo", arguments: JSON.stringify({ periodo: "2026-09", comparado: "2026-08" }) } }] },
      { content: JSON.stringify({ texto: "La venta cayó 10,0% (−L 10) contra agosto.", hipotesis: [], visuales: [] }) },
    ]);
    const r = await responder("¿Cuánto cayó?", [], ctx(), { apiKey: "test", modelo: "m", fetch });
    expect(r.modo).toBe("modelo");
    expect(r.texto).toBe("La venta cayó 10,0% (−L 10) contra agosto.");
    expect(r.evidencia.advertencias.join(" ")).not.toMatch(/cifras que no salen/);
  });

  it("modelo: con el signo cambiado se descarta su texto", async () => {
    const fetch = respuestasModelo([
      { tool_calls: [{ id: "t1", type: "function", function: { name: "kpi_periodo", arguments: JSON.stringify({ periodo: "2026-09", comparado: "2026-08" }) } }] },
      { content: JSON.stringify({ texto: "La venta subió 10.0% contra agosto.", hipotesis: [], visuales: [] }) },
    ]);
    const r = await responder("¿Cuánto cayó?", [], ctx(), { apiKey: "test", modelo: "m", fetch });
    expect(r.texto).toMatch(/cayó 10.0%/);
    expect(r.evidencia.advertencias[0]).toMatch(/cifras que no salen de las consultas \(10.0\)/);
  });

  it("modelo sin consultar el cubo: una cifra inventada en las hipótesis también descarta la respuesta", async () => {
    const fetch = respuestasModelo([
      { content: JSON.stringify({ texto: "La venta va por buen camino.", hipotesis: ["Las promociones subieron la venta 12%."], visuales: [] }) },
    ]);
    const r = await responder("¿Cómo vamos?", [], ctx(), { apiKey: "test", modelo: "m", fetch });
    expect(r.modo).toBe("determinista");
    expect(r.hipotesis.join(" ")).not.toContain("12%");
    // Sin cifras en el texto ni en las hipótesis, la lectura del modelo se respeta (hueco 7, abierto a propósito).
    const sinCifras = respuestasModelo([
      { content: JSON.stringify({ texto: "Puedo ayudarte a revisar la venta por canal, ruta o marca.", hipotesis: [], visuales: [] }) },
    ]);
    expect((await responder("¿Qué puedes hacer?", [], ctx(), { apiKey: "test", modelo: "m", fetch: sinCifras })).modo).toBe("modelo");
  });

  it("modelo: si falla la llamada responde en modo determinista", async () => {
    const fetch = vi.fn(async () => new Response("caído", { status: 503 }));
    const r = await responder("¿Dónde se concentra la caída?", [], ctx(), { apiKey: "test", modelo: "m", fetch });
    expect(r.modo).toBe("determinista");
    expect(r.evidencia.advertencias[0]).toMatch(/El modelo no respondió/);
    vi.restoreAllMocks();
  });
});

function respuestasModelo(mensajes: { content?: string; tool_calls?: unknown[] }[]) {
  let i = 0;
  return vi.fn<typeof fetch>(async () =>
    Response.json({ choices: [{ message: { content: mensajes[i]?.content ?? null, tool_calls: mensajes[i++]?.tool_calls } }] }));
}

describe("documentos autorizados (G6)", () => {
  const encontrado = (over: Partial<Encontrado> = {}): Encontrado => ({
    fragmento_id: 1, documento_id: "doc-1", titulo: "Estudio ficticio de mayoreo", fuente: "Insights BIA", fecha_documento: "2026-08-01",
    pagina: 3, texto: "Los mayoristas reportan que la temporada de lluvias reduce en 15% la frecuencia de compra.", coincidencias: 3, terminos: 4,
    similitud: null, puntaje: 0.03, ...over,
  });
  const conDocs = (resultados: Encontrado[]) => {
    const documentos = vi.fn(async () => resultados);
    return { c: { ...ctx(), documentos }, documentos };
  };

  it("determinista: agrega el contexto relevante aparte de los hechos", async () => {
    const { c } = conDocs([encontrado(), encontrado({ fragmento_id: 2, documento_id: "doc-2", coincidencias: 1 })]);
    const r = await responder("¿Dónde se concentra la caída de mayoreo?", [], c, null);
    expect(r.contexto).toEqual([expect.objectContaining({ id: "d1", titulo: "Estudio ficticio de mayoreo", pagina: 3 })]);
    expect(r.hechos.join(" ")).not.toMatch(/lluvias/);
  });

  it("si la búsqueda falla, responde igual sin contexto", async () => {
    const r = await responder("¿Dónde se concentra la caída?", [], { ...ctx(), documentos: async () => { throw new Error("caída"); } }, null);
    expect(r.estado).toBe("ok");
    expect(r.contexto).toEqual([]);
  });

  it("fuera del cubo pero con documentos: sin cifras del cubo, con el contexto citado", async () => {
    const { c } = conDocs([encontrado({ texto: "La competencia lanzó presentaciones pequeñas en mayoreo." })]);
    const r = await responder("¿Qué está haciendo la competencia en mayoreo?", [], c, null);
    expect(r.estado).toBe("fuera_de_alcance");
    expect(r.texto).toMatch(/documentos autorizados/);
    expect(r.contexto).toHaveLength(1);
    expect(r.consultas).toEqual([]);
  });

  it("datos personales y detalle por cliente: ni siquiera busca en documentos", async () => {
    const { c, documentos } = conDocs([encontrado()]);
    for (const p of ["¿Cuál es la cédula del cliente 123?", "¿Qué clientes dejaron de comprar?"]) {
      const r = await responder(p, [], c, null);
      expect(r.contexto).toEqual([]);
    }
    expect(documentos).not.toHaveBeenCalled();
  });

  it("modelo: busca documentos, cita d1 y la cifra del documento pasa el verificador", async () => {
    const { c, documentos } = conDocs([encontrado()]);
    const fetch = respuestasModelo([
      { tool_calls: [
        { id: "t1", type: "function", function: { name: "kpi_periodo", arguments: JSON.stringify({ periodo: "2026-09", comparado: "2026-08" }) } },
        { id: "t2", type: "function", function: { name: "buscar_documentos", arguments: JSON.stringify({ consulta: "lluvias mayoreo" }) } },
      ] },
      { content: JSON.stringify({ texto: "La venta cayó 10.0%. Un estudio señala que las lluvias reducen 15% la frecuencia de compra [d1].", hipotesis: [], visuales: [], citas: ["d1"] }) },
    ]);
    const r = await responder("¿Por qué cayó la venta?", [], c, { apiKey: "test", modelo: "m", fetch });
    expect(documentos).toHaveBeenCalledWith("lluvias mayoreo");
    expect(r.texto).toContain("[d1]");
    expect(r.contexto.map((x) => x.id)).toEqual(["d1"]);
    const cuerpo = JSON.parse((fetch.mock.calls[0][1] as RequestInit).body as string);
    expect(cuerpo.tools.map((t: { function: { name: string } }) => t.function.name)).toContain("buscar_documentos");
    const herramienta = JSON.parse((fetch.mock.calls[1][1] as RequestInit).body as string).messages.at(-1);
    expect(JSON.parse(herramienta.content).documentos[0]).toMatchObject({ id: "d1", pagina: 3 });
  });

  it("modelo: una cifra de un documento que no citó se descarta", async () => {
    const { c } = conDocs([encontrado()]);
    const fetch = respuestasModelo([
      { tool_calls: [
        { id: "t1", type: "function", function: { name: "kpi_periodo", arguments: JSON.stringify({ periodo: "2026-09", comparado: "2026-08" }) } },
        { id: "t2", type: "function", function: { name: "buscar_documentos", arguments: JSON.stringify({ consulta: "lluvias" }) } },
      ] },
      { content: JSON.stringify({ texto: "Las lluvias bajan 15% la frecuencia.", hipotesis: [], visuales: [], citas: [] }) },
    ]);
    const r = await responder("¿Por qué cayó?", [], c, { apiKey: "test", modelo: "m", fetch });
    expect(r.texto).not.toContain("15%");
    expect(r.evidencia.advertencias[0]).toMatch(/\(15\)/);
  });
});
