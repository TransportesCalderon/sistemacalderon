'use client';

import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { AudioLines, ClipboardList, History, LoaderCircle, MessageSquarePlus, Mic, Printer, Send, Square, ThumbsDown, ThumbsUp, TriangleAlert, Users, Volume2, X } from 'lucide-react';
import Image from 'next/image';
import { useCan } from '@/modules/core/permissions/can';
import { cn } from '@/shared/lib/cn';
import { browserDb } from '@/shared/supabase/browser';
import {
  asistenteRepository,
  cuandoConversacion,
  esChatDeIris,
  nombreDeArea,
  semaforoSinVer,
  temaDeIris,
  textoPeriodo,
  textoSemana,
  ultimoParte,
  parteSimple,
  ordenarAreas,
  cosasParaHacer,
  type AreaDeIris,
  type Fuente,
  type Semaforo,
  type Turno,
} from './asistente';
import { generarInforme, marcarChatVisto, preguntarAsistente, revisarArea, valorarRespuesta } from './asistente.actions';
import { parsearMarkdown, type Bloque, type Trozo } from './markdown';
import { imprimirRespuesta } from './imprimir';
import irisLogo from './iris-logo.png';
import {
  AVISO_BUSCANDO_MS,
  COLA_DE_ECO_MS,
  CONSULTA_MS,
  esDespedida,
  esOrdenDeCallar,
  finalDeLoDicho,
  interrumpe,
  PAUSA_CHARLA_MS,
  PAUSA_REUNION_MS,
  pareceIncompleta,
  pedidoParaIris,
  quitarCierre,
  sinPrefijoDeVoz,
} from './voz';
import { useEscuchar, useEscucharSiempre, useHablar } from './voz-hooks';

const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Iris 23 · La conversación abierta se recuerda en este navegador: si el panel se cierra, se recarga la página o se
 * entra de nuevo, vuelve la misma (la conversación está guardada en la base; acá solo se guarda su número).
 */
const CLAVE_CONVERSACION = 'iris.conversacion';
function leerConversacionGuardada(): number | null {
  try {
    const n = Number(window.localStorage.getItem(CLAVE_CONVERSACION));
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}
function guardarConversacion(id: number | null) {
  try {
    if (id) window.localStorage.setItem(CLAVE_CONVERSACION, String(id));
    else window.localStorage.removeItem(CLAVE_CONVERSACION);
  } catch {
    // sin almacenamiento (modo privado): igual queda en «Anteriores»
  }
}

/** Iris 22 · Si la base cortó la consulta por tiempo, se dice en castellano y qué hacer. */
function textoDeCorte(e: unknown): string {
  const m = e instanceof Error ? e.message : '';
  if (/statement timeout|canceling statement/i.test(m)) return 'Iris tardó demasiado leyendo los datos y la consulta se cortó. Probá de nuevo; si vuelve a pasar, preguntá una cosa por vez.';
  return m || 'Se cortó la conexión';
}
const repo = () => asistenteRepository(browserDb());

/** Iris 25 · Hasta qué parte vio esta persona en este navegador (para el punto de color del botón). */
const CLAVE_PARTES = 'iris.partes.visto';
function leerParteVisto(): number {
  try {
    const n = Number(window.localStorage.getItem(CLAVE_PARTES));
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}
function guardarParteVisto(id: number) {
  try {
    window.localStorage.setItem(CLAVE_PARTES, String(id));
  } catch {
    // sin almacenamiento: el punto vuelve a aparecer, nada más
  }
}
const COLOR_SEMAFORO: Record<Semaforo, string> = { verde: 'bg-exito', amarillo: 'bg-alerta', rojo: 'bg-error' };
const TEXTO_SEMAFORO: Record<Semaforo, string> = { verde: 'En orden', amarillo: 'Para mirar', rojo: 'No puede esperar' };
const usePartes = (activo: boolean) =>
  useQuery({
    queryKey: ['ia', 'asistente', 'partes'],
    queryFn: () => repo().partes(),
    enabled: activo,
    staleTime: 60_000,
    retry: false, // si falta la migración Iris 25, no insiste
    refetchInterval: (q) => (q.state.data?.areas.some((a) => a.revisando) ? 8_000 : 5 * 60_000),
  });

/** El logo de Iris (el ojo), sin letras. */
function IrisLogo({ className }: { className?: string }) {
  return <Image src={irisLogo} alt="" aria-hidden className={cn('shrink-0 object-contain', className)} />;
}

/**
 * IA-3 · Botón flotante «Iris» (el asistente inteligente de IronTrack: su logo abajo a la derecha, en compu y celular; pedido de Gerencia 30/10/2026) y su panel a la derecha (como las fichas: la
 * pantalla de atrás no se pierde). Primero las preguntas sugeridas; abajo, el cuadro para escribir.
 * Lo ve quien la base deja usar el asistente (Gerencia y los usuarios de prueba).
 */
export function BotonAsistente() {
  const permitido = useCan('ia.asistente:editar');
  const estado = useQuery({
    queryKey: ['ia', 'asistente', 'estado'],
    queryFn: () => repo().estado(),
    enabled: permitido,
    staleTime: 60_000,
  });
  // Iris 25: los partes los ve cada uno según su área, aunque no pueda preguntarle a Iris
  const partes = usePartes(permitido);
  // Iris 26: los chats que Iris le abrió a esta persona (se mira cada minuto)
  const chats = useQuery({
    queryKey: ['ia', 'asistente', 'chats-de-iris'],
    queryFn: () => repo().chatsPendientes(),
    enabled: permitido && estado.data?.puede === true,
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false, // si falta la migración Iris 26, no insiste
  });
  const [despues, setDespues] = useState<number[]>([]);
  const [conversacionDeIris, setConversacionDeIris] = useState<number | null>(null);
  const [abierto, setAbierto] = useState(false);
  const [visto, setVisto] = useState(0);
  useEffect(() => setVisto(leerParteVisto()), []);
  const areas = partes.data?.areas ?? [];
  const puede = estado.data?.puede === true;
  if (!permitido || (!puede && areas.length === 0)) return null;
  const punto = semaforoSinVer(areas, visto);
  const pendientes = chats.data ?? [];
  const chat = pendientes.find((c) => !despues.includes(c.id)) ?? null;
  const responder = async (id: number, conversacion: number) => {
    setConversacionDeIris(conversacion);
    setAbierto(true);
    setDespues((d) => [...d, id]);
    await marcarChatVisto({ id });
    void chats.refetch();
  };
  const marcarVisto = () => {
    const u = ultimoParte(areas);
    if (u > visto) {
      guardarParteVisto(u);
      setVisto(u);
    }
  };
  return (
    <>
      {!abierto && (
        <button
          type="button"
          onClick={() => setAbierto(true)}
          aria-label="Abrir a Iris, el asistente inteligente de IronTrack"
          title="Preguntale a Iris, el asistente inteligente de IronTrack"
          style={{ bottom: 'max(1.25rem, calc(env(safe-area-inset-bottom) + 0.75rem))' }}
          className="fixed right-5 z-[1040] grid size-14 place-items-center rounded-full border border-borde bg-panel shadow-lg transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-marca"
        >
          <IrisLogo className="size-10" />
          {pendientes.length > 0 && (
            <span aria-label={`Iris te escribió ${pendientes.length} ${pendientes.length === 1 ? 'mensaje' : 'mensajes'}`} className="absolute -left-1 -top-1 grid size-5 place-items-center rounded-full bg-marca text-xs font-semibold text-white">
              {pendientes.length}
            </span>
          )}
          {punto && <span aria-label={`Iris tiene un parte nuevo: ${TEXTO_SEMAFORO[punto].toLowerCase()}`} className={cn('absolute right-0 top-0 size-4 rounded-full border-2 border-panel', COLOR_SEMAFORO[punto])} />}
        </button>
      )}
      {/* Iris 26 · Iris te escribió: cartel flotante arriba del botón */}
      {!abierto && chat && (
        <div
          role="dialog"
          aria-label="Iris te escribió"
          style={{ bottom: 'calc(max(1.25rem, calc(env(safe-area-inset-bottom) + 0.75rem)) + 4.25rem)' }}
          className="fixed right-5 z-[1040] w-[min(22rem,calc(100vw-2.5rem))] space-y-2 rounded-xl border border-marca bg-panel p-3 shadow-2xl"
        >
          <div className="flex items-center gap-2">
            <IrisLogo className="size-6" />
            <p className="flex-1 text-sm font-semibold text-tinta">Iris te escribió{chat.area ? ` · ${nombreDeArea(chat.area)}` : ''}</p>
            <button type="button" onClick={() => setDespues((d) => [...d, chat.id])} aria-label="Después" title="Después" className="rounded-md p-1 text-tinta-suave hover:bg-hover">
              <X className="size-4" />
            </button>
          </div>
          <p className="line-clamp-6 whitespace-pre-line text-sm text-tinta">{chat.mensaje}</p>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => void responder(chat.id, chat.conversacionId)} className="flex items-center gap-1 rounded-md bg-marca px-3 py-1.5 text-sm font-medium text-white hover:bg-marca/90">
              <Send className="size-3.5" /> Responder
            </button>
            <button type="button" onClick={() => setDespues((d) => [...d, chat.id])} className="rounded-md px-2 py-1.5 text-sm text-tinta-suave hover:bg-hover">
              Después
            </button>
            {pendientes.length > 1 && <span className="ml-auto text-xs text-tinta-suave">y {pendientes.length - 1} más</span>}
          </div>
        </div>
      )}
      {/* Fuera de la barra (su desenfoque encierra a los elementos fijos): directo en el body */}
      {abierto &&
        createPortal(
          puede ? (
            <PanelAsistente
              key={conversacionDeIris ?? 0}
              onCerrar={() => {
                setAbierto(false);
                setConversacionDeIris(null);
              }}
              onCambio={() => void estado.refetch()}
              conPartes={areas.length > 0}
              empezarEnPartes={punto !== null && conversacionDeIris === null}
              onPartesVistos={marcarVisto}
              conversacionInicial={conversacionDeIris}
            />
          ) : (
            <PanelSoloPartes onCerrar={() => setAbierto(false)} onPartesVistos={marcarVisto} />
          ),
          document.body,
        )}
    </>
  );
}

/** Iris 25 · Quien no le puede preguntar a Iris igual ve los partes de su área. */
function PanelSoloPartes({ onCerrar, onPartesVistos }: { onCerrar: () => void; onPartesVistos: () => void }) {
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onCerrar();
    };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onCerrar]);
  return (
    <aside role="dialog" aria-label="Los partes de Iris" className="fixed bottom-0 right-0 top-14 z-[1050] flex w-full max-w-[540px] flex-col border-l border-borde bg-panel shadow-2xl">
      <div className="flex items-center gap-2 border-b border-borde px-4 py-2">
        <IrisLogo className="size-6" />
        <p className="flex-1 text-sm font-semibold text-tinta">Lo que ve Iris</p>
        <button type="button" onClick={onCerrar} aria-label="Cerrar a Iris" title="Cerrar (Esc)" className="rounded-md p-1.5 text-tinta-suave hover:bg-hover">
          <X className="size-5" />
        </button>
      </div>
      <PartesVista onVistos={onPartesVistos} onCerrar={onCerrar} />
    </aside>
  );
}

