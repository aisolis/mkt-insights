import { describe, expect, it } from "vitest";
import { celdaCsv } from "@/lib/csv";

describe("celdaCsv", () => {
  it("deja igual el texto normal y las cifras, también las negativas", () => {
    expect(celdaCsv("103 - WALMART ZC")).toBe("103 - WALMART ZC");
    expect(celdaCsv("1234.56")).toBe("1234.56");
    expect(celdaCsv("-1234.56")).toBe("-1234.56");
  });

  it("pone comillas cuando hay comas, comillas o saltos de línea", () => {
    expect(celdaCsv("PV COPÁN, OCOTEPEQUE")).toBe('"PV COPÁN, OCOTEPEQUE"');
    expect(celdaCsv('Ruta "norte"')).toBe('"Ruta ""norte"""');
  });

  it("un texto que Excel leería como fórmula va con apóstrofo", () => {
    expect(celdaCsv("=HYPERLINK(\"http://malo\",\"clic\")")).toBe("\"'=HYPERLINK(\"\"http://malo\"\",\"\"clic\"\")\"");
    expect(celdaCsv("+SUM(A1)")).toBe("'+SUM(A1)");
    expect(celdaCsv("@cmd")).toBe("'@cmd");
    expect(celdaCsv("-2+3")).toBe("'-2+3");
  });
});
