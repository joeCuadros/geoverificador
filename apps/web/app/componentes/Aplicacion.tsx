'use client';
import { ANILLOS_POR_OMISION } from '@geoverificador/dominio/anillos';
import type { GrupoServicio } from '@geoverificador/dominio/categorias-servicio';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { MapaDeRespuesta } from '../../lib/mapa-respuesta.ts';
import type { AvisoApi, Marcador } from '../../lib/marcadores.ts';
import { alternarAvisoAComparar, alternarOculto, anillosDeRespuesta, esIdDePeligro, MAX_COMPARAR, ocultosVigentes, type AvisoAComparar, type FuenteDeEntornoPedida } from '../../lib/tablero.ts';
import { avisosNavegables, textoDePosicion, textoUbicacionAproximada, vecinoDeAviso, type AvisoNavegable } from '../../lib/ubicacion-aviso.ts';
import { BarraDeFicha, type NavegacionDeAvisos } from './BarraDeFicha.tsx';
import { Buscador } from './Buscador.tsx';
import { Chat } from './Chat.tsx';
import { CompararAvisos } from './CompararAvisos.tsx';
import { Ficha } from './Ficha.tsx';
import { Mapa } from './Mapa.tsx';
import { Onboarding } from './Onboarding.tsx';
import type { PropsTablero } from './TableroEntorno.tsx';
import { MAPA_VACIO, type PuntoElegido } from './tipos.ts';
import { useEntorno } from './useEntorno.ts';
import { useFicha } from './useFicha.ts';
import { useViaje } from './useViaje.ts';

export type { PuntoElegido } from './tipos.ts';

/** El lateral que acompaña al asistente: la ficha del punto o, si se agregaron avisos a comparar, la comparación (dos vistas con pestañas; sin avisos, solo la ficha). */
type Vista = 'ficha' | 'comparar';

/** El foco se perdió si no está en ningún control, o está en uno que ya no se ve (el botón de un resultado que se cerró, el de la ficha que se cerró). */
function focoPerdido(): boolean {
  const a = document.activeElement as HTMLElement | null;
  return !a || a === document.body || !a.isConnected || a.getClientRects().length === 0;
}

const MENSAJE_FICHA = 'Se abrió la ficha del punto, junto al asistente.';
const mensajeDeAviso = (a: AvisoNavegable): string =>
  `${textoDePosicion(a.posicion, a.total)}: ${a.titulo}. ${a.ubicacion.tipo === 'aproximada' ? `${textoUbicacionAproximada(a.ubicacion.distrito)}. ` : ''}Se abrió su ficha y su entorno junto al asistente.`;
const MENSAJE_CIERRE = 'Se cerró la ficha del punto.';
const MENSAJE_AVISO = 'El aviso quedó resaltado en el asistente.';
const MENSAJE_SERVICIO = 'El servicio quedó resaltado en la lista de la ficha del punto.';
const MENSAJE_PELIGRO = 'El peligro quedó resaltado en la lista de la ficha del punto.';

/**
 * El espacio de trabajo: arriba la barra con el nombre y la ayuda; debajo, en columnas, el asistente, la ficha del punto elegido (solo cuando hay uno) y el mapa.
 * Se influyen entre sí:
 *  · una tarjeta de aviso enfoca su marcador y un marcador resalta su tarjeta;
 *  · una fila de la ficha resalta su lugar en el mapa y un lugar del mapa resalta su fila;
 *  · el trabajo, los sectores y el viaje que midió el asistente se dibujan en el mapa.
 * El asistente no se esconde nunca: la ficha se abre a su lado y se cierra con su botón, y el foco vuelve a donde estaba.
 */
