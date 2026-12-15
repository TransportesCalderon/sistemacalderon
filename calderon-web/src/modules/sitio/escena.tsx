/**
 * Ilustración de la portada: un camión cruzando la cordillera al amanecer. Dibujada en SVG (no es una foto),
 * así no pesa y no hay patentes ni personas. Si algún día hay fotos propias, se reemplaza este componente.
 */
export function Escena({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 640 520" className={className} role="img" aria-label="Un camión cruzando la cordillera al amanecer" preserveAspectRatio="xMidYMax slice">
      <defs>
        <linearGradient id="esc-cielo" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#CFE4FA" />
          <stop offset="0.55" stopColor="#FCE9D2" />
          <stop offset="1" stopColor="#FFD9A8" />
        </linearGradient>
        <linearGradient id="esc-lejos" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#9DB7D6" />
          <stop offset="1" stopColor="#C4D4E8" />
        </linearGradient>
        <linearGradient id="esc-medio" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5F84B4" />
          <stop offset="1" stopColor="#8AA6CB" />
        </linearGradient>
        <linearGradient id="esc-cerca" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1F4472" />
          <stop offset="1" stopColor="#163357" />
        </linearGradient>
      </defs>

      <rect width="640" height="520" fill="url(#esc-cielo)" />
      <circle cx="470" cy="210" r="46" fill="#FFF3DC" />
      <circle cx="470" cy="210" r="74" fill="#FFF3DC" opacity="0.35" />

      {/* Cordillera: tres planos */}
      <path d="M0 300 L70 235 L120 270 L190 180 L250 250 L310 205 L380 265 L450 190 L520 255 L580 215 L640 260 L640 520 L0 520 Z" fill="url(#esc-lejos)" />
      <path d="M190 180 L214 207 L200 203 L188 215 L178 196 Z M450 190 L476 220 L458 214 L446 226 L436 207 Z" fill="#FFFFFF" opacity="0.85" />
      <path d="M0 350 L90 285 L150 325 L240 250 L320 330 L400 275 L480 335 L560 280 L640 330 L640 520 L0 520 Z" fill="url(#esc-medio)" />
      <path d="M240 250 L262 276 L248 272 L238 284 L228 264 Z" fill="#FFFFFF" opacity="0.7" />
      <path d="M0 410 L110 350 L210 395 L330 340 L440 400 L540 355 L640 395 L640 520 L0 520 Z" fill="url(#esc-cerca)" />

      {/* Ruta */}
      <path d="M0 452 L640 452 L640 520 L0 520 Z" fill="#0E2440" />
      <path d="M0 452 L640 452" stroke="#2C4A72" strokeWidth="2" />
      <path d="M0 486 H640" stroke="#F3B25E" strokeWidth="3" strokeDasharray="34 26" opacity="0.9" />

      {/* Camión con semi */}
      <g transform="translate(14 384) scale(0.86)">
        <ellipse cx="170" cy="92" rx="190" ry="7" fill="#06162B" opacity="0.45" />
        {/* Semi */}
        <rect x="0" y="6" width="238" height="64" rx="6" fill="#FFFFFF" />
        <rect x="0" y="6" width="238" height="10" rx="5" fill="#E7EEF6" />
        <rect x="0" y="54" width="238" height="16" fill="#F07C1B" />
        <path d="M22 26 H140 M22 38 H104" stroke="#D5DFEB" strokeWidth="5" strokeLinecap="round" />
        <rect x="14" y="70" width="210" height="7" fill="#1B2B42" />
        {/* Tractor */}
        <path d="M246 28 H292 Q304 28 310 40 L322 62 V78 H246 Z" fill="#0F5FA8" />
        <path d="M262 36 H290 Q296 36 300 43 L307 56 H262 Z" fill="#CFE4FA" />
        <rect x="246" y="20" width="34" height="10" rx="3" fill="#0B4A84" />
        <rect x="238" y="56" width="10" height="22" fill="#1B2B42" />
        <rect x="316" y="66" width="10" height="8" rx="2" fill="#FFD27A" />
        {/* Ruedas */}
        {[40, 72, 196, 268, 304].map((x) => (
          <g key={x}>
            <circle cx={x} cy="82" r="13" fill="#14233A" />
            <circle cx={x} cy="82" r="5.5" fill="#8FA3BD" />
          </g>
        ))}
      </g>
    </svg>
  );
}

/** Silueta de la cordillera para el pie de los bloques oscuros. */
export function Cordillera({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 1440 160" className={className} aria-hidden preserveAspectRatio="none">
      <path d="M0 160 L0 110 L120 60 L220 105 L360 30 L470 100 L600 55 L740 115 L880 40 L1010 105 L1150 62 L1290 112 L1440 70 L1440 160 Z" fill="#FFFFFF" opacity="0.05" />
      <path d="M0 160 L0 135 L160 95 L300 130 L460 85 L620 135 L800 92 L960 138 L1120 98 L1280 136 L1440 105 L1440 160 Z" fill="#FFFFFF" opacity="0.06" />
    </svg>
  );
}
