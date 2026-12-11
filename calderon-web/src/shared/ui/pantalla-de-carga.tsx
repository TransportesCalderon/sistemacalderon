import { IconoIronTrack } from '@/shared/ui/marca/marca';
import estilos from './pantalla-de-carga.module.css';

/**
 * 10/12/2026 · Lo que se ve mientras abre la aplicación o carga una pantalla entera: el escudo de IronTrack con las
 * ondas de señal saliendo del punto naranja, en vez del logo quieto. Solo CSS (no espera a que cargue el JavaScript)
 * y respeta «reducir movimiento».
 */
export function PantallaDeCarga() {
  return (
    <div className={estilos.pantalla} role="status" aria-label="Cargando IronTrack">
      <div className={estilos.escudo}>
        <span className={estilos.onda} aria-hidden />
        <span className={estilos.onda} aria-hidden />
        <span className={estilos.onda} aria-hidden />
        <IconoIronTrack className={estilos.icono} />
      </div>
      <p className={estilos.nombre} aria-hidden>
        Iron<span>Track</span>
      </p>
      <div className={estilos.puntos} aria-hidden>
        <i />
        <i />
        <i />
      </div>
    </div>
  );
}
