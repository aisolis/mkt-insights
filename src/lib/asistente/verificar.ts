/**
 * "La IA interpreta, no inventa datos": toda cifra que escriba el modelo debe salir de los resultados de las
 * consultas (resúmenes y hechos ya formateados). Se toleran redondeos: una cifra vale si coincide con alguna de
 * las consultas a la precisión más gruesa de las dos (8.35 ≈ 8.4, 7 ≈ 6.9; 7.2 ≠ 6.9). Además:
 * - Coma o punto decimal: "6,9%" es 6.9; una coma seguida de grupos de tres dígitos es de miles ("15,867").
 * - Unidad: un porcentaje solo vale contra porcentajes y un monto en lempiras nunca contra un porcentaje.
 * - Signo: si el texto trae signo ("−L 8.4 M", "+2.8%"), la cifra de la consulta debe tener ese signo o ninguno.
 *   Sin signo, un "subió"/"cayó" pegado a la cifra no puede contradecir el signo de todas las que coinciden.
 * - Se permiten años y enteros chicos (≤ 31) sueltos ("15 de octubre", "top 10"), no con unidad ("L 25 M", "20%").
 * - Los códigos (ruta "127 - …", producto "(1001)", ids "c1", "400G") no son cifras: ni se verifican ni verifican.
 *   Un entero suelto que es el código de una ruta o un producto de las consultas sí pasa ("las rutas 533 y 144").
 * Las cifras de un documento valen solo si el modelo lo citó.
 */
export type Unidad = "pct" | "lempiras" | "otra" | "codigo";
export type Cifra = { valor: number; decimales: number; signo: -1 | 0 | 1; unidad: Unidad };
type Hallada = Cifra & { texto: string; suelta: boolean; sentido: -1 | 0 | 1 };

const NUMERO = /\d+(?:[.,]\d+)*/g;
// Lo que sigue a "subió"/"cayó" antes de la cifra. Sin "de"/"a"/"hasta": "cayó de 10% a 5%" habla de niveles.
const NEXO = String.raw`\s+(?:(?:un|una|unos|unas|casi|apenas|cerca de|alrededor de|en)\s+)*$`;
const SUBE = new RegExp(String.raw`(?:^|[^\p{L}])(?:subi[oó]|subieron|sube|creci[oó]|crecieron|crece|aument[oó]|aumentaron|aumenta)${NEXO}`, "iu");
const BAJA = new RegExp(String.raw`(?:^|[^\p{L}])(?:cay[oó]|cayeron|cae|baj[oó]|bajaron|baja|disminuy[oó]|disminuyeron|disminuye|retrocedi[oó])${NEXO}`, "iu");

/** "15,867" → 15867; "6,9" → 6.9; "1,344.1" → 1344.1; "1.234,5" → 1234.5. Null si no se entiende. */
function leer(s: string): { valor: number; decimales: number } | null {
  const comas = s.split(",").length - 1, puntos = s.split(".").length - 1;
  const grupos3 = (sep: string) => s.split(sep).slice(1).every((g) => g.length === 3);
  let decimal: "," | "." | null;
  if (comas && puntos) decimal = s.lastIndexOf(",") > s.lastIndexOf(".") ? "," : ".";
  else if (comas) decimal = grupos3(",") ? null : comas === 1 ? "," : null;
  else if (puntos) decimal = puntos > 1 && grupos3(".") ? null : ".";
  else decimal = null;
  const miles = decimal === "," ? "." : decimal === "." ? "," : /[.,]/g;
  const normal = s.replace(typeof miles === "string" ? new RegExp(`\\${miles}`, "g") : miles, "").replace(",", ".");
  const valor = Number(normal);
  if (!Number.isFinite(valor)) return null;
  return { valor, decimales: normal.includes(".") ? normal.split(".")[1].length : 0 };
}

/**
 * Cifras de un texto con su signo y unidad; deja fuera los códigos. Con `conCodigos` (las fuentes), los códigos de
 * ruta y de producto salen marcados con la unidad "codigo": no valen como cifra, solo para reconocer el mismo código
 * escrito suelto en el texto.
 */
