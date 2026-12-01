"use client";
import { useEffect, useState } from "react";

export type Producto = { codigo: string; descripcion: string };

/**
 * Catálogo de productos del filtro, cargado una vez en el navegador desde /api/filtros/productos y guardado en
 * memoria entre navegaciones: así no viaja en cada cambio de filtro. `clave` la arma el servidor con la versión, la
 * persona y su ámbito (lib/dashboard/catalogo.ts): si cambia cualquiera (otra versión publicada, otra cuenta en la
 * misma pestaña tras salir y entrar, otro ámbito), se descarta lo guardado y se vuelve a pedir. Solo se guarda una
 * lista a la vez. La carga corre solo en el navegador (useEffect): en el servidor este módulo no guarda nada.
 */
let enCurso: { clave: string; promesa: Promise<Producto[]> } | null = null;
let listo: { clave: string; productos: Producto[] } | null = null;

function cargar(clave: string): Promise<Producto[]> {
  if (enCurso?.clave === clave) return enCurso.promesa;
  listo = null;
  const promesa = fetch("/api/filtros/productos", { cache: "no-store", credentials: "same-origin" })
    .then((r) => {
      if (!r.ok) throw new Error(`productos: ${r.status}`);
      return r.json() as Promise<{ productos: Producto[] }>;
    })
    .then(({ productos }) => {
      if (enCurso?.clave === clave) listo = { clave, productos };
      return productos;
    });
  enCurso = { clave, promesa };
  // Un fallo no se queda guardado: el siguiente montaje lo vuelve a intentar.
  promesa.catch(() => { if (enCurso?.promesa === promesa) enCurso = null; });
  return promesa;
}

/**
 * La lista para el filtro. Mientras llega (la primera vez), solo el producto elegido, para que el campo siga
 * mostrando su nombre; si la carga falla, se queda así y el filtro sigue mostrando la selección actual.
 */
export function useProductos(clave: string, elegido: Producto | null): Producto[] {
  const [estado, setEstado] = useState(() => (listo?.clave === clave ? listo : null));
  useEffect(() => {
    let vivo = true;
    cargar(clave).then(
      (productos) => { if (vivo) setEstado((e) => (e?.clave === clave ? e : { clave, productos })); },
      (e) => console.error("filtro de productos:", e),
    );
    return () => { vivo = false; };
  }, [clave]);
  if (estado?.clave === clave) return estado.productos;
  return elegido ? [elegido] : [];
}
