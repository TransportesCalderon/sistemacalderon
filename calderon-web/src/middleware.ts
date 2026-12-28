import { NextResponse, type NextRequest } from 'next/server';
import { actualizarSesion } from '@/server/supabase/middleware';
import { decodificarClaims, identidadDesdeClaims } from '@/modules/core/auth/claims';
import { esRutaPublica, esRutaSinPantalla, pantallaDeRuta } from '@/modules/core/navigation/rutas';
import { can, permisosDe } from '@/modules/core/permissions/resolver';
import { destinoDelCliente } from '@/modules/cliente/domain/seguimiento';
import { HOSTS_SITIO, URL_SISTEMA } from '@/modules/sitio/contenido';

/**
 * Capa 1 de permisos (arquitectura §7): refresca la sesión de Supabase y aplica la
 * guardia gruesa ruta → pantalla. La verificación fina (incluido el parámetro de
 * visibilidad de alertas de Gerencia) la repite cada página con requirePermiso().
 */
export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // 07/12/2026 · Página pública: irontrack.com.ar muestra la página de IronTrack y el sistema queda en app.irontrack.com.ar.
  // /api sigue respondiendo en los dos (la base llama a /api/publico/...).
  const host = (request.headers.get('host') ?? '').split(':')[0]?.toLowerCase() ?? '';
  // 17/12/2026 · Páginas por solución: /soluciones y /soluciones/<slug> muestran /sitio/soluciones/... en cualquier
  // dominio (en el del sistema también, para que los enlaces de /sitio no manden al login).
  if (pathname === '/soluciones' || pathname.startsWith('/soluciones/')) {
    return NextResponse.rewrite(new URL(`/sitio${pathname}${search}`, request.url));
  }
  if ((HOSTS_SITIO as readonly string[]).includes(host) && !pathname.startsWith('/api/')) {
    if (pathname === '/') return NextResponse.rewrite(new URL('/sitio', request.url));
    if (pathname === '/sitio') return NextResponse.redirect(new URL('/', request.url), 308);
    if (pathname.startsWith('/sitio/soluciones')) return NextResponse.redirect(new URL(pathname.slice('/sitio'.length) + search, request.url), 308);
    return NextResponse.redirect(`${URL_SISTEMA}${pathname}${search}`, 308);
  }

  const sesion = await actualizarSesion(request);

  /** Redirige conservando las cookies que Supabase haya refrescado. */
  const redirigir = (destino: string) => {
    const url = request.nextUrl.clone();
    const [ruta, query] = destino.split('?');
    url.pathname = ruta ?? '/';
    url.search = query ? `?${query}` : '';
    const respuesta = NextResponse.redirect(url);
    for (const cookie of sesion.response().cookies.getAll()) respuesta.cookies.set(cookie);
    return respuesta;
  };

  if (esRutaPublica(pathname)) {
    if (sesion.user && pathname === '/login') return redirigir('/');
    return sesion.response();
  }

  if (!sesion.user) {
    return redirigir(`/login?next=${encodeURIComponent(pathname + search)}`);
  }

  const identidad = identidadDesdeClaims(sesion.accessToken ? decodificarClaims(sesion.accessToken) : null);

  // Migración 288: el usuario de un cliente solo entra a su seguimiento (el mapa con sus cargas)
  if (identidad?.rolBd === 'tc_cliente') {
    const destino = destinoDelCliente(pathname);
    return destino ? redirigir(destino) : sesion.response();
  }

  if (pathname === '/' || esRutaSinPantalla(pathname)) return sesion.response();

  if (!identidad) return redirigir('/sin-acceso?motivo=vinculo');

  const pantalla = pantallaDeRuta(pathname);
  if (pantalla) {
    // Permisivo con el parámetro de Gerencia: la página aplica el valor real.
    const permisos = permisosDe(identidad.rolesApp, { gerenciaDetalleAlertas: 'detalle' });
    if (!can(permisos, `${pantalla}:ver`)) return redirigir('/sin-acceso?motivo=permiso');
  }

  return sesion.response();
}

// Migración 238: sw.js (alertas del teléfono) y manifest.webmanifest (instalar) no pasan por la sesión
// 11/12/2026: abrir.html (el logo animado al abrir la aplicación instalada) tampoco: tiene que salir al instante
// 15/12/2026: /api/publico/ (lo que llama la base: avisos, correo, cotizaciones) tampoco: no usa la sesión del navegador
// y cada llamada gastaba procesamiento en refrescarla.
// 16/12/2026: el video de la página pública (.mp4) y sus subtítulos (.vtt) tampoco: sin esto, en irontrack.com.ar
// el middleware los mandaba a app.irontrack.com.ar y de ahí al login.
export const config = {
  matcher: ['/((?!_next/static|_next/image|api/publico/|favicon.ico|sw.js|abrir.html|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|mp4|vtt)$).*)'],
};
