import Link from "next/link";

/** `notFound()` dentro de una pantalla con sesión (por ejemplo, una fila de la bitácora que ya no existe): dentro del marco. */
export default function NoEncontradaApp() {
  return (
    <section className="max-w-prose space-y-2 border border-neutral-200 bg-white p-4 text-sm">
      <h1 className="font-semibold">No encontramos lo que buscas.</h1>
      <p>Puede que ya no exista o que el enlace sea viejo. Elige otra pantalla en el menú.</p>
      <Link href="/" className="inline-block text-neutral-700 underline underline-offset-2">Ir a Inicio</Link>
    </section>
  );
}
