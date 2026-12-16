import { Suspense, type ReactNode } from 'react';
import { requireSession } from '@/modules/core/auth/guards';
import { aSesionCliente } from '@/modules/core/auth/session';
import { menuVisible } from '@/modules/core/navigation/filtrar';
import { can } from '@/modules/core/permissions/resolver';
import { SessionProvider } from '@/modules/core/session/session-provider';
import { AppShell } from '@/modules/core/layout/app-shell';
import { AvisoMonedaBase } from '@/modules/core/layout/aviso-moneda-base';
import { PanelFicha } from '@/modules/core/fichas/panel-ficha';
import { AvisosDesvio } from '@/modules/logistica/components/rutas/avisos-desvio';
import { AvisosTanqueBajo } from '@/modules/logistica/components/rutas/avisos-tanque-bajo';
import { AvisosVencimiento } from '@/modules/flota/components/vencimientos/avisos-vencimiento';
import { AvisosOt } from '@/modules/flota/components/mantenimiento/avisos-ot';
import { AvisosSegundoNivel } from '@/modules/combustible/components/cierres/avisos-segundo-nivel';
import { AvisosEscalamiento } from '@/modules/anomalias/components/avisos-escalamiento';
import { AlertaCriticaEmergente } from '@/modules/anomalias/components/alerta-critica';
import { CambioClaveObligatorio } from '@/modules/core/layout/cambio-clave-obligatorio';

/**
 * Layout de la aplicación (Server Component): resuelve la sesión una vez, filtra el menú
 * con los permisos y entrega al cliente solo datos serializables. No consulta datos de negocio.
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const ctx = await requireSession();
  const menu = menuVisible(ctx.permisos);
  // El chofer no registra importes en moneda base ni la puede leer: el aviso no es para él
  const aviso = ctx.monedaBase || ctx.identidad.rolBd === 'tc_chofer' ? null : <AvisoMonedaBase puedeConfigurar={can(ctx.permisos, 'configuracion.catalogos:editar')} />;

  return (
    <SessionProvider value={aSesionCliente(ctx)}>
      <AppShell menu={menu} aviso={aviso}>
        {children}
      </AppShell>
      {/* Sprint 1: la ficha abierta (?ficha=tipo:id) a la derecha, sin salir de la pantalla */}
      <Suspense fallback={null}>
        <PanelFicha />
      </Suspense>
      {/* Migración 156: aviso de camión fuera de la ruta (Analista de control y Gerencia) */}
      <AvisosDesvio />
      {/* Migración 177: tanque bajo (Telemetría y los que marque TI) */}
      <AvisosTanqueBajo />
      <AvisosEscalamiento />
      {/* Migración 478: alerta crítica sin tomar → ventana roja con «Me encargo» (Telemetría; Gerencia a los 10 min) */}
      {ctx.identidad.rolBd === 'tc_chofer' ? null : <AlertaCriticaEmergente />}
      {/* Migración 198: técnica o matafuego vencido o por vencer (con el equipo en la Región Metropolitana) */}
      <AvisosVencimiento />
      {/* Migración 199: orden de trabajo nueva o atrasada (Mantenimiento) */}
      <AvisosOt />
      {/* Migración 200: cierres que esperan la segunda aprobación (gerente) */}
      <AvisosSegundoNivel />
      {/* Migración 192: contraseña provisoria puesta por TI → elegir la propia */}
      <CambioClaveObligatorio />
    </SessionProvider>
  );
}