function PanelAsistente({
  onCerrar,
  onCambio,
  conPartes,
  empezarEnPartes,
  onPartesVistos,
  conversacionInicial,
}: {
  onCerrar: () => void;
  onCambio: () => void;
  conPartes: boolean;
  empezarEnPartes: boolean;
  onPartesVistos: () => void;
  /** Iris 26: el chat que abrió Iris y la persona tocó «Responder». */
  conversacionInicial: number | null;
}) {
  const { data: est } = useQuery({ queryKey: ['ia', 'asistente', 'estado'], queryFn: () => repo().estado(), staleTime: 60_000 });
  const [conversacion, setConversacion] = useState<number | null>(null);
  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [vista, setVista] = useState<'preguntar' | 'informes' | 'anteriores' | 'partes'>(conPartes && empezarEnPartes ? 'partes' : 'preguntar');
  // Iris 23: abriendo una conversación guardada (la última al abrir el panel, o una de «Anteriores»)
  const [abriendo, setAbriendo] = useState(false);
  const [reunion, setReunion] = useState(false);
  // Iris 24 · Charla en vivo: de a uno, sin nombrarla; contesta en voz y se la interrumpe hablando
  const [charla, setCharla] = useState(false);
  const charlaRef = useRef(false);
  charlaRef.current = charla;
  const nombrada = useRef(0);
  const fondo = useRef<HTMLDivElement>(null);
  const avisarCambio = useRef(onCambio);
  avisarCambio.current = onCambio;
  const pensando = turnos.some((t) => t.estado === 'pensando');
  // Chat por voz: lo que se pregunta hablando, Iris lo responde hablando
  const voz = useHablar();
  const leerAlLlegar = useRef(new Set<number>());
  const { hablar, callar } = voz;
  useEffect(() => {
    for (const t of turnos) {
      if (t.estado === 'pensando' || !leerAlLlegar.current.has(t.id)) continue;
      leerAlLlegar.current.delete(t.id);
      hablar(t.id, t.estado === 'lista' ? (t.respuesta ?? '') : (t.error ?? ''));
    }
  }, [turnos, hablar]);
  useEffect(() => callar, [callar]);

  // Iris 23: al abrir el panel vuelve la última conversación (cerrar el panel o recargar la página no la pierde)
  const abrirConversacion = async (id: number, alAbrirPanel = false) => {
    callar();
    setError(null);
    setAbriendo(true);
    try {
      const ts = await repo().conversacion(id);
      setConversacion(id);
      setTurnos(ts);
      setVista('preguntar');
    } catch {
      if (alAbrirPanel) guardarConversacion(null);
      else setError('No se pudo abrir esa conversación.');
    } finally {
      setAbriendo(false);
    }
  };
  const abrirRef = useRef(abrirConversacion);
  abrirRef.current = abrirConversacion;
  useEffect(() => {
    const guardada = conversacionInicial ?? leerConversacionGuardada();
    if (guardada) void abrirRef.current(guardada, true);
  }, [conversacionInicial]);
  useEffect(() => {
    if (conversacion) guardarConversacion(conversacion);
  }, [conversacion]);

  useEffect(() => {
    // Iris 23: Esc no cierra mientras se escribe (en un cuadro de texto, Esc es «dejar de escribir»). Igual, cerrar no pierde nada.
    const alTeclear = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const escribiendo = !!t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable);
      if (e.key === 'Escape' && !e.defaultPrevented && !escribiendo) onCerrar();
    };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onCerrar]);
  useEffect(() => {
    fondo.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turnos]);

  // Mientras la respuesta no está, se consulta cada segundo y medio (la base avanza en cada consulta)
  const pendiente = turnos.find((t) => t.estado === 'pensando')?.id ?? null;
  useEffect(() => {
    if (!pendiente) return;
    let cortar = false;
    void (async () => {
      const hasta = Date.now() + 180_000;
      while (Date.now() < hasta && !cortar) {
        await espera(charlaRef.current ? CONSULTA_MS.charla : CONSULTA_MS.normal);
        if (cortar) return;
        try {
          const t = await repo().respuesta(pendiente);
          setTurnos((ts) => ts.map((x) => (x.id === t.id ? t : x)));
          if (t.estado !== 'pensando') {
            avisarCambio.current();
            return;
          }
        } catch (e) {
          setTurnos((ts) =>
            ts.map((x) => (x.id === pendiente ? { ...x, estado: 'error', error: textoDeCorte(e) } : x)),
          );
          return;
        }
      }
      if (!cortar) setTurnos((ts) => ts.map((x) => (x.id === pendiente ? { ...x, estado: 'error', error: 'Iris no respondió a tiempo: probá de nuevo' } : x)));
    })();
    return () => {
      cortar = true;
    };
  }, [pendiente]);

  const preguntar = async (pregunta: string | null, sugerida: string | null, mostrar: string, porVoz = false) => {
    setError(null);
    callar();
    setEnviando(true);
    const r = await preguntarAsistente({ pregunta, conversacionId: conversacion, sugerida });
    setEnviando(false);
    if (!r.ok) {
      setError(r.error.mensaje);
      return;
    }
    const nuevo: Turno = {
      id: r.data,
      conversacionId: conversacion ?? 0,
      pregunta: mostrar,
      estado: 'pensando',
      leyendo: 'Pensando…',
      respuesta: null,
      error: null,
      avisos: [],
      fuentes: [],
      util: null,
    };
    if (porVoz) leerAlLlegar.current.add(r.data);
    setTurnos((ts) => [...ts, nuevo]);
    setTexto('');
    // La conversación la crea la base con la primera pregunta: se toma de la primera respuesta
    if (!conversacion) {
      try {
        const t = await repo().respuesta(r.data);
        setConversacion(t.conversacionId);
        setTurnos((ts) => ts.map((x) => (x.id === t.id ? t : x)));
      } catch {
        // la consulta de cada segundo y medio lo vuelve a intentar
      }
    }
  };

  const oido = useEscuchar((dicho) => {
    if (!enviando && !pensando) void preguntar(dicho, null, dicho, true);
    else setTexto(dicho);
  });
  const { cancelar } = oido;
  useEffect(() => cancelar, [cancelar]);
  const microfono = () => {
    if (oido.escuchando) return oido.parar();
    voz.desbloquear();
    callar();
    oido.empezar();
  };

  // Modo reunión: escucha siempre y responde solo cuando la nombran («Iris, …»). Mientras busca o habla, no escucha.
  // Sigue escuchando mientras Iris habla (para poder interrumpirla); no mientras busca.
  const salaOye = (reunion || charla) && vista === 'preguntar' && !enviando && !pensando && !oido.escuchando;
  const pausas = charla ? PAUSA_CHARLA_MS : PAUSA_REUNION_MS;
  const pausasRef = useRef<{ terminada: number; pensando: number }>(pausas);
  pausasRef.current = pausas;
  // La pregunta se va juntando frase por frase: recién se manda cuando hay un silencio largo
  // (más largo si la frase quedó por la mitad) o cuando dicen «listo» / «eso es todo».
  const [borrador, setBorrador] = useState('');
  const borradorRef = useRef('');
  const reloj = useRef<ReturnType<typeof setTimeout> | null>(null);
  const frenarReloj = () => {
    if (reloj.current) clearTimeout(reloj.current);
    reloj.current = null;
  };
  const ponerBorrador = (t: string) => {
    borradorRef.current = t;
    setBorrador(t);
  };
  const mandarBorrador = () => {
    frenarReloj();
    const p = borradorRef.current.trim();
    ponerBorrador('');
    nombrada.current = 0;
    if (p) void preguntar(`${charlaRef.current ? '[Charla]' : '[Reunión]'} ${p}`, null, p, true);
  };
  const mandarRef = useRef(mandarBorrador);
  mandarRef.current = mandarBorrador;
  const armarReloj = () => {
    frenarReloj();
    if (!borradorRef.current) return;
    reloj.current = setTimeout(() => mandarRef.current(), pareceIncompleta(borradorRef.current) ? pausasRef.current.pensando : pausasRef.current.terminada);
  };
  const descartarBorrador = () => {
    frenarReloj();
    ponerBorrador('');
    nombrada.current = 0;
  };
  const terminarCharla = () => {
    callar();
    descartarBorrador();
    setCharla(false);
  };
  const sala = useEscucharSiempre(salaOye, (frase) => {
    const nombrado = pedidoParaIris(frase);
    const juntando = borradorRef.current !== '';
    if (charlaRef.current) {
      // Charla en vivo: todo lo que se dice es para ella, salvo su propia voz que vuelve por el micrófono
      if (voz.hablando !== null) {
        if (!interrumpe(frase, voz.diciendo.current)) return;
      } else if (Date.now() - voz.terminoEn.current < COLA_DE_ECO_MS && !interrumpe(frase, finalDeLoDicho(voz.diciendo.current))) return;
      callar();
      const dicho = nombrado !== null && nombrado !== '' ? nombrado : nombrado === '' ? '' : frase;
      if (!juntando && esDespedida(dicho || frase)) return terminarCharla();
      if (!juntando && (dicho === '' || esOrdenDeCallar(dicho))) return; // «pará», «esperá», «Iris»: se calla y sigue escuchando
      const c = quitarCierre(`${borradorRef.current} ${dicho}`.trim());
      ponerBorrador(c.texto);
      if (c.cerro) mandarBorrador();
      else armarReloj();
      return;
    }
    if (voz.hablando !== null) {
      // Iris está hablando: solo importa si la nombran (lo demás puede ser su propia voz)
      if (nombrado === null) return;
      callar();
    } else if (nombrado === null && !juntando && Date.now() >= nombrada.current) return; // no era para ella
    let pedido = nombrado ?? frase;
    if (!juntando) {
      if (pedido === '' || esOrdenDeCallar(pedido)) {
        // Solo la nombraron, o le pidieron que pare: se calla y espera la pregunta sin que la nombren de nuevo
        callar();
        nombrada.current = Date.now() + 12_000;
        return;
      }
    } else if (nombrado === '') pedido = '';
    const c = quitarCierre(`${borradorRef.current} ${pedido}`.trim());
    ponerBorrador(c.texto);
    if (c.cerro) mandarBorrador();
    else armarReloj();
  });
  // Mientras alguien sigue hablando no corre el silencio; si la nombran mientras habla, se calla enseguida
  const { parcial: salaParcial } = sala;
  const hablandoAhora = voz.hablando !== null;
  useEffect(() => {
    if (salaParcial) {
      if (reloj.current) clearTimeout(reloj.current);
      reloj.current = null;
      if (hablandoAhora && (charlaRef.current ? salaParcial.split(/\s+/).length >= 2 && interrumpe(salaParcial, voz.diciendo.current) : pedidoParaIris(salaParcial) !== null)) callar();
    } else if (borradorRef.current && !reloj.current) {
      reloj.current = setTimeout(() => mandarRef.current(), pareceIncompleta(borradorRef.current) ? pausasRef.current.pensando : pausasRef.current.terminada);
    }
  }, [salaParcial, hablandoAhora, callar, voz.diciendo]);
  useEffect(
    () => () => {
      if (reloj.current) clearTimeout(reloj.current);
    },
    [],
  );
  // Charla en vivo: si la respuesta tarda, avisa en voz que está buscando (una vez por pregunta)
  useEffect(() => {
    if (!charla || !pendiente) return;
    const id = pendiente;
    const aviso = setTimeout(() => {
      if (leerAlLlegar.current.has(id)) hablar(-id, 'Dame un momento, estoy mirando los datos.');
    }, AVISO_BUSCANDO_MS);
    return () => clearTimeout(aviso);
  }, [charla, pendiente, hablar]);
  // Que la pantalla no se apague durante la reunión o la charla (si el navegador lo permite)
  const sinApagar = reunion || charla;
  useEffect(() => {
    if (!sinApagar) return;
    type Traba = { release: () => Promise<void> };
    const nav = navigator as Navigator & { wakeLock?: { request: (tipo: 'screen') => Promise<Traba> } };
    let traba: Traba | null = null;
    let cortado = false;
    nav.wakeLock
      ?.request('screen')
      .then((t) => {
        if (cortado) void t.release();
        else traba = t;
      })
      .catch(() => undefined);
    return () => {
      cortado = true;
      void traba?.release();
    };
  }, [sinApagar]);
  const cambiarReunion = () => {
    voz.desbloquear();
    callar();
    descartarBorrador();
    setCharla(false);
    setReunion((r) => !r);
  };
  const empezarCharla = () => {
    voz.desbloquear(); // el iPhone solo deja hablar si antes hubo un toque
    callar();
    cancelar();
    descartarBorrador();
    setReunion(false);
    setCharla(true);
  };
  const minuta = () => {
    const listos = turnos.filter((t) => t.estado === 'lista' && t.respuesta);
    const hoy = new Date().toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' });
    imprimirRespuesta(
      `## Reunión con Iris · ${hoy}\n\nSe hicieron ${listos.length} preguntas. En las hojas que siguen, cada pregunta con su respuesta.\n\n` +
        listos.map((t) => `## ${sinPrefijoDeVoz(t.pregunta).replace(/\s+/g, ' ')}\n\n${t.respuesta ?? ''}`).join('\n\n'),
      'Iris · IronTrack · uso interno de Gerencia',
    );
  };

  const enviarTexto = () => {
    const p = texto.trim();
    if (p && !enviando && !pensando) void preguntar(p, null, p);
  };

  const nueva = () => {
    callar();
    setConversacion(null);
    setTurnos([]);
    setError(null);
    setVista('preguntar');
    // La anterior no se pierde: queda en «Anteriores»
    guardarConversacion(null);
  };

  const apagado = est && (!est.activo || !est.conClave || !est.conPgNet);

  return (
    <aside
      role="dialog"
      aria-label="Iris, el asistente inteligente de IronTrack"
      className={cn(
        'fixed bottom-0 right-0 z-[1050] flex w-full flex-col border-l border-borde bg-panel shadow-2xl',
        reunion ? 'top-0 max-w-none text-lg' : 'top-14 max-w-[540px]',
      )}
    >
      <div className="flex items-center gap-2 border-b border-borde px-4 py-2">
        <IrisLogo className="size-6" />
        <div className="flex flex-1 items-center gap-1">
          <PestanaPanel activa={vista === 'preguntar'} onClick={() => setVista('preguntar')}>
            Iris
          </PestanaPanel>
          {/* Iris 25: lo que Iris vio al revisar sola cada área */}
          {conPartes && (
            <PestanaPanel activa={vista === 'partes'} onClick={() => setVista('partes')}>
              Partes
            </PestanaPanel>
          )}
          {/* IA-4: los informes de los lunes */}
          <PestanaPanel activa={vista === 'informes'} onClick={() => setVista('informes')}>
            Informes semanales
          </PestanaPanel>
        </div>
        {vista === 'preguntar' && sala.disponible && !charla && (
          <button
            type="button"
            onClick={cambiarReunion}
            aria-pressed={reunion}
            title="Iris escucha a la sala y responde en voz alta cuando la nombran"
            className={cn('flex items-center gap-1 rounded-md px-2 py-1 text-sm hover:bg-hover', reunion ? 'bg-marca-suave font-medium text-tinta' : 'text-tinta-suave')}
          >
            <Users className="size-4" /> {reunion ? 'Salir de reunión' : 'Modo reunión'}
          </button>
        )}
        {/* Iris 23: las conversaciones guardadas, para volver a abrirlas */}
        {!reunion && vista !== 'partes' && (
          <button
            type="button"
            onClick={() => setVista(vista === 'anteriores' ? 'preguntar' : 'anteriores')}
            aria-pressed={vista === 'anteriores'}
            title="Conversaciones anteriores"
            className={cn('flex items-center gap-1 rounded-md px-2 py-1 text-sm hover:bg-hover', vista === 'anteriores' ? 'bg-marca-suave font-medium text-tinta' : 'text-tinta-suave')}
          >
            <History className="size-4" /> Anteriores
          </button>
        )}
        {vista !== 'informes' && vista !== 'partes' && turnos.length > 0 && (
          <button type="button" onClick={nueva} className="flex items-center gap-1 rounded-md px-2 py-1 text-sm text-tinta-suave hover:bg-hover">
            <MessageSquarePlus className="size-4" /> Nueva
          </button>
        )}
        <button type="button" onClick={onCerrar} aria-label="Cerrar a Iris" title="Cerrar (Esc)" className="rounded-md p-1.5 text-tinta-suave hover:bg-hover">
          <X className="size-5" />
        </button>
      </div>

      {charla && vista === 'preguntar' && (
        <div className="flex items-center gap-3 border-b border-borde bg-marca-suave px-4 py-3" aria-live="polite">
          <span className={cn('grid size-10 shrink-0 place-items-center rounded-full bg-marca text-white', (salaOye || voz.hablando !== null) && 'animate-pulse')}>
            {pensando || enviando ? <LoaderCircle className="size-5 animate-spin" /> : voz.hablando !== null ? <Volume2 className="size-5" /> : <Mic className="size-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-tinta">
              {sala.error
                ? 'No te puedo escuchar'
                : pensando || enviando
                  ? 'Iris está buscando…'
                  : voz.hablando !== null
                    ? 'Iris está hablando · hablá para interrumpirla'
                    : borrador || sala.parcial
                      ? 'Te escucho…'
                      : 'Te escucho. Hablá cuando quieras.'}
            </p>
            <p className="truncate text-sm text-tinta-suave">
              {sala.error ?? (borrador || sala.parcial ? `«${`${borrador} ${sala.parcial}`.trim()}»` : 'No hace falta nombrarla ni tocar nada. Para terminar: «chau, Iris».')}
            </p>
          </div>
          {borrador && !pensando && !enviando && (
            <button type="button" onClick={mandarBorrador} aria-label="Responder ya" title="Responder ya" className="grid size-9 place-items-center rounded-md border border-borde bg-panel hover:bg-hover">
              <Send className="size-4" />
            </button>
          )}
          {voz.hablando !== null && (
            <button type="button" onClick={callar} aria-label="Callar" title="Callar" className="grid size-9 place-items-center rounded-md border border-borde bg-panel hover:bg-hover">
              <Square className="size-4 fill-current" />
            </button>
          )}
          <button type="button" onClick={terminarCharla} className="rounded-md bg-error px-3 py-2 text-sm font-medium text-white hover:bg-error/90">
            Terminar
          </button>
        </div>
      )}
      {reunion && vista === 'preguntar' && (
        <div className="flex items-center gap-3 border-b border-borde bg-marca-suave px-4 py-2 text-sm" aria-live="polite">
          <Mic className={cn('size-4 shrink-0', salaOye && 'animate-pulse')} />
          <span className="flex-1">
            {sala.error ??
              (voz.hablando !== null
                ? 'Iris está hablando…'
                : pensando || enviando
                  ? 'Iris está buscando…'
                  : borrador || sala.parcial
                    ? `«${`${borrador} ${sala.parcial}`.trim()}» ${borrador ? '· sigo escuchando; digan «listo» o esperen' : ''}`
                    : 'Escuchando a la sala. Digan «Iris» y la pregunta, sin apuro.')}
          </span>
          {borrador && !pensando && !enviando && (
            <>
              <button type="button" onClick={mandarBorrador} className="flex items-center gap-1 rounded-md border border-borde bg-panel px-2 py-1 hover:bg-hover">
                <Send className="size-3.5" /> Responder ya
              </button>
              <button type="button" onClick={descartarBorrador} className="rounded-md border border-borde bg-panel px-2 py-1 hover:bg-hover">
                Borrar
              </button>
            </>
          )}
          {voz.hablando !== null && (
            <button type="button" onClick={callar} className="flex items-center gap-1 rounded-md border border-borde bg-panel px-2 py-1 hover:bg-hover">
              <Square className="size-3.5 fill-current" /> Callar
            </button>
          )}
          {turnos.some((t) => t.estado === 'lista') && (
            <button type="button" onClick={minuta} className="flex items-center gap-1 rounded-md border border-borde bg-panel px-2 py-1 hover:bg-hover">
              <Printer className="size-3.5" /> Minuta
            </button>
          )}
        </div>
      )}
      {vista === 'informes' ? (
        <InformesVista />
      ) : vista === 'partes' ? (
        <PartesVista onVistos={onPartesVistos} onCerrar={onCerrar} />
      ) : vista === 'anteriores' ? (
        <ConversacionesVista actual={conversacion} abriendo={abriendo} error={error} onAbrir={(id) => void abrirConversacion(id)} onVolver={() => setVista('preguntar')} />
      ) : (
      <>
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {apagado && (
          <p className="rounded-md bg-alerta-suave p-3 text-sm text-alerta">
            {!est.activo
              ? 'Iris está apagado. TI lo prende con el parámetro ia.asistente_activo.'
              : !est.conClave
                ? 'Falta la clave anthropic_api_key en Vault: pedísela a TI.'
                : 'La base no tiene pg_net: Iris no puede llamar a la API.'}
          </p>
        )}
        {abriendo && (
          <p className="flex items-center gap-2 text-sm text-tinta-suave">
            <LoaderCircle className="size-4 animate-spin" /> Abriendo la conversación…
          </p>
        )}
        {turnos.length === 0 && !apagado && !abriendo && (
          <div className="space-y-3">
            <p className="text-sm text-tinta-suave">
              Hola, soy Iris, el asistente inteligente de IronTrack. Respondo con los números del sistema y te digo de dónde sale cada dato. Solo leo: no cambio nada.
            </p>
            <div className="grid gap-2">
              {(est?.sugeridas ?? []).map((s) => (
                <button
                  key={s.codigo}
                  type="button"
                  disabled={enviando}
                  onClick={() => void preguntar(null, s.codigo, s.pregunta)}
                  className="rounded-lg border border-borde px-4 py-3 text-left text-sm font-medium text-tinta hover:border-marca hover:bg-marca-suave disabled:opacity-60"
                >
                  {s.pregunta}
                </button>
              ))}
            </div>
          </div>
        )}
        {turnos.map((t) => (
          <TurnoVista
            key={t.id}
            t={t}
            onValorado={(util) => setTurnos((ts) => ts.map((x) => (x.id === t.id ? { ...x, util } : x)))}
            voz={voz.disponible ? { leyendo: voz.hablando === t.id, onLeer: () => (voz.hablando === t.id ? callar() : hablar(t.id, t.respuesta ?? '')) } : null}
          />
        ))}
        <div ref={fondo} />
      </div>

      <div className="space-y-1.5 border-t border-borde p-3">
        {(error ?? oido.error) && <p className="text-sm text-error">{error ?? oido.error}</p>}
        {/* Iris 24 · Charla en vivo */}
        {sala.disponible && voz.disponible && !reunion && !charla && !apagado && (
          <button
            type="button"
            onClick={empezarCharla}
            disabled={oido.escuchando}
            title="Conversá con Iris por voz: te escucha, te contesta hablando y la podés interrumpir"
            className="flex w-full items-center justify-center gap-2 rounded-md border border-marca px-3 py-2 text-sm font-medium text-marca hover:bg-marca-suave disabled:opacity-50"
          >
            <AudioLines className="size-4" /> Hablar en vivo con Iris
          </button>
        )}
        <div className="flex items-end gap-2">
          <textarea
            value={oido.escuchando ? oido.parcial : texto}
            readOnly={oido.escuchando}
            rows={2}
            maxLength={2000}
            disabled={!!apagado}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                enviarTexto();
              }
            }}
            placeholder={
              oido.escuchando ? 'Te escucho…' : turnos.length ? 'Repreguntale a Iris («¿y el mes pasado?»)…' : oido.disponible ? 'Escribile o hablale a Iris…' : 'Escribile a Iris…'
            }
            className="min-h-11 flex-1 resize-none rounded-md border border-borde bg-panel px-3 py-2 text-sm outline-none focus:border-marca"
          />
          {oido.disponible && (
            <button
              type="button"
              onClick={microfono}
              disabled={(!oido.escuchando && (enviando || pensando)) || !!apagado || charla}
              aria-label={oido.escuchando ? 'Terminar y preguntar' : 'Preguntar hablando'}
              title={oido.escuchando ? 'Terminar y preguntar' : 'Preguntar hablando (Iris te responde con voz)'}
              className={cn(
                'grid size-11 place-items-center rounded-md border disabled:opacity-50',
                oido.escuchando ? 'animate-pulse border-error bg-error text-white' : 'border-borde text-marca hover:bg-marca-suave',
              )}
            >
              {oido.escuchando ? <Square className="size-4 fill-current" /> : <Mic className="size-5" />}
            </button>
          )}
          <button
            type="button"
            onClick={enviarTexto}
            disabled={!texto.trim() || enviando || pensando || !!apagado}
            aria-label="Preguntar"
            className="grid size-11 place-items-center rounded-md bg-marca text-white hover:bg-marca/90 disabled:opacity-50"
          >
            {enviando ? <LoaderCircle className="size-5 animate-spin" /> : <Send className="size-5" />}
          </button>
        </div>
        {est && <p className="text-xs text-tinta-suave">Te quedan {est.quedanHoy} preguntas hoy.</p>}
      </div>
      </>
      )}
    </aside>
  );
}