export function Aplicacion() {
  const [punto, setPunto] = useState<PuntoElegido | null>(null);
  const [marcadores, setMarcadores] = useState<Marcador[]>([]);
  // Los avisos de la lista a la que pertenece el aviso cuya ficha está abierta: de ahí salen «Aviso 2 de 5», el anterior y el siguiente.
  const [listaDeAvisos, setListaDeAvisos] = useState<AvisoNavegable[]>([]);
  const [avisosDeLaBusqueda, setAvisosDeLaBusqueda] = useState<AvisoApi[]>([]);
  const [respuesta, setRespuesta] = useState<MapaDeRespuesta>(MAPA_VACIO);
  const [avisoActivo, setAvisoActivo] = useState<number | null>(null);
  const [enfocar, setEnfocar] = useState<{ id: number; n: number } | null>(null);
  const [lugarActivo, setLugarActivo] = useState<string | null>(null);
  const [vista, setVista] = useState<Vista>('ficha');
  // Los anillos de servicio (ADR 0009): los radios que se miden y se dibujan (los que dice el asistente o los que cambia la persona en el tablero), cuáles se ocultaron
  // (por su radio), el grupo de servicios que se filtra y el servicio resaltado (ratón o foco) o elegido (clic): el mismo identificador en el mapa y en el tablero.
  const [radios, setRadios] = useState<number[]>(() => [...ANILLOS_POR_OMISION]);
  const [ocultos, setOcultos] = useState<number[]>([]);
  const [grupoServicios, setGrupoServicios] = useState<GrupoServicio | null>(null);
  const [servicioResaltado, setServicioResaltado] = useState<string | null>(null);
  const [servicioElegido, setServicioElegido] = useState<string | null>(null);
  const [comparar, setComparar] = useState<AvisoAComparar[]>([]);
  const radiosActuales = useRef(radios);
  const compararActual = useRef(comparar);
  const id = useId();
  const [anuncio, setAnuncio] = useState('');
  // Cuántas veces se eligió un punto: al cambiar, si el foco se perdió, se lleva al título de la ficha.
  const [eleccionesN, setEleccionesN] = useState(0);
  const elecciones = useRef(0);
  const atendida = useRef(0); // la última elección cuyo foco ya se llevó a la ficha mientras se armaba
  const temporizador = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** El control que tenía el foco cuando se abrió la ficha: al cerrarla, el foco vuelve ahí. */
  const origenFicha = useRef<HTMLElement | null>(null);
  /** La elección cuya ficha, al armarse, lleva el foco a su título aunque el foco siga en un control visible (se pidió desde un botón: el de una tarjeta, el de un cuadro del mapa). */
  const [eleccionConFoco, setEleccionConFoco] = useState(0);
  const cuerpoFicha = useRef<HTMLDivElement>(null);

  const { estado: ficha, reintentar } = useFicha(punto);
  const reporte = ficha.tipo === 'listo' ? ficha.reporte : null;
  const lat = punto?.lat;
  const lon = punto?.lon;
  // El entorno de un aviso con coordenadas se pide por el aviso (GET /api/entorno?aviso=ID: así vale la regla de publicación del ADR 0002); el de un punto, por sus coordenadas.
  const fuenteDeEntorno: FuenteDeEntornoPedida | null = punto === null ? null : punto.avisoId !== undefined && !punto.aproximado ? { tipo: 'aviso', id: punto.avisoId } : { tipo: 'punto', lat: punto.lat, lon: punto.lon };
  const entorno = useEntorno(fuenteDeEntorno, radios);

  const aviso = useMemo(() => marcadores.find((m) => m.id === avisoActivo) ?? null, [marcadores, avisoActivo]);
  const trabajo = respuesta.lugares.find((l) => l.rol === 'trabajo') ?? null;
  const viaje = useViaje(aviso, trabajo, respuesta.pideViaje);

  /** Anuncia una vez un cambio que no hizo la persona con el control que cambió (la ficha que se abre por un clic en el mapa, por ejemplo). */
  const anunciar = useCallback((mensaje: string) => {
    setAnuncio(mensaje);
    clearTimeout(temporizador.current);
    // Se vacía a los pocos segundos para que el mismo mensaje pueda repetirse.
    temporizador.current = setTimeout(() => setAnuncio(''), 5000);
  }, []);
  useEffect(() => () => clearTimeout(temporizador.current), []);

  /** Cambia los radios de los anillos: los ocultos que ya no existen se olvidan y el servicio elegido (de otro anillo) se suelta. */
  const cambiarRadios = useCallback((nuevos: number[]) => {
    radiosActuales.current = nuevos;
    setRadios(nuevos);
    setOcultos((o) => ocultosVigentes(o, nuevos));
    setServicioElegido(null);
  }, []);

  /** Los anillos que trajo una respuesta del asistente («muéstrame a 2 km»). Una respuesta sin ellos (anterior a los anillos) no los toca. */
  const anillosDelAsistente = useCallback(
    (mapa: MapaDeRespuesta) => {
      const nuevos = anillosDeRespuesta(mapa, radiosActuales.current);
      if (nuevos !== radiosActuales.current) cambiarRadios(nuevos);
    },
    [cambiarRadios],
  );

  const alternarComparar = useCallback(
    (aviso: AvisoAComparar) => {
      const r = alternarAvisoAComparar(compararActual.current, aviso);
      if (r.lleno) {
        anunciar(`Solo se pueden comparar ${MAX_COMPARAR} avisos. Quita uno para agregar otro.`);
        return;
      }
      compararActual.current = r.lista;
      setComparar(r.lista);
      anunciar(r.lista.some((a) => a.id === aviso.id) ? `Aviso agregado a la comparación: ${r.lista.length} de ${MAX_COMPARAR}. Quedó la pestaña «Comparar» junto a la ficha.` : `Aviso quitado de la comparación: quedan ${r.lista.length}.`);
    },
    [anunciar],
  );

  // Si la ficha ya estaba abierta, elegir otro punto solo cambia su contenido: no se anuncia otra vez ni cambia a dónde vuelve el foco al cerrarla.
  const hayPunto = useRef(false);
  useEffect(() => {
    hayPunto.current = punto !== null;
  }, [punto]);

  const elegir = useCallback(
    (p: PuntoElegido, opciones: { desde?: HTMLElement | null; mensaje?: string } = {}) => {
      if (!hayPunto.current) {
        hayPunto.current = true;
        const a = document.activeElement;
        origenFicha.current = a instanceof HTMLElement && a !== document.body ? a : null;
        anunciar(opciones.mensaje ?? MENSAJE_FICHA);
      } else if (opciones.mensaje) anunciar(opciones.mensaje);
      // Lo pidió un botón (el de una tarjeta, el de un cuadro del mapa): al cerrar la ficha el foco vuelve a él y, al armarse, la ficha lleva el foco a su título.
      if (opciones.desde !== undefined) {
        origenFicha.current = opciones.desde;
        setEleccionConFoco(elecciones.current + 1);
      }
      setPunto(p);
      setVista('ficha');
      setLugarActivo(null);
      setGrupoServicios(null);
      setServicioElegido(null);
      setServicioResaltado(null);
      elecciones.current += 1;
      setEleccionesN((n) => n + 1);
    },
    [anunciar],
  );

  /** Abre la ficha y el entorno de un aviso de una lista: su punto si trae coordenadas o, si no, el centro de su distrito (aproximado). */
  const abrirAviso = useCallback(
    (a: AvisoNavegable, opciones: { desde?: HTMLElement | null }) => {
      const u = a.ubicacion;
      setAvisoActivo(a.id);
      elegir({ lat: u.lat, lon: u.lon, origen: 'aviso', etiqueta: a.titulo, avisoId: a.id, aproximado: u.tipo === 'aproximada' ? { distrito: u.distrito } : null }, { mensaje: mensajeDeAviso(a), ...opciones });
    },
    [elegir],
  );

  /** El botón «Ver ficha y entorno» de una tarjeta (o del cuadro de un marcador): abre ese aviso y recuerda la lista de su búsqueda para ir al anterior y al siguiente. */
  const verEntornoDeAviso = useCallback(
    (aviso: AvisoApi, lista: readonly AvisoApi[], desde: HTMLElement | null) => {
      const navegables = avisosNavegables(lista);
      const a = navegables.find((x) => x.id === aviso.id);
      if (!a) return;
      setListaDeAvisos(navegables);
      abrirAviso(a, { desde });
    },
    [abrirAviso],
  );

  const irAlVecino = useCallback(
    (sentido: -1 | 1) => {
      const id = punto?.avisoId;
      const v = id === undefined ? null : vecinoDeAviso(listaDeAvisos, id, sentido);
      if (v) abrirAviso(v, {});
    },
    [abrirAviso, listaDeAvisos, punto?.avisoId],
  );

  const cerrarFicha = useCallback(() => {
    hayPunto.current = false;
    setPunto(null);
    setLugarActivo(null);
    setGrupoServicios(null);
    setServicioElegido(null);
    setServicioResaltado(null);
    anunciar(MENSAJE_CIERRE);
    const origen = origenFicha.current;
    origenFicha.current = null;
    // Después de quitar la columna: el foco vuelve al control que la abrió o, si ya no está, al asistente.
    requestAnimationFrame(() => {
      if (origen && origen.isConnected && origen.getClientRects().length > 0) origen.focus();
      else document.getElementById('panel')?.focus();
    });
  }, [anunciar]);

  const alResultado = useCallback((m: Marcador[], mapa: MapaDeRespuesta, avisos: AvisoApi[]) => {
    setMarcadores(m);
    setAvisosDeLaBusqueda(avisos);
    setRespuesta(mapa);
    anillosDelAsistente(mapa);
    // Ningún aviso queda elegido de antemano: el orden de la lista no es una recomendación. La ruta al trabajo se dibuja para el aviso que la persona elige
    // con su tarjeta o su marcador (mientras no elija, se le dice).
    setAvisoActivo(null);
    setEnfocar(null);
  }, [anillosDelAsistente]);

  const elegirServicio = useCallback(
    (servicio: string) => {
      setServicioElegido((actual) => (actual === servicio ? null : servicio));
      setVista('ficha');
      anunciar(esIdDePeligro(servicio) ? MENSAJE_PELIGRO : MENSAJE_SERVICIO);
    },
    [anunciar],
  );

  const elegirLugar = useCallback((lugar: string) => {
    setLugarActivo(lugar);
    setVista('ficha');
  }, []);

  useEffect(() => {
    radiosActuales.current = radios;
  }, [radios]);
  useEffect(() => {
    compararActual.current = comparar;
  }, [comparar]);

  // Al elegir un punto con el buscador (o con el aviso de un cuadro) el control que tenía el foco desaparece: sin esto el foco caería al inicio de la página.
  // Se lleva al título de la ficha; si el foco sigue en un control visible (el mapa, el botón del centro), no se toca. Al terminar de armarse, la ficha lo vuelve a poner en su título.
  // Se reintenta cada vez que cambia el estado de la ficha (vacío → armando → lista o error): el título que existe al elegir puede ser el de la ficha anterior, que se reemplaza.
  useEffect(() => {
    if (eleccionesN === 0 || ficha.tipo === 'vacio' || atendida.current === eleccionesN) return;
    const cuadro = requestAnimationFrame(() => {
      if (ficha.tipo === 'cargando' || ficha.tipo === 'error') atendida.current = eleccionesN;
      if (!focoPerdido()) return;
      const titulo = document.querySelector<HTMLElement>('#ficha-panel h2');
      if (!titulo) return;
      titulo.tabIndex = -1;
      titulo.focus();
    });
    return () => cancelAnimationFrame(cuadro);
  }, [eleccionesN, ficha.tipo]);

  // Escape cierra la ficha y el foco vuelve a donde estaba. Lo que ya usa Escape para lo suyo (el cuadro de ayuda, la lista del buscador, el panel de capas, un cuadro del mapa)
  // lo atiende primero y no lo deja llegar hasta aquí.
  const hayFicha = punto !== null && vista === 'ficha';
  useEffect(() => {
    if (!hayFicha) return;
    const alTeclear = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const objetivo = e.target instanceof Element ? e.target : null;
      if (objetivo?.closest('[role="dialog"], .capas-panel, .buscador, .leaflet-popup')) return;
      e.preventDefault();
      cerrarFicha();
    };
    document.addEventListener('keydown', alTeclear);
    return () => document.removeEventListener('keydown', alTeclear);
  }, [hayFicha, cerrarFicha]);

  // Sin punto no hay ficha que ver: el lateral muestra la comparación. Sin avisos que comparar, solo hay ficha.
  const vistaActual: Vista = comparar.length > 0 && (vista === 'comparar' || !punto) ? 'comparar' : 'ficha';
  const pestanas: { id: Vista; texto: string }[] = [...(punto ? [{ id: 'ficha' as const, texto: 'Ficha del punto' }] : []), { id: 'comparar', texto: `Comparar (${comparar.length})` }];
  const hayLateral = punto !== null || comparar.length > 0;

  /** Lo que la ficha muestra del entorno: el semáforo, los anillos, los grupos, los servicios y los peligros (mismo estado que el mapa). */
  const tablero: PropsTablero = {
    entorno,
    radios,
    ocultos,
    grupo: grupoServicios,
    servicioResaltado,
    servicioElegido,
    onRadios: cambiarRadios,
    onReiniciarRadios: () => cambiarRadios([...ANILLOS_POR_OMISION]),
    onAlternarAnillo: (radio) => setOcultos((o) => alternarOculto(o, radio)),
    onGrupo: (g) => {
      setGrupoServicios(g);
      setServicioElegido(null);
    },
    onResaltarServicio: setServicioResaltado,
    onServicio: elegirServicio,
    aproximado: punto?.aproximado?.distrito ?? null,
  };

  const idAvisoActual = punto?.avisoId;
  const avisoDeLaFicha = idAvisoActual === undefined ? undefined : listaDeAvisos.find((a) => a.id === idAvisoActual);
  const navegacion: NavegacionDeAvisos | null =
    avisoDeLaFicha && listaDeAvisos.length > 1
      ? { posicion: avisoDeLaFicha.posicion, total: avisoDeLaFicha.total, anterior: vecinoDeAviso(listaDeAvisos, avisoDeLaFicha.id, -1) ? () => irAlVecino(-1) : null, siguiente: vecinoDeAviso(listaDeAvisos, avisoDeLaFicha.id, 1) ? () => irAlVecino(1) : null }
      : null;

  return (
    <div className={`app${hayLateral ? ' app-con-ficha' : ''}`}>
      <a className="saltar" href="#panel">Saltar al asistente</a>
      {punto && (
        <a className="saltar" href="#ficha-panel">
          Saltar a la ficha del punto
        </a>
      )}
      <a className="saltar" href="#zona-mapa">Saltar al mapa</a>
      <header className="banda">
        <span className="banda-marca" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 11 12 4l9 7" />
            <path d="M5 10v10h14V10" />
            <path d="m9 15 2 2 4-4" />
          </svg>
        </span>
        <div className="banda-nombre">
          <h1>GeoVerificador</h1>
          <p>Predios de Arequipa</p>
        </div>
        <Onboarding />
      </header>

      {/* El nombre de la región no repite «Mapa»: el mapa mismo (grupo de Mapa.tsx) ya se llama «Mapa de Arequipa…». tabIndex -1 para que el enlace de salto mueva el foco también en Safari. */}
      <section id="zona-mapa" className="zona-mapa" aria-label="Buscar y elegir un punto" tabIndex={-1}>
        <Buscador onElegir={(lat, lon, etiqueta) => elegir({ lat, lon, origen: 'busqueda', etiqueta })} />
        <Mapa
          marcadores={marcadores}
          avisoActivo={avisoActivo}
          enfocar={enfocar}
          punto={punto}
          reporte={reporte}
          lugarActivo={lugarActivo}
          respuesta={respuesta}
          viaje={viaje}
          radios={radios}
          ocultos={ocultos}
          entorno={entorno.datos}
          grupoServicios={grupoServicios}
          servicioResaltado={servicioResaltado}
          servicioElegido={servicioElegido}
          onResaltarServicio={setServicioResaltado}
          onServicio={elegirServicio}
          onElegir={(lat, lon, origen, etiqueta) => elegir({ lat, lon, origen, etiqueta })}
          onAviso={(m) => {
            // Un marcador resalta su tarjeta en el asistente.
            setAvisoActivo(m.id);
            anunciar(MENSAJE_AVISO);
          }}
          onVerFichaAviso={(m, boton) => {
            const aviso = avisosDeLaBusqueda.find((x) => x.id === m.id);
            if (aviso) verEntornoDeAviso(aviso, avisosDeLaBusqueda, boton);
            else {
              setAvisoActivo(m.id);
              elegir({ lat: m.lat, lon: m.lon, origen: 'aviso', etiqueta: m.titulo, avisoId: m.id }, { desde: boton });
            }
          }}
          onLugar={elegirLugar}
        />
      </section>

      <main id="panel" className="panel" tabIndex={-1} aria-label="Asistente">
        <div className="cuerpo-panel">
          {respuesta.pideViaje && trabajo && marcadores.length > 0 && avisoActivo === null && (
            <p className="viaje-estado nota-viaje">Para ver la ruta al trabajo en el mapa, elige un aviso: pulsa «Ver en el mapa» en su tarjeta o toca su marcador.</p>
          )}
          <Chat
            onResultado={alResultado}
            activo={avisoActivo}
            viaje={viaje}
            punto={punto}
            anillos={radios}
            onMapa={anillosDelAsistente}
            comparados={comparar.map((a) => a.id)}
            onComparar={alternarComparar}
            onEnfocar={(m) => {
              setAvisoActivo(m.id);
              setEnfocar((e) => ({ id: m.id, n: (e?.n ?? 0) + 1 }));
            }}
            onVerEntorno={(aviso, lista, boton) => verEntornoDeAviso(aviso, lista, boton)}
          />
        </div>
      </main>

      {hayLateral && (
        <section id="ficha-panel" className="panel-ficha" aria-label={vistaActual === 'ficha' ? 'Ficha del punto' : 'Comparar avisos'} tabIndex={-1}>
          {/* Con avisos por comparar, el lateral tiene dos vistas (la ficha y la comparación): pestañas que se recorren con las flechas. Sin ellos no hay pestañas. */}
          {comparar.length > 0 && (
            <div className="pestanas" role="tablist" aria-label="Ficha y comparación">
              {pestanas.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  id={`${id}-pestana-${p.id}`}
                  aria-selected={vistaActual === p.id}
                  aria-controls={`${id}-panel-${p.id}`}
                  tabIndex={vistaActual === p.id ? 0 : -1}
                  className="pestana"
                  onClick={() => setVista(p.id)}
                  onKeyDown={(e) => {
                    const i = pestanas.findIndex((x) => x.id === p.id);
                    const destino = e.key === 'ArrowRight' ? pestanas[(i + 1) % pestanas.length] : e.key === 'ArrowLeft' ? pestanas[(i - 1 + pestanas.length) % pestanas.length] : e.key === 'Home' ? pestanas[0] : e.key === 'End' ? pestanas[pestanas.length - 1] : null;
                    if (!destino) return;
                    e.preventDefault();
                    setVista(destino.id);
                    document.getElementById(`${id}-pestana-${destino.id}`)?.focus();
                  }}
                >
                  {p.texto}
                </button>
              ))}
            </div>
          )}
          {punto && vistaActual === 'ficha' && (
            <BarraDeFicha titulo={punto.etiqueta ?? 'Ficha del punto'} lista={ficha.tipo === 'listo'} clave={`${punto.lat},${punto.lon},${punto.avisoId ?? ''}`} zona={cuerpoFicha} navegacion={navegacion} onCerrar={cerrarFicha} />
          )}
          {punto && (
            <div ref={cuerpoFicha} className="cuerpo-ficha" {...(comparar.length > 0 ? { role: 'tabpanel', id: `${id}-panel-ficha`, 'aria-labelledby': `${id}-pestana-ficha`, hidden: vistaActual !== 'ficha' } : {})}>
              <Ficha punto={punto} estado={ficha} onReintentar={reintentar} lugarActivo={lugarActivo} onLugar={elegirLugar} tablero={tablero} moverFoco={eleccionConFoco === eleccionesN} />
            </div>
          )}
          {comparar.length > 0 && (
            <div className="cuerpo-ficha" role="tabpanel" id={`${id}-panel-comparar`} aria-labelledby={`${id}-pestana-comparar`} hidden={vistaActual !== 'comparar'}>
              <CompararAvisos
                avisos={comparar}
                radios={radios}
                onQuitar={(avisoId) => alternarComparar(comparar.find((a) => a.id === avisoId)!)}
                onVaciar={() => {
                  compararActual.current = [];
                  setComparar([]);
                  anunciar('Comparación vaciada.');
                }}
                onVerFicha={(avisoId, boton) => {
                  const aviso = avisosDeLaBusqueda.find((x) => x.id === avisoId);
                  if (aviso) verEntornoDeAviso(aviso, avisosDeLaBusqueda, boton);
                }}
              />
            </div>
          )}
        </section>
      )}
      {/* Una sola región de estado, siempre presente (una que aparece con el texto ya puesto no siempre se lee). La ficha tiene la suya para «Armando…» y «… está lista». */}
      <p role="status" className="solo-lectores" data-testid="anuncio-de-pestana">
        {anuncio}
      </p>
    </div>
  );
}
