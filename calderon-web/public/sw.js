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
