"use server";
import { revalidatePath } from "next/cache";
import { requerirGestorCargas } from "@/lib/auth/acceso";
import { subirMetas } from "@/lib/metas/servidor";

export type Estado = { error?: string; ok?: string } | null;

/** Sube la plantilla de metas de venta (G13). Solo admin o aprobador, igual que las cargas. */
export async function subirMetasAccion(_: Estado, form: FormData): Promise<Estado> {
  const usuario = await requerirGestorCargas();
  const archivo = form.get("archivo");
  if (!(archivo instanceof File) || !archivo.size) return { error: "Elige la plantilla de metas (.xlsx o .csv)." };
  const nota = String(form.get("nota") ?? "").trim().slice(0, 300) || null;
  const r = await subirMetas(archivo, nota, usuario.id);
  if (r.error) return { error: r.error };
  revalidatePath("/metas");
  return { ok: r.ok };
}
