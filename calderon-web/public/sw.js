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
  e.waitUntil(
    Promise.all([
      self.registration.showNotification(d.titulo || 'IronTrack', {
        body: d.cuerpo || '',
        icon: '/icono-192.png',
        badge: '/icono-192.png',
        tag: d.etiqueta || undefined,
        requireInteraction: !!d.urgente,
        vibrate: d.urgente ? [300, 100, 300, 100, 300] : [200],
        data: { url: d.url || '/hoy', id: d.id || null },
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

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const datos = e.notification.data || {};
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
