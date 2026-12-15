import estilos from './pantalla-de-carga.module.css';

/**
 * 10/12/2026 · Lo que se ve mientras abre la aplicación o carga una pantalla entera: el escudo de IronTrack con la
 * señal encendiéndose, en vez del logo quieto. Solo CSS (no espera a que cargue el JavaScript) y respeta «reducir movimiento».
 * 11/12/2026 · Mismo fondo, tamaño y lugar que el logo quieto que pone el teléfono al abrir: el logo no salta, empieza a moverse.
 * 15/12/2026 · El escudo está dibujado acá (SVG): la imagen de 128 px se veía borrosa al agrandarla. El mismo dibujo
 * está en public/abrir.html: si cambia uno, cambiar el otro.
 * 15/12/2026 · Fondo azul marino y escudo plateado, como los íconos de la aplicación.
 */
export function PantallaDeCarga() {
  return (
    <div className={estilos.pantalla} role="status" aria-label="Cargando IronTrack">
      <div className={estilos.escudo}>
        <svg className={estilos.logo} viewBox="0 0 200 200" aria-hidden>
          <defs>
            <linearGradient id="cg-aro" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#e6e9ee" />
              <stop offset="1" stopColor="#9aa1ab" />
            </linearGradient>
            <linearGradient id="cg-izq" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#f1f3f6" />
              <stop offset="1" stopColor="#aab0b8" />
            </linearGradient>
            <linearGradient id="cg-der" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#c3c8cf" />
              <stop offset="1" stopColor="#8e949d" />
            </linearGradient>
          </defs>
          <path d="M54 27 L18 42 C19 100 44 146 100 181 C156 146 181 100 182 42 L146 27" fill="none" stroke="url(#cg-aro)" strokeWidth="10" strokeMiterlimit="8" />
          <path d="M39 61 L90 86 L90 154 C64 134 46 104 39 61 Z" fill="url(#cg-izq)" />
          <path d="M104 91 L163 62 C162 73 160 83 157 92 L104 118 Z" fill="url(#cg-der)" />
          <path d="M104 131 L152 107 C141 128 125 144 104 154 Z" fill="url(#cg-der)" />
          <circle cx="100" cy="64" r="12.5" fill="#f07c1b" />
          <path className={estilos.arco1} d="M82.3 49.2 A23 23 0 0 1 117.7 49.2" fill="none" stroke="#f07c1b" strokeWidth="8" />
          <path className={estilos.arco2} d="M70.1 38.9 A39 39 0 0 1 129.9 38.9" fill="none" stroke="#f07c1b" strokeWidth="8" />
          <path className={estilos.arco3} d="M58.6 28.1 A55 55 0 0 1 141.4 28.1" fill="none" stroke="#f07c1b" strokeWidth="5" />
        </svg>
      </div>
    </div>
  );
}