function TurnoVista({
  t,
  onValorado,
  voz,
}: {
  t: Turno;
  onValorado: (util: boolean) => void;
  voz: { leyendo: boolean; onLeer: () => void } | null;
}) {
  return (
    <div className="space-y-2">
      {esChatDeIris(t.pregunta) ? (
        <p className="text-xs font-medium text-marca">Iris te escribió · {temaDeIris(t.pregunta)}</p>
      ) : (
        <p className="ml-auto w-fit max-w-[85%] rounded-lg bg-marca-suave px-3 py-2 text-sm text-tinta">{sinPrefijoDeVoz(t.pregunta)}</p>
      )}
      {t.estado === 'pensando' && (
        <p className="flex items-center gap-2 text-sm text-tinta-suave">
          <LoaderCircle className="size-4 animate-spin" /> {t.leyendo ?? 'Pensando…'}
        </p>
      )}
      {t.estado === 'error' && <p className="rounded-md bg-error/10 px-3 py-2 text-sm text-error">{t.error}</p>}
      {t.estado === 'lista' && (
        <div className="space-y-3">
          <Markdown texto={t.respuesta ?? ''} />
          {voz && (
            <button
              type="button"
              onClick={voz.onLeer}
              className={cn('flex items-center gap-1 rounded-md px-2 py-1 text-xs hover:bg-hover', voz.leyendo ? 'text-marca' : 'text-tinta-suave')}
            >
              {voz.leyendo ? <Square className="size-3.5 fill-current" /> : <Volume2 className="size-4" />}
              {voz.leyendo ? 'Detener' : 'Escuchar'}
            </button>
          )}
          <Avisos avisos={t.avisos} />
          <Fuentes fuentes={t.fuentes} />
          <button
            type="button"
            onClick={() => imprimirRespuesta(t.respuesta ?? '', 'Iris · IronTrack · uso interno de Gerencia')}
            className="flex items-center gap-1 rounded-md border border-borde px-2 py-1 text-xs hover:bg-hover"
          >
            <Printer className="size-3.5" /> Imprimir o guardar en PDF
          </button>
          {!esChatDeIris(t.pregunta) && <Valorar t={t} onValorado={onValorado} />}
        </div>
      )}
    </div>
  );
}

