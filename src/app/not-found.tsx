import Link from "next/link";

/** Dirección que no existe (fuera del marco: puede llegar alguien sin sesión). */
export default function NoEncontrada() {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <section className="max-w-prose space-y-2 border border-neutral-200 bg-white p-4 text-sm">
        <h1 className="font-semibold">Esta página no existe.</h1>
        <p>Puede que la dirección esté mal escrita o que el enlace sea viejo.</p>
        <Link href="/" className="inline-block text-neutral-700 underline underline-offset-2">Ir a Inicio</Link>
      </section>
    </main>
  );
}
