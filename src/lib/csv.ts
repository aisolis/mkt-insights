/**
 * Una celda de CSV que se va a abrir en Excel: con comillas cuando hace falta y sin fórmulas. Un texto que empiece con
 * = + - @ (o tabulador o retorno) se ejecutaría como fórmula al abrir el archivo; va precedido de '. Las cifras
 * completas (signo, dígitos y punto) se dejan tal cual para que Excel las lea como números.
 */
export function celdaCsv(v: string): string {
  const s = /^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
