"use client"; // Los límites de error de Next son componentes de cliente.

/**
 * Si una lectura de la página falla (por ejemplo la versión vigente con la que se calculan las alertas), se muestra esto
 * en vez de las cargas sin alertas: una carga no debe verse limpia porque no se pudo comparar. En producción el
 * mensaje real no llega al navegador; queda en el log del servidor con el código `digest`.
 */
export default function ErrorCargas({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  return (
    <section role="alert" className="max-w-prose space-y-2 border border-red-300 bg-red-50 p-4 text-sm text-red-900">
      <p className="font-semibold">No se pudo leer la información de Cargas.</p>
      <p>
        Puede ser un corte momentáneo con la base de datos. Pulsa Reintentar; si estabas revisando una carga, no la apruebes
        ni publiques hasta que la página cargue bien, porque sus alertas no se pudieron calcular.
      </p>
      {digest && <p className="text-xs text-red-800">Código para soporte: {digest}</p>}
      <button type="button" onClick={() => retry()}
        className="inline-flex min-h-8 items-center border border-neutral-300 bg-white px-3 py-1 text-sm font-medium text-neutral-900 hover:bg-neutral-50">
        Reintentar
      </button>
    </section>
  );
}