function Fuentes({ fuentes }: { fuentes: Fuente[] }) {
  if (fuentes.length === 0) return null;
  return (
    <div className="text-xs text-tinta-suave">
      <span className="font-medium">De dónde sale: </span>
      {fuentes.map((f, i) => (
        <Fragment key={`${f.herramienta}-${i}`}>
          {i > 0 && ' · '}
          {f.pantalla ? (
            <Link href={f.pantalla} className="text-marca hover:underline">
              {f.etiqueta}
            </Link>
          ) : (
            f.etiqueta
          )}
          {textoPeriodo(f.periodo) && ` (${textoPeriodo(f.periodo)})`}
          {!f.ok && ' (no se pudo leer)'}
        </Fragment>
      ))}
    </div>
  );
}

function Avisos({ avisos }: { avisos: string[] }) {
  if (avisos.length === 0) return null;
  return (
    <div className="space-y-1 rounded-md bg-alerta-suave p-2 text-sm text-alerta">
      {avisos.map((a) => (
        <p key={a} className="flex gap-1.5">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" /> {a}
        </p>
      ))}
    </div>
  );
}

function PestanaPanel({ activa, onClick, children }: { activa: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn('rounded-md px-2 py-1 text-sm', activa ? 'bg-marca-suave font-semibold text-marca' : 'text-tinta-suave hover:bg-hover')}
    >
      {children}
    </button>
  );
}

