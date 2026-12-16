import { createSupabaseServerClient } from '@/server/supabase/server';

/**
 * Migración 478 · «Me encargo» de una alerta crítica: corta el aviso que se repite cada minuto (para todos) y, si la
 * persona puede revisar alertas, la deja «en revisión» a su nombre. La llaman la ventana roja de la app y el botón de la
 * notificación del teléfono (public/sw.js), con la sesión de quien la toca. Quién puede lo decide la base.
 */
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  let alerta = 0;
  try {
    alerta = Number(((await request.json()) as { alerta?: unknown } | null)?.alerta);
  } catch {
    alerta = 0;
  }
  if (!Number.isSafeInteger(alerta) || alerta <= 0) return Response.json({ ok: false, error: 'Falta la alerta.' }, { status: 400 });
  const db = await createSupabaseServerClient();
  const { data, error } = await db.schema('ana').rpc('fn_me_encargo', { p_alerta: alerta });
  if (error) return Response.json({ ok: false, error: error.message || 'No se pudo.' }, { status: 400 });
  const r = (data ?? {}) as unknown as { ya_tomada?: boolean; por?: string | null };
  return Response.json({ ok: true, yaTomada: r.ya_tomada === true, por: r.por ?? null }, { headers: { 'Cache-Control': 'no-store' } });
}