function hallar(texto: string, conCodigos = false): Hallada[] {
  const out: Hallada[] = [];
  const codigo = (s: string) => {
    if (conCodigos && /^\d+$/.test(s)) out.push({ valor: Number(s), decimales: 0, signo: 0, unidad: "codigo", texto: s, suelta: false, sentido: 0 });
  };
  for (const m of texto.matchAll(NUMERO)) {
    const antes = texto.slice(0, m.index), despues = texto.slice(m.index + m[0].length);
    // Pegada a letras es un código ("c1", "[d1]", "S1", "400G"), salvo "L8.4" o "8.4M".
    const letrasDespues = /^\p{L}+/u.exec(despues)?.[0];
    if (/\p{L}$/u.test(antes) && !/(?<!\p{L})(?:L|Lps)$/u.test(antes)) continue;
    if (letrasDespues && !/^(?:M|k|mil|millones?|kg|t)$/.test(letrasDespues)) continue;
    // Ruta "127 - EL PARAÍSO", "ruta 127", "código 1001" o un código de producto "(1001)".
    if (/^\s+-\s+\p{Lu}/u.test(despues)) { codigo(m[0]); continue; }
    if (/(?:^|[^\p{L}])(?:rutas?|c[oó]digos?|productos?|art[ií]culos?|sku)\s+(?:#\s*)?$/iu.test(antes)) continue;
    if (/\($/.test(antes) && /^\)/.test(despues) && /^\d{3,}$/.test(m[0])) { codigo(m[0]); continue; }
    const c = leer(m[0]);
    if (!c) continue;
    // Signo pegado a la cifra o a la "L" ("−L 8.4 M"), y no un guion entre cifras ("2025-09", "5-10%").
    const conL = /(?<![\p{L}\p{N}])([−+-]?)(?:L|Lps)\.?\s?$/u.exec(antes);
    const sinL = conL ? null : /(?<![\p{L}\p{N}])([−+-])$/u.exec(antes);
    const s = (conL ?? sinL)?.[1] ?? "";
    const signo = s === "+" ? 1 : s ? -1 : 0;
    const previo = antes.slice(0, (conL ?? sinL)?.index ?? antes.length);
    const pct = /^\s?(?:%|por\s?ciento)/i.test(despues);
    const lempiras = !!conL || /^\s?(?:M|mil|millones?)?\s?(?:de\s)?lempiras/i.test(despues);
    const magnitud = /^\s?(?:M|k|mil|millones?|puntos?|pp|kg|t)(?![\p{L}\p{N}])/u.test(despues);
    const unidad: Unidad = pct ? "pct" : lempiras ? "lempiras" : "otra";
    out.push({
      ...c, signo, unidad, texto: m[0],
      suelta: unidad === "otra" && !magnitud && !signo,
      sentido: SUBE.test(previo) ? 1 : BAJA.test(previo) ? -1 : 0,
    });
  }
  return out;
}

/** Textos de las fuentes: solo valores (las claves y los ids de un objeto no son cifras). */
function textos(x: unknown): string[] {
  if (typeof x === "string") return [x];
  if (typeof x === "number") return [String(x)];
  if (Array.isArray(x)) return x.flatMap(textos);
  if (x && typeof x === "object") return Object.values(x).flatMap(textos);
  return [];
}

export function cifrasPermitidas(fuentes: unknown[]): Cifra[] {
  return textos(fuentes).flatMap((s) => hallar(s, true)).map(({ valor, decimales, signo, unidad }) => ({ valor, decimales, signo, unidad }));
}

/** Coinciden si la diferencia cabe en media unidad del último decimal de la cifra menos precisa. */
function coincide(a: Cifra, b: Cifra) {
  const tolerancia = 0.5 * 10 ** -Math.min(a.decimales, b.decimales);
  return Math.abs(a.valor - b.valor) <= tolerancia + 1e-9;
}

/** Un porcentaje solo contra porcentajes; lempiras contra cualquier cosa menos porcentajes; sin unidad, contra todo. */
function compatible(texto: Unidad, permitida: Unidad) {
  if (permitida === "codigo") return false; // un código de las fuentes nunca vale como cifra
  return texto === "pct" ? permitida === "pct" : texto === "lempiras" ? permitida !== "pct" : true;
}

/**
 * Cifras del texto que no salen de las consultas. Vacío = verificado. Con varios textos (texto e hipótesis) se
 * revisa cada uno por separado, para que el signo o el verbo de uno no se pegue a la cifra del siguiente.
 */
export function cifrasNoVerificadas(texto: string | string[], permitidas: Cifra[]): string[] {
  const malas: string[] = [];
  for (const c of [texto].flat().flatMap((s) => hallar(s))) {
    // Días, cantidades chicas y años sueltos pasan; con unidad o signo ("15%", "L 25 M", "−3") se verifican.
    if (c.suelta && c.decimales === 0 && Number.isInteger(c.valor) && (c.valor <= 31 || (c.valor >= 2000 && c.valor <= 2100))) continue;
    // El código de una ruta o un producto de las consultas, escrito suelto ("rutas vecinas (533, 144, 520)").
    if (c.suelta && c.decimales === 0 && permitidas.some((p) => p.unidad === "codigo" && p.valor === c.valor)) continue;
    const iguales = permitidas.filter((p) => compatible(c.unidad, p.unidad) && coincide(c, p));
    // Una cifra sin signo en la consulta (actual, participación) no dice el sentido: no contradice ninguno.
    const conSigno = c.signo ? iguales.filter((p) => p.signo === c.signo || p.signo === 0) : iguales;
    const contradice = !c.signo && c.sentido !== 0 && conSigno.every((p) => p.signo === -c.sentido);
    if (!conSigno.length || contradice) malas.push(c.texto);
  }
  return [...new Set(malas)];
}