/**
 * IA-4 · Los informes de los lunes (semana anterior, lunes a domingo). Se arman solos a las 7:00;
 * Gerencia o TI pueden armar el de la semana pasada si no está o dio error.
 */
/**
 * Iris 23 · Las conversaciones anteriores (guardadas en la base, solo las propias). Al tocar una, se abre en el chat y se
 * puede seguir preguntando en ella.
 */
function ConversacionesVista({
  actual,
  abriendo,
  error,
  onAbrir,
  onVolver,
}: {
  actual: number | null;
  abriendo: boolean;
  error: string | null;
  onAbrir: (id: number) => void;
  onVolver: () => void;
}) {
  const lista = useQuery({ queryKey: ['ia', 'asistente', 'conversaciones'], queryFn: () => repo().conversaciones(), staleTime: 0 });
  return (
    <div className="flex-1 space-y-3 overflow-y-auto p-4">
      <button type="button" onClick={onVolver} className="text-sm text-marca hover:underline">
        ← Volver al chat
      </button>
      <p className="text-sm text-tinta-suave">Tus conversaciones con Iris quedan guardadas. Tocá una para abrirla y seguir preguntando en ella.</p>
      {error && <p className="text-sm text-error">{error}</p>}
      {lista.isPending && (
        <p className="flex items-center gap-2 text-sm text-tinta-suave">
          <LoaderCircle className="size-4 animate-spin" /> Buscando…
        </p>
      )}
      {lista.isError && (
        <p className="text-sm text-error">
          No se pudo leer la lista. Si dice que la función no existe, falta correr la migración <b>iris_23_conversaciones_anteriores</b>.
        </p>
      )}
      {lista.data && lista.data.length === 0 && <p className="text-sm text-tinta-suave">Todavía no hay conversaciones guardadas.</p>}
      <ul className="divide-y divide-borde">
        {(lista.data ?? []).map((c) => (
          <li key={c.id}>
            <button
              type="button"
              disabled={abriendo}
              onClick={() => onAbrir(c.id)}
              className={cn('w-full space-y-0.5 px-2 py-2.5 text-left text-sm hover:bg-hover disabled:opacity-60', c.id === actual && 'bg-marca-suave/50')}
            >
              <span className="flex items-center gap-2 text-xs text-tinta-suave">
                <span>{cuandoConversacion(c.ultima)}</span>
                <span>
                  · {c.preguntas} {c.preguntas === 1 ? 'pregunta' : 'preguntas'}
                </span>
                {c.id === actual && <span className="font-medium text-marca">· abierta</span>}
                {c.pensando && (
                  <span className="flex items-center gap-1">
                    · <LoaderCircle className="size-3 animate-spin" /> respondiendo
                  </span>
                )}
              </span>
              <span className="line-clamp-2 block font-medium text-tinta">{esChatDeIris(c.primera) ? `Iris te escribió: ${temaDeIris(c.primera)}` : sinPrefijoDeVoz(c.primera)}</span>
              {c.preguntas > 1 && <span className="line-clamp-1 block text-xs text-tinta-suave">Última: {sinPrefijoDeVoz(c.ultimaPregunta)}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function InformesVista() {
  const [abierto, setAbierto] = useState<number | null>(null);
  const [armando, setArmando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lista = useQuery({
    queryKey: ['ia', 'asistente', 'informes'],
    queryFn: () => repo().informes(),
    refetchInterval: (q) => (q.state.data?.informes.some((i) => i.estado === 'pensando') ? 5000 : false),
  });
  const detalle = useQuery({
    queryKey: ['ia', 'asistente', 'informe', abierto],
    queryFn: () => repo().informe(abierto!),
    enabled: !!abierto,
    refetchInterval: (q) => (q.state.data?.estado === 'pensando' ? 5000 : false),
  });
  const d = lista.data;
  const pasada = d?.informes.find((i) => i.desde === d.semanaPasada);
  const puedeArmarPasada = !!d?.puedeArmar && (!pasada || pasada.estado === 'error');

  if (abierto) {
    const inf = detalle.data;
    return (
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        <button type="button" onClick={() => setAbierto(null)} className="text-sm text-marca hover:underline">
          ← Todos los informes
        </button>
        {!inf ? (
          <p className="flex items-center gap-2 text-sm text-tinta-suave">
            <LoaderCircle className="size-4 animate-spin" /> Abriendo…
          </p>
        ) : (
          <>
            <p className="font-semibold text-tinta">{textoSemana(inf.desde, inf.hasta)}</p>
            {inf.estado === 'pensando' && (
              <p className="flex items-center gap-2 text-sm text-tinta-suave">
                <LoaderCircle className="size-4 animate-spin" /> Armando el informe…
              </p>
            )}
            {inf.estado === 'error' && <p className="rounded-md bg-error/10 px-3 py-2 text-sm text-error">{inf.error}</p>}
            {inf.estado === 'lista' && <Markdown texto={inf.texto ?? ''} />}
            <Avisos avisos={inf.estado === 'lista' ? inf.avisos : []} />
            {inf.estado === 'lista' && <Fuentes fuentes={inf.fuentes} />}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="flex-1 space-y-3 overflow-y-auto p-4">
      <p className="text-sm text-tinta-suave">Cada lunes a las 7:00 se arma el informe de la semana anterior con los números del sistema.</p>
      {puedeArmarPasada && (
        <button
          type="button"
          disabled={armando}
          onClick={async () => {
            setError(null);
            setArmando(true);
            const r = await generarInforme({ desde: d.semanaPasada });
            setArmando(false);
            if (!r.ok) return setError(r.error.mensaje);
            void lista.refetch();
            setAbierto(r.data);
          }}
          className="flex items-center gap-2 rounded-md bg-marca px-3 py-2 text-sm font-medium text-white hover:bg-marca/90 disabled:opacity-60"
        >
          {armando && <LoaderCircle className="size-4 animate-spin" />}
          {pasada?.estado === 'error' ? 'Armar de nuevo el de la semana pasada' : 'Armar ahora el de la semana pasada'}
        </button>
      )}
      {error && <p className="text-sm text-error">{error}</p>}
      {lista.isError && <p className="text-sm text-error">{lista.error instanceof Error ? lista.error.message : 'No se pudo leer la lista.'}</p>}
      {d && d.informes.length === 0 && <p className="text-sm text-tinta-suave">Todavía no hay informes.</p>}
      <ul className="divide-y divide-borde">
        {(d?.informes ?? []).map((i) => (
          <li key={i.id}>
            <button type="button" onClick={() => setAbierto(i.id)} className="flex w-full items-center gap-2 py-2.5 text-left text-sm hover:bg-hover">
              <span className="flex-1 font-medium text-tinta">{textoSemana(i.desde, i.hasta)}</span>
              {i.estado === 'pensando' && (
                <span className="flex items-center gap-1 text-xs text-tinta-suave">
                  <LoaderCircle className="size-3.5 animate-spin" /> armando
                </span>
              )}
              {i.estado === 'error' && <span className="text-xs text-error">con error</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Iris 25 · Los partes: lo que Iris vio al revisar sola cada área (cada media hora, de día). Por área: el semáforo, una
 * frase, los hallazgos (qué pasa, por qué importa y qué haría) y las preguntas que le haría al equipo.
 * Cada persona ve las áreas de su rol. Iris todavía no cambia nada: propone.
 */
function PartesVista({ onVistos, onCerrar }: { onVistos: () => void; onCerrar: () => void }) {
  const partes = usePartes(true);
  const [pidiendo, setPidiendo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const vistos = useRef(onVistos);
  vistos.current = onVistos;
  const d = partes.data;
  const ultimo = d ? ultimoParte(d.areas) : 0;
  useEffect(() => {
    if (ultimo > 0) vistos.current();
  }, [ultimo]);
  const revisar = async (area: string) => {
    setError(null);
    setPidiendo(area);
    const r = await revisarArea({ area });
    setPidiendo(null);
    if (!r.ok) return setError(r.error.mensaje);
    void partes.refetch();
  };
  return (
    <div className="flex-1 space-y-4 overflow-y-auto p-4">
      {d && d.areas.some((a) => a.parte) && (
        <p className="text-base font-semibold text-tinta">
          {cosasParaHacer(d.areas) === 0 ? 'Hoy está todo en orden.' : cosasParaHacer(d.areas) === 1 ? 'Hay 1 cosa para hacer hoy.' : `Hay ${cosasParaHacer(d.areas)} cosas para hacer hoy.`}
        </p>
      )}
      {d && !d.activo && <p className="rounded-md bg-alerta-suave p-3 text-sm text-alerta">Las revisiones automáticas de Iris están apagadas. Las prende TI.</p>}
      {partes.isPending && (
        <p className="flex items-center gap-2 text-sm text-tinta-suave">
          <LoaderCircle className="size-4 animate-spin" /> Buscando…
        </p>
      )}
      {partes.isError && (
        <p className="text-sm text-error">
          No se pudieron leer los partes. Si dice que la función no existe, falta correr la migración <b>iris_25_partes_por_area</b>.
        </p>
      )}
      {error && <p className="text-sm text-error">{error}</p>}
      {ordenarAreas(d?.areas ?? []).map((a) => (
        <ParteDeAreaVista key={a.codigo} a={a} puedeRevisar={d?.puedeRevisar === true} pidiendo={pidiendo === a.codigo} onRevisar={() => void revisar(a.codigo)} onIr={onCerrar} />
      ))}
      <p className="text-xs text-tinta-suave">Iris revisa sola cada área cada media hora, de día. Por ahora propone: no cambia nada en el sistema.</p>
    </div>
  );
}

/**
 * Iris 27 · Un área, como lo diría un supervisor: un mensaje y una sola cosa para hacer hoy. El resto, en «Ver más».
 * Lo que está en orden ocupa un renglón.
 */
function ParteDeAreaVista({ a, puedeRevisar, pidiendo, onRevisar, onIr }: { a: AreaDeIris; puedeRevisar: boolean; pidiendo: boolean; onRevisar: () => void; onIr: () => void }) {
  const p = a.parte;
  const ocupada = a.revisando || pidiendo;
  const v = p ? parteSimple(p) : null;
  const enOrden = p?.estado === 'verde';
  const pie = (
    <div className="flex items-center gap-3 text-xs">
      {ocupada && (
        <span className="flex items-center gap-1 text-tinta-suave">
          <LoaderCircle className="size-3.5 animate-spin" /> Iris está revisando…
        </span>
      )}
      {a.pantalla && !enOrden && (
        <Link href={a.pantalla} onClick={onIr} className="text-marca hover:underline">
          Ir a la pantalla
        </Link>
      )}
      {puedeRevisar && !ocupada && (
        <button type="button" onClick={onRevisar} className="ml-auto flex items-center gap-1 rounded-md border border-borde px-2 py-1 hover:bg-hover">
          <ClipboardList className="size-3.5" /> Revisar ahora
        </button>
      )}
    </div>
  );
  if (p && v && enOrden)
    return (
      <section className="space-y-2 rounded-lg border border-borde px-3 py-2">
        <div className="flex items-center gap-2 text-sm">
          <span className={cn('size-3 shrink-0 rounded-full', COLOR_SEMAFORO.verde)} aria-hidden />
          <span className="font-semibold text-tinta">{a.nombre}</span>
          <span className="min-w-0 flex-1 truncate text-tinta-suave">{v.mensaje || 'Todo en orden'}</span>
        </div>
        {(ocupada || puedeRevisar) && pie}
      </section>
    );
  return (
    <section className="space-y-3 rounded-lg border border-borde p-3">
      <div className="flex items-center gap-2">
        <span className={cn('size-3 shrink-0 rounded-full', p ? COLOR_SEMAFORO[p.estado] : 'bg-borde')} aria-hidden />
        <h3 className="flex-1 text-sm font-semibold text-tinta">{a.nombre}</h3>
        {p && <span className="text-xs text-tinta-suave">miró {cuandoConversacion(p.revisadoEn)}</span>}
      </div>
      {!p && !ocupada && <p className="text-sm text-tinta-suave">{a.error ? `Iris no pudo revisar esta área: ${a.error}.` : 'Iris todavía no revisó esta área.'}</p>}
      {v && <p className="text-base font-medium text-tinta">{v.mensaje}</p>}
      {v?.accion && (
        <div className="rounded-md bg-marca-suave p-3">
          <p className="text-xs font-semibold text-marca uppercase">Para hacer hoy</p>
          <p className="text-sm font-medium text-tinta">{v.accion}</p>
        </div>
      )}
      {v?.pregunta && (
        <p className="text-sm text-tinta">
          <span className="text-tinta-suave">Iris le pregunta a {nombreDeArea(v.pregunta.para)}:</span> {v.pregunta.pregunta}
        </p>
      )}
      {v && (v.porQue || v.mas.length > 0) && (
        <details className="text-sm">
          <summary className="cursor-pointer text-xs text-marca">Ver más</summary>
          <div className="space-y-1 pt-2 text-tinta-suave">
            {v.porQue && <p>Por qué importa: {v.porQue}</p>}
            {v.mas.length > 0 && (
              <ul className="list-disc space-y-1 pl-4">
                {v.mas.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            )}
          </div>
        </details>
      )}
      {pie}
    </section>
  );
}

/** 👍 útil / 👎 no útil (con comentario opcional en el 👎). */
function Valorar({ t, onValorado }: { t: Turno; onValorado: (util: boolean) => void }) {
  const [comentando, setComentando] = useState(false);
  const [comentario, setComentario] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mandar = async (util: boolean, texto: string | null) => {
    setOcupado(true);
    setError(null);
    const r = await valorarRespuesta({ turno: t.id, util, comentario: texto });
    setOcupado(false);
    if (!r.ok) return setError(r.error.mensaje);
    setComentando(false);
    onValorado(util);
  };
  if (t.util !== null) {
    return <p className="text-xs text-tinta-suave">{t.util ? '👍 Marcaste esta respuesta como útil.' : '👎 Marcaste esta respuesta como no útil.'} Gracias.</p>;
  }
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2 text-xs">
        <span className="text-tinta-suave">¿Te sirvió?</span>
        <button type="button" disabled={ocupado} onClick={() => void mandar(true, null)} className="flex items-center gap-1 rounded-md border border-borde px-2 py-1 hover:bg-hover">
          <ThumbsUp className="size-3.5" /> Útil
        </button>
        <button type="button" disabled={ocupado} onClick={() => setComentando(true)} className="flex items-center gap-1 rounded-md border border-borde px-2 py-1 hover:bg-hover">
          <ThumbsDown className="size-3.5" /> No útil
        </button>
      </div>
      {comentando && (
        <div className="flex gap-2">
          <input
            value={comentario}
            maxLength={1000}
            onChange={(e) => setComentario(e.target.value)}
            placeholder="¿Qué faltó o qué estuvo mal? (opcional)"
            className="h-9 flex-1 rounded-md border border-borde bg-panel px-2 text-sm"
          />
          <button type="button" disabled={ocupado} onClick={() => void mandar(false, comentario.trim() || null)} className="rounded-md bg-marca px-3 text-sm text-white">
            Enviar
          </button>
        </div>
      )}
      {error && <p className="text-xs text-error">{error}</p>}
    </div>
  );
}

function Linea({ trozos }: { trozos: Trozo[] }): ReactNode {
  return trozos.map((x, i) =>
    x.tipo === 'negrita' ? (
      <strong key={i}>{x.texto}</strong>
    ) : x.tipo === 'codigo' ? (
      <code key={i} className="rounded bg-hover px-1 text-[0.85em]">
        {x.texto}
      </code>
    ) : (
      <Fragment key={i}>{x.texto}</Fragment>
    ),
  );
}

function Markdown({ texto }: { texto: string }) {
  const bloques: Bloque[] = parsearMarkdown(texto);
  return (
    <div className="space-y-2 text-sm leading-relaxed text-tinta">
      {bloques.map((b, i) => {
        if (b.tipo === 'titulo')
          return (
            <p key={i} className="font-semibold">
              <Linea trozos={b.trozos} />
            </p>
          );
        if (b.tipo === 'parrafo')
          return (
            <p key={i}>
              {b.lineas.map((l, j) => (
                <Fragment key={j}>
                  {j > 0 && <br />}
                  <Linea trozos={l} />
                </Fragment>
              ))}
            </p>
          );
        if (b.tipo === 'lista') {
          const Etiqueta = b.ordenada ? 'ol' : 'ul';
          return (
            <Etiqueta key={i} className={cn('space-y-0.5 pl-5', b.ordenada ? 'list-decimal' : 'list-disc')}>
              {b.items.map((it, j) => (
                <li key={j}>
                  <Linea trozos={it} />
                </li>
              ))}
            </Etiqueta>
          );
        }
        return (
          <div key={i} className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-borde">
                  {b.encabezado.map((c, j) => (
                    <th key={j} className="px-2 py-1 text-left font-semibold text-tinta-suave">
                      <Linea trozos={c} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-borde">
                {b.filas.map((f, j) => (
                  <tr key={j}>
                    {f.map((c, k) => (
                      <td key={k} className="px-2 py-1 tabular-nums">
                        <Linea trozos={c} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
