import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Prueba estática (sin base): toda acción de servidor exportada desde un archivo "use server" debe empezar llamando a
 * una guarda de acceso de src/lib/auth/acceso.ts. Una acción de servidor es un endpoint público: cualquiera con la URL
 * puede invocarla, aunque ninguna pantalla la muestre. Hoy la regla se cumple por disciplina; esto la vuelve explícita.
 *
 * La regla es deliberadamente estricta y simple: la PRIMERA sentencia del cuerpo tiene que ser
 *   `await requerirX(...)`  o  `const|let algo = await requerirX(...)`.
 * Si una acción necesita otra forma, que se agregue a EXCEPCIONES con el motivo, no que se afloje la heurística.
 */

const RAIZ = join(__dirname, "..");
const SRC = join(RAIZ, "src");
const ACCESO = join(SRC, "lib", "auth", "acceso.ts");

/**
 * Acciones que, por diseño, corren sin sesión completa. Clave: ruta relativa a la raíz con "/"; valor: nombres.
 * Cada entrada debe seguir existiendo: si se renombra o borra la acción, la prueba avisa para limpiar la lista.
 */
const EXCEPCIONES: Record<string, string[]> = {
  // Login, enlace de invitación/recuperación, clave nueva y 2FA: ocurren ANTES de tener acceso (no puede haber guarda).
  // Cada una valida por su cuenta con Supabase Auth (credenciales, token del enlace o factor TOTP). `salir` cierra la
  // sesión que haya, sin requisito.
  "src/app/(auth)/acciones.ts": ["iniciarSesion", "confirmarEnlace", "definirClave", "pedirRecuperacion", "enrolarTotp", "verificarTotp", "salir"],
};

function fuente(ruta: string) {
  return ts.createSourceFile(ruta, readFileSync(ruta, "utf8"), ts.ScriptTarget.Latest, true, ruta.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

function archivos(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const ruta = join(dir, e.name);
    if (e.isDirectory()) return archivos(ruta);
    return /\.tsx?$/.test(e.name) && !e.name.endsWith(".d.ts") ? [ruta] : [];
  });
}

const directivas = (sentencias: readonly ts.Statement[]) => {
  const fuera: string[] = [];
  for (const s of sentencias) {
    if (!ts.isExpressionStatement(s) || !ts.isStringLiteral(s.expression)) break;
    fuera.push(s.expression.text);
  }
  return fuera;
};

const tieneExport = (n: ts.Node) => ts.canHaveModifiers(n) && !!ts.getModifiers(n)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
const esAsync = (n: ts.Node) => ts.canHaveModifiers(n) && !!ts.getModifiers(n)?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);

/** Guardas: las funciones exportadas de acceso.ts que empiezan con "requerir" (requerirAcceso, requerirAdmin, …). */
const GUARDAS = new Set(
  fuente(ACCESO)
    .statements.filter((s): s is ts.FunctionDeclaration => ts.isFunctionDeclaration(s) && tieneExport(s) && !!s.name?.text.startsWith("requerir"))
    .map((s) => s.name!.text),
);

/** ¿La sentencia es `await G(...)` o `const|let x = await G(...)` con G una guarda? */
function esGuarda(s: ts.Statement | undefined): boolean {
  let expr: ts.Expression | undefined;
  if (s && ts.isExpressionStatement(s)) expr = s.expression;
  else if (s && ts.isVariableStatement(s) && s.declarationList.declarations.length === 1) expr = s.declarationList.declarations[0].initializer;
  if (!expr || !ts.isAwaitExpression(expr) || !ts.isCallExpression(expr.expression)) return false;
  const llamada = expr.expression.expression;
  return ts.isIdentifier(llamada) && GUARDAS.has(llamada.text);
}

type Accion = { nombre: string; problema: string | null };

/** Las exportaciones con valor de un archivo "use server", cada una con su problema (null si empieza con guarda). */
function acciones(sf: ts.SourceFile): Accion[] {
  const fuera: Accion[] = [];
  for (const s of sf.statements) {
    if (ts.isTypeAliasDeclaration(s) || ts.isInterfaceDeclaration(s)) continue;
    if (ts.isFunctionDeclaration(s) && tieneExport(s)) {
      const nombre = s.name?.text ?? "default";
      if (!esAsync(s)) fuera.push({ nombre, problema: "no es async" });
      else fuera.push({ nombre, problema: esGuarda(s.body?.statements[0]) ? null : "no empieza con una guarda" });
    } else if (ts.isVariableStatement(s) && tieneExport(s)) {
      for (const d of s.declarationList.declarations) {
        const nombre = d.name.getText(sf);
        const f = d.initializer;
        if (!f || !(ts.isArrowFunction(f) || ts.isFunctionExpression(f)) || !esAsync(f)) fuera.push({ nombre, problema: "exportación que no es una función async" });
        else fuera.push({ nombre, problema: ts.isBlock(f.body) && esGuarda(f.body.statements[0]) ? null : "no empieza con una guarda" });
      }
    } else if (ts.isExportAssignment(s) || (ts.isExportDeclaration(s) && !s.isTypeOnly)) {
      // `export default x`, `export { a }`, `export * from`: la prueba no los sigue; mejor escribir la acción en sitio.
      fuera.push({ nombre: s.getText(sf).slice(0, 60), problema: "forma de exportación que esta prueba no revisa" });
    }
  }
  return fuera;
}

const todos = archivos(SRC).map((ruta) => ({ ruta: relative(RAIZ, ruta).split(sep).join("/"), sf: fuente(ruta) }));
const deServidor = todos.filter(({ sf }) => directivas(sf.statements).includes("use server"));

describe("acciones de servidor", () => {
  it("las guardas existen en acceso.ts", () => {
    expect([...GUARDAS]).toEqual(expect.arrayContaining(["requerirAcceso", "requerirAdmin"]));
  });

  it("hay archivos \"use server\" que revisar (si no, la búsqueda está rota)", () => {
    expect(deServidor.length).toBeGreaterThan(0);
  });

  it('nadie usa "use server" dentro de una función (esta prueba solo revisa el de archivo)', () => {
    const enLinea: string[] = [];
    for (const { ruta, sf } of todos) {
      const visitar = (n: ts.Node) => {
        if (ts.isBlock(n) && n.parent && ts.isFunctionLike(n.parent) && directivas(n.statements).includes("use server")) enLinea.push(`${ruta}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`);
        ts.forEachChild(n, visitar);
      };
      visitar(sf);
    }
    expect(enLinea).toEqual([]);
  });

  it("cada acción exportada empieza con una guarda de acceso (salvo las excepciones declaradas)", () => {
    const fallas: string[] = [];
    for (const { ruta, sf } of deServidor) {
      const permitidas = new Set(EXCEPCIONES[ruta] ?? []);
      for (const { nombre, problema } of acciones(sf)) {
        if (problema && !permitidas.has(nombre)) fallas.push(`${ruta} → ${nombre}: ${problema} (${[...GUARDAS].join(", ")})`);
      }
    }
    expect(fallas).toEqual([]);
  });

  it("las excepciones siguen existiendo (si no, hay que limpiar la lista)", () => {
    const sobrantes: string[] = [];
    for (const [ruta, nombres] of Object.entries(EXCEPCIONES)) {
      const archivo = deServidor.find((a) => a.ruta === ruta);
      const exportadas = new Set(archivo ? acciones(archivo.sf).map((a) => a.nombre) : []);
      for (const n of nombres) if (!exportadas.has(n)) sobrantes.push(`${ruta} → ${n}`);
    }
    expect(sobrantes).toEqual([]);
  });
});
