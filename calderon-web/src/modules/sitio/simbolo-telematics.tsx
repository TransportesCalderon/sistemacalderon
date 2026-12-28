// Símbolo de IronTrack Telematics (opción G, elegida el 17/12/2026):
// un punto naranja con dos ondas de cada lado. Las ondas toman el color del texto (currentColor).
export function SimboloTelematics({ className, punto = '#f07c1b' }: { className?: string; punto?: string }) {
  return (
    <svg
      viewBox="26 26 148 148"
      className={className}
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeWidth={13}
      strokeLinecap="round"
    >
      <path d="M126.05 78.14 A34 34 0 0 1 126.05 121.86" />
      <path d="M73.95 78.14 A34 34 0 0 0 73.95 121.86" />
      <path d="M150.56 56.79 A66 66 0 0 1 150.56 143.21" />
      <path d="M49.44 56.79 A66 66 0 0 0 49.44 143.21" />
      <circle cx="100" cy="100" r="19" fill={punto} stroke="none" />
    </svg>
  );
}
