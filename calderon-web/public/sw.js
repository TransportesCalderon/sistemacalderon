/* IronTrack · Migración 238: recibe las alertas del teléfono y abre la pantalla al tocarlas.
   Migración 306: cada una queda pendiente hasta que se abre y el ícono de la app muestra cuántas hay. */
/* 11/12/2026: la página de entrada (el logo animado) y su ícono quedan guardados en el teléfono para que aparezcan
   al instante, sin esperar a la red. Se usa lo guardado y se renueva por detrás. Nada más pasa por acá. */
// 15/12/2026: entrada-3, para que el teléfono tire los íconos viejos (borrosos) y guarde los nuevos
const ENTRADA = 'irontrack-entrada-4';
const DE_ENTRADA = ['/abrir.html', '/icono-192.png', '/icono-512.png'];
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches
      .open(ENTRADA)
      .then((c) => c.addAll(DE_ENTRADA))
      .catch(() => undefined),
  );
});
// 15/12/2026: al activarse borra las entradas guardadas viejas (con los íconos anteriores)
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('irontrack-entrada-') && k !== ENTRADA).map((k) => caches.delete(k))))
      .catch(() => undefined)
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin || !DE_ENTRADA.includes(url.pathname)) return;
  e.respondWith(
    caches.open(ENTRADA).then((c) =>
      c.match(url.pathname).then((guardado) => {
        const deLaRed = fetch(e.request)
          .then((r) => {
            if (r.ok) c.put(url.pathname, r.clone());
            return r;
          })
          .catch(() => guardado);
        return guardado || deLaRed;
      }),
    ),
  );
});

/* 18/12/2026 · Modo guía, etapa 3 (sin señal). Para que la guía del chofer siga andando en la cordillera:
   · /mi-viaje y los archivos de la app (/_next/static, que nunca cambian de contenido) quedan guardados: si el teléfono
     recarga la página sin señal, abre lo último que vio.
   · Los pedazos del mapa (OpenStreetMap) que el teléfono ya mostró quedan guardados 30 días: sin señal se ven los de
     las zonas por las que ya pasó. Con señal se piden siempre a la red (no se baja el mapa por adelantado: las reglas
     de OpenStreetMap no lo permiten). */
const APP = 'irontrack-app-1';
const MAPA = 'irontrack-mapa-1';
const MAX_APP = 400;
const MAX_MAPA = 4000;
const MAPA_DIAS = 30;
const PAGINAS_SIN_SENAL = ['/mi-viaje'];
let guardadosDesdeRecorte = 0;

/** Deja los más nuevos (las claves salen en el orden en que se guardaron). */
function recortar(nombre, max) {
  return caches.open(nombre).then((c) =>
    c.keys().then((ks) => Promise.all(ks.slice(0, Math.max(0, ks.length - max)).map((k) => c.delete(k)))),
  );
}

function conTiempo(promesa, ms) {
  return new Promise((ok, mal) => {
    const t = setTimeout(() => mal(new Error('sin respuesta')), ms);
    promesa.then(
      (r) => {
        clearTimeout(t);
        ok(r);
      },
      (e) => {
        clearTimeout(t);
        mal(e);
      },
    );
  });
}

/** Primero la red; si no hay señal (o tarda), lo guardado. */
function redYDespuesGuardado(e, nombre, max, ms, guardar) {
  return caches.open(nombre).then((c) =>
    conTiempo(fetch(e.request), ms)
      .then((r) => {
        if (guardar(r)) {
          // Se guarda una copia con la fecha en que se guardó (los encabezados del mapa no la dejan leer)
          const copia = r
            .clone()
            .blob()
            .then((b) => new Response(b, { status: r.status, headers: { 'content-type': r.headers.get('content-type') || '', 'x-guardado': String(Date.now()) } }));
          e.waitUntil(
            copia.then((x) => c.put(e.request, x)).then(() => {
              guardadosDesdeRecorte += 1;
              if (guardadosDesdeRecorte >= 50) {
                guardadosDesdeRecorte = 0;
                return recortar(nombre, max);
              }
              return undefined;
            }).catch(() => undefined),
          );
        }
        return r;
      })
      .catch(() =>
        c.match(e.request, { ignoreVary: true, ignoreSearch: nombre === APP }).then((g) => {
          if (!g) return Response.error();
          // El mapa guardado vale 30 días
          const fecha = Number(g.headers.get('x-guardado'));
          if (nombre === MAPA && fecha && Date.now() - fecha > MAPA_DIAS * 86400000) return Response.error();
          return g;
        }),
      ),
  );
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  // Pedazos del mapa
  if (url.hostname === 'tile.openstreetmap.org') {
    e.respondWith(redYDespuesGuardado(e, MAPA, MAX_MAPA, 8000, (r) => r.ok && r.type !== 'opaque'));
    return;
  }
  if (url.origin !== self.location.origin) return;
  // Archivos de la app: no cambian nunca (cada versión tiene otro nombre): primero lo guardado
  if (url.pathname.startsWith('/_next/static/')) {
    e.respondWith(
      caches.open(APP).then((c) =>
        c.match(e.request).then(
          (g) =>
            g ||
            fetch(e.request).then((r) => {
              if (r.ok) e.waitUntil(c.put(e.request, r.clone()).then(() => recortar(APP, MAX_APP)).catch(() => undefined));
              return r;
            }),
        ),
      ),
    );
    return;
  }
  // La pantalla del chofer (no las consultas internas de Next, que llevan _rsc)
  if (e.request.mode === 'navigate' && PAGINAS_SIN_SENAL.includes(url.pathname) && !url.searchParams.has('_rsc')) {
    e.respondWith(redYDespuesGuardado(e, APP, MAX_APP, 6000, (r) => r.ok && !r.redirected && (r.headers.get('content-type') || '').includes('text/html')));
  }
});

