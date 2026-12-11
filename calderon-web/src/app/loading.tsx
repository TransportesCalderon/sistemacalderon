import { PantallaDeCarga } from '@/shared/ui/pantalla-de-carga';

/** Mientras abre la aplicación (o carga una pantalla entera): el logo animado, no la imagen quieta. */
export default function Cargando() {
  return <PantallaDeCarga />;
}