/** El número rojo del ícono (iPhone con la app instalada y Chrome/Edge de computadora; en Android lo pone el teléfono). */
function ponerNumero(n) {
  const nav = self.navigator;
  if (typeof n !== 'number' || !nav || !('setAppBadge' in nav)) return Promise.resolve();
  return (n > 0 ? nav.setAppBadge(n) : nav.clearAppBadge()).catch(() => undefined);
}

/** Avisa a las pantallas abiertas que cambiaron las notificaciones sin revisar. */
function avisarPantallas() {
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((lista) => {
    for (const c of lista) c.postMessage({ tipo: 'notificaciones' });
  });
}

self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { cuerpo: e.data ? e.data.text() : '' };
  }
  // Migración 478: alerta crítica (la url trae ?critica=ID). Una sola notificación por alerta que vuelve a sonar cada
  // minuto (renotify), queda fija y trae el botón «Me encargo».
  const critica = /[?&]critica=(\d+)/.exec(d.url || '');
  e.waitUntil(
    Promise.all([
      self.registration.showNotification(d.titulo || 'IronTrack', {
        body: d.cuerpo || '',
        icon: '/icono-192.png',
        badge: '/icono-192.png',
        tag: critica ? 'critica-' + critica[1] : d.etiqueta || undefined,
        renotify: !!critica,
        requireInteraction: !!d.urgente || !!critica,
        vibrate: critica ? [700, 200, 700, 200, 700, 200, 700] : d.urgente ? [300, 100, 300, 100, 300] : [200],
        actions: critica ? [{ action: 'encargo', title: 'Me encargo' }] : [],
        data: { url: d.url || '/hoy', id: d.id || null, critica: critica ? Number(critica[1]) : null },
      }),
      ponerNumero(d.pendientes),
      avisarPantallas(),
    ]),
  );
});

/** Al tocarla queda vista: la base la marca con la sesión del teléfono y dice cuántas quedan. */
function marcarVista(id) {
  if (!id) return Promise.resolve();
  return fetch('/api/notificaciones/vista', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
    credentials: 'same-origin',
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => (j && typeof j.pendientes === 'number' ? ponerNumero(j.pendientes) : undefined))
    .then(avisarPantallas)
    .catch(() => undefined);
}

/** Migración 478: «Me encargo» desde la notificación, sin abrir la app. */
function meEncargo(alerta) {
  return fetch('/api/alertas/me-encargo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ alerta }),
    credentials: 'same-origin',
  })
    .then((r) => r.json().then((j) => ({ ok: r.ok && j && j.ok, j })))
    .catch(() => ({ ok: false, j: null }));
}

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const datos = e.notification.data || {};
  if (e.action === 'encargo' && datos.critica) {
    e.waitUntil(
      Promise.all([marcarVista(datos.id), meEncargo(datos.critica)]).then(([, r]) =>
        self.registration.showNotification(r.ok ? 'Listo: te estás encargando' : 'No se pudo tomar la alerta', {
          body: r.ok
            ? r.j && r.j.yaTomada
              ? 'Ya se estaba encargando ' + (r.j.por || 'otra persona') + '.'
              : 'Dejó de sonar para todos. Seguila en Alertas.'
            : 'Abrí la app y tocá «Me encargo».',
          icon: '/icono-192.png',
          badge: '/icono-192.png',
          tag: 'critica-' + datos.critica,
          renotify: false,
          silent: true,
          data: { url: datos.url || '/anomalias/alertas', id: null, critica: null },
        }),
      ),
    );
    return;
  }
  const url = new URL(datos.url || '/hoy', self.location.origin).href;
  e.waitUntil(
    Promise.all([
      marcarVista(datos.id),
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((lista) => {
        for (const c of lista) {
          if (c.url.startsWith(self.location.origin) && 'navigate' in c) return c.focus().then(() => c.navigate(url));
        }
        return self.clients.openWindow(url);
      }),
    ]),
  );
});
