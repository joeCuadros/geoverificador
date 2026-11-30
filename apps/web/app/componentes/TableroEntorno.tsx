'use client';
import { ANILLOS_POR_OMISION, LIMITES_ANILLOS } from '@geoverificador/dominio/anillos';
import { etiquetaDeGrupo, type GrupoServicio } from '@geoverificador/dominio/categorias-servicio';
import { useEffect, useId, useMemo, useState, useSyncExternalStore, type FormEvent } from 'react';
import {
  ajustarRadios,
  anuncioDeEntorno,
  esIdDePeligro,
  filasDeGrupos,
  MEDIA_ESTRECHA,
  mismosRadios,
  resumenDeAnillos,
  seccionesAbiertasPorOmision,
  type SeccionDelTablero,
  serviciosParaMapa,
  textoDePorcentaje,
  textoDeConteo,
  textoDeRadio,
} from '../../lib/tablero.ts';
import { textoUbicacionAproximada } from '../../lib/ubicacion-aviso.ts';
import '../tablero.css';
import { EstadoChip } from './FichaPartes.tsx';
import { IconoInfo } from './Iconos.tsx';
import { ListaPeligros } from './ListaPeligros.tsx';
import { ListaServicios } from './ListaServicios.tsx';
import { Plegable } from './Plegable.tsx';
import { SemaforoIndicador } from './SemaforoIndicador.tsx';
import { BarraDeNivel, BarrasPorAnillo, IconoGrupo, InsigniaDeNivel } from './TableroPartes.tsx';
import type { EstadoEntorno } from './useEntorno.ts';

export interface PropsTablero {
  entorno: EstadoEntorno;
  radios: readonly number[];
  ocultos: readonly number[];
  grupo: GrupoServicio | null;
  servicioResaltado: string | null;
  servicioElegido: string | null;
  onRadios: (radios: number[]) => void;
  onReiniciarRadios: () => void;
  onAlternarAnillo: (radio: number) => void;
  onGrupo: (g: GrupoServicio | null) => void;
  onResaltarServicio: (id: string | null) => void;
  onServicio: (id: string) => void;
  /** El punto es el centro de un distrito (el aviso no trae coordenadas): todo el tablero lo dice. */
  aproximado?: string | null;
}

const TEXTO_DE_RESTABLECER = `Restablecer a ${ANILLOS_POR_OMISION.map(textoDeRadio).join(' y ')}`;
const OPCIONES_NUEVO_ANILLO = [1000, 1500, 2000, 2500, 3000, 4000, 5000];

/**
 * Los controles de los anillos: cuáles se ven en el mapa, el radio de cada uno (de 100 a 5 000 m, hasta tres) y volver a los de siempre. Lo que se escribe se aplica al
 * pulsar Intro o al salir del campo; agregar, quitar y restablecer se aplican al momento. Cambiar los radios vuelve a medir el entorno y también vale para el asistente.
 */
function ControlAnillos({ radios, ocultos, onRadios, onReiniciarRadios, onAlternarAnillo }: Pick<PropsTablero, 'radios' | 'ocultos' | 'onRadios' | 'onReiniciarRadios' | 'onAlternarAnillo'>) {
  const id = useId();
  const clave = radios.join(',');
  const [borrador, setBorrador] = useState<string[]>(() => radios.map(String));
  const [avisos, setAvisos] = useState<string[]>([]);
  // Si los radios cambian desde fuera (el asistente, por ejemplo), los campos los siguen.
  useEffect(() => setBorrador(radios.map(String)), [clave]); // eslint-disable-line react-hooks/exhaustive-deps

  function aplicar(textos: readonly string[]) {
    const r = ajustarRadios(textos);
    setAvisos(r.avisos);
    setBorrador(r.radios.map(String));
    if (!mismosRadios(r.radios, radios)) onRadios(r.radios);
  }
  const alEnviar = (e: FormEvent) => {
    e.preventDefault();
    aplicar(borrador);
  };
  const agregar = () => {
    const nuevo = OPCIONES_NUEVO_ANILLO.find((r) => !radios.includes(r)) ?? LIMITES_ANILLOS.maxM;
    setAvisos([]);
    onRadios([...radios, nuevo].sort((a, b) => a - b));
  };
  const quitar = (i: number) => {
    setAvisos([]);
    onRadios(radios.filter((_, j) => j !== i));
  };

  return (
    <form className="t-anillos" noValidate onSubmit={alEnviar} aria-label="Anillos del mapa" data-testid="control-anillos">
      <p className="t-ayuda">
        Elige qué anillos se ven en el mapa y cambia su radio ({textoDeRadio(LIMITES_ANILLOS.minM)} a {textoDeRadio(LIMITES_ANILLOS.maxM)}, hasta {LIMITES_ANILLOS.maxAnillos} anillos). También puedes pedirlo en el asistente («muéstrame a 2 km»).
      </p>
      <ul className="t-anillos-lista">
        {radios.map((r, i) => (
          <li key={i} className="t-anillo-fila" data-anillo={i}>
            <label className="t-casilla">
              <input type="checkbox" checked={!ocultos.includes(r)} onChange={() => onAlternarAnillo(r)} aria-label={`Ver en el mapa el anillo ${i + 1} (${textoDeRadio(r)})`} />
              <span className="t-casilla-texto">Ver en el mapa</span>
            </label>
            <span className="t-radio">
              <label htmlFor={`${id}-r${i}`}>Anillo {i + 1}, radio en metros</label>
              <input
                id={`${id}-r${i}`}
                type="number"
                inputMode="numeric"
                min={LIMITES_ANILLOS.minM}
                max={LIMITES_ANILLOS.maxM}
                step={50}
                value={borrador[i] ?? ''}
                onChange={(e) => setBorrador((b) => b.map((x, j) => (j === i ? e.target.value : x)))}
                onBlur={() => aplicar(borrador)}
              />
            </span>
            <button type="button" className="boton-secundario t-quitar" aria-label={`Quitar el anillo ${i + 1} (${textoDeRadio(r)})`} disabled={radios.length <= 1} onClick={() => quitar(i)}>
              Quitar
            </button>
          </li>
        ))}
      </ul>
      <div className="t-anillos-acciones">
        <button type="submit" className="boton-secundario">
          Aplicar radios
        </button>
        <button type="button" className="boton-secundario" disabled={radios.length >= LIMITES_ANILLOS.maxAnillos} onClick={agregar}>
          Agregar anillo
        </button>
        <button
          type="button"
          className="boton-secundario"
          onClick={() => {
            setAvisos([]);
            onReiniciarRadios();
          }}
        >
          {TEXTO_DE_RESTABLECER}
        </button>
      </div>
      <p className="t-avisos" aria-live="polite" aria-atomic="true">
        {avisos.join(' ')}
      </p>
    </form>
  );
}

/** ¿La pantalla es estrecha (la ficha ocupa toda la pantalla)? Se vuelve a leer si cambia el tamaño o se gira el teléfono; en el servidor, no. */
function useEstrecho(): boolean {
  return useSyncExternalStore(
    (aviso) => {
      const m = window.matchMedia(MEDIA_ESTRECHA);
      m.addEventListener('change', aviso);
      return () => m.removeEventListener('change', aviso);
    },
    () => window.matchMedia(MEDIA_ESTRECHA).matches,
    () => false,
  );
}

/** El tablero del entorno de un punto (ADR 0009): el semáforo con su porqué, las filas por grupo, los anillos del mapa, los servicios y los peligros cercanos. */
export function TableroEntorno(p: PropsTablero) {
  const { entorno, radios, ocultos, grupo, onGrupo } = p;
  const datos = entorno.datos;
  const filas = useMemo(() => (datos ? filasDeGrupos(datos) : []), [datos]);
  const [anuncio, setAnuncio] = useState('');
  const idGrupos = useId();
  // Las secciones plegables: lo que la persona abrió o cerró manda; mientras no toque una, vale el valor por omisión de esta pantalla (en el teléfono, solo los anillos abiertos).
  const estrecho = useEstrecho();
  const [elegidas, setElegidas] = useState<Partial<Record<SeccionDelTablero, boolean>>>({});
  const abierta = (s: SeccionDelTablero): boolean => elegidas[s] ?? seccionesAbiertasPorOmision(estrecho)[s];
  const alternar = (s: SeccionDelTablero) => setElegidas((e) => ({ ...e, [s]: !(e[s] ?? seccionesAbiertasPorOmision(estrecho)[s]) }));
  // Un servicio o un peligro que se elige desde el mapa abre la sección donde está su fila, para que se vea resaltada.
  useEffect(() => {
    if (!p.servicioElegido) return;
    const s: SeccionDelTablero = esIdDePeligro(p.servicioElegido) ? 'peligros' : 'servicios';
    setElegidas((e) => (e[s] ? e : { ...e, [s]: true }));
  }, [p.servicioElegido]);

  // Cuando llegan datos nuevos (otro punto, otros radios) se anuncia una sola vez, en una región de estado que siempre existe.
  useEffect(() => {
    if (entorno.tipo === 'listo' && datos) {
      const texto = `${p.aproximado ? `${textoUbicacionAproximada(p.aproximado)}. ` : ''}${anuncioDeEntorno(datos)}`;
      setAnuncio((a) => (a.trim() === texto ? `${texto} ` : texto));
    } else if (entorno.tipo === 'error' && entorno.mensaje) setAnuncio(entorno.mensaje);
  }, [datos, entorno.tipo, entorno.mensaje, p.aproximado]);

  const actualizando = entorno.tipo === 'cargando' && Boolean(datos);
  const enMapa = datos ? serviciosParaMapa(datos.servicios, datos.radios, { grupo, ocultos }).length : 0;
  const candidatos = datos ? serviciosParaMapa(datos.servicios, datos.radios, { grupo, ocultos, tope: Infinity }).length : 0;

  const controles = (
    <Plegable titulo="Anillos del mapa" resumen={resumenDeAnillos(radios, ocultos)} seccion="anillos" abierto={abierta('anillos')} onAlternar={() => alternar('anillos')}>
      <ControlAnillos radios={radios} ocultos={ocultos} onRadios={p.onRadios} onReiniciarRadios={p.onReiniciarRadios} onAlternarAnillo={p.onAlternarAnillo} />
    </Plegable>
  );

  return (
    <section id="ficha-entorno" className="tablero" aria-labelledby="tablero-titulo" aria-busy={entorno.tipo === 'cargando'} data-testid="tablero" data-estado={entorno.tipo}>
      <div className="f-grupo-cab">
        <h3 id="tablero-titulo" tabIndex={-1}>
          Entorno por anillos
        </h3>
        <EstadoChip estado="informativo" texto="Convención, no recomendación" />
      </div>
      {p.aproximado && (
        <p className="f-aproximada" role="note" data-testid="entorno-aproximado">
          <IconoInfo />
          <span>{textoUbicacionAproximada(p.aproximado)}</span>
        </p>
      )}
      <p className="f-prosa f-grupo-resumen">
        Cuántos servicios hay alrededor del punto, a qué distancia y de qué fuente salen. El semáforo combina esos conteos con pesos que están a la vista: describe qué tan servido está el lugar según los datos, no dice dónde conviene vivir.
      </p>

      {/* Con datos, los controles van después del semáforo (lo primero que se quiere ver); sin ellos (cargando o con error) van aquí, para poder cambiar los radios. */}
      {!datos && controles}

      {entorno.tipo === 'cargando' && !datos && (
        <p className="t-estado" data-testid="entorno-cargando">
          Midiendo los servicios alrededor del punto…
        </p>
      )}
      {entorno.tipo === 'error' && (
        <div className="t-error" role="alert">
          <p className="mensaje-error">{entorno.mensaje}</p>
          <button type="button" onClick={entorno.reintentar}>
            Reintentar
          </button>
        </div>
      )}

      {datos && (
        <div className={`t-cuerpo${actualizando ? ' t-actualizando' : ''}`}>
          {actualizando && (
            <p className="t-estado" aria-hidden="true">
              Actualizando con los nuevos radios…
            </p>
          )}
          <SemaforoIndicador entorno={datos} />

          {controles}

          <Plegable
            titulo="Por grupo de servicio"
            resumen={grupo ? `filtro: ${etiquetaDeGrupo(grupo)}` : textoDeConteo(filas.length, 'grupo', 'grupos')}
            seccion="grupos"
            abierto={abierta('grupos')}
            onAlternar={() => alternar('grupos')}
          >
            <div className="t-grupos">
              <p className="t-ayuda">Cada fila cuenta los servicios del grupo dentro de cada anillo. Toca un grupo para ver solo sus servicios en el mapa y en la lista.</p>
              {grupo && (
                <button type="button" className="boton-secundario t-quitar-filtro" onClick={() => onGrupo(null)}>
                  Grupo: {etiquetaDeGrupo(grupo)}. Quitar filtro
                </button>
              )}
              <ul className="t-filas" aria-label="Por grupo de servicio">
                {filas.map((f) => (
                  <li key={f.grupo} className={`t-fila nivel-${f.nivel}${f.contabiliza ? '' : ' t-fila-sin-peso'}`} data-grupo={f.grupo} data-nivel={f.nivel}>
                    <button type="button" className="t-fila-boton" aria-pressed={grupo === f.grupo} aria-label={`Filtrar por ${f.etiqueta}`} aria-describedby={`${idGrupos}-${f.grupo}`} onClick={() => onGrupo(grupo === f.grupo ? null : f.grupo)}>
                      <span id={`${idGrupos}-${f.grupo}`} className="t-fila-datos">
                        <span className="t-fila-cab">
                          <IconoGrupo grupo={f.grupo} />
                          <span className="t-fila-nombre">{f.etiqueta}</span>
                          <InsigniaDeNivel nivel={f.nivel} />
                          <span className="t-pct">
                            {textoDePorcentaje(f.pct)}
                            <span className="solo-lectores"> de la meta</span>
                          </span>
                        </span>
                        <BarraDeNivel pct={f.pct} nivel={f.nivel} umbrales={datos.pesos.umbrales} />
                        <BarrasPorAnillo fila={f} />
                        {!f.contabiliza && <span className="t-nota">Se cuenta y se muestra, pero no suma ni resta en el semáforo (peso 0).</span>}
                        {f.ausente && <span className="t-nota">Sin servicios de este grupo en los datos dentro de los anillos: puede ser un dato no cargado de la zona.</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </Plegable>

          <Plegable
            titulo="Servicios cercanos"
            resumen={grupo ? `${etiquetaDeGrupo(grupo)}: ${textoDeConteo(datos.servicios.filter((s) => s.grupo === grupo).length, 'servicio', 'servicios')}` : textoDeConteo(datos.servicios.length, 'servicio', 'servicios')}
            seccion="servicios"
            abierto={abierta('servicios')}
            onAlternar={() => alternar('servicios')}
          >
            {enMapa < candidatos && (
              <p className="t-ayuda" data-testid="nota-cupo-mapa">
                El mapa dibuja {enMapa} de {candidatos} servicios (los más cercanos de cada grupo) para que se pueda leer; la lista de abajo trae todos. Filtra por grupo para ver todos los de uno.
              </p>
            )}
            <ListaServicios
              servicios={datos.servicios}
              radios={datos.radios}
              fuentes={datos.fuentes}
              grupo={grupo}
              onGrupo={onGrupo}
              servicioResaltado={p.servicioResaltado}
              servicioElegido={p.servicioElegido}
              onResaltarServicio={p.onResaltarServicio}
              onServicio={p.onServicio}
            />
          </Plegable>

          <Plegable titulo="Peligros cercanos" resumen={textoDeConteo(datos.peligros.length, 'peligro', 'peligros')} seccion="peligros" abierto={abierta('peligros')} onAlternar={() => alternar('peligros')}>
            <div className="t-peligros" data-testid="peligros">
              <p className="t-ayuda">Es contexto de riesgo tomado de los datos, no una evaluación de peligro. Los más cercanos restan puntos al semáforo, con un tope.</p>
              <ListaPeligros
                peligros={datos.peligros}
                radios={datos.radios}
                fuentes={datos.fuentes}
                peligroResaltado={p.servicioResaltado}
                peligroElegido={p.servicioElegido}
                onResaltar={p.onResaltarServicio}
                onElegir={p.onServicio}
              />
            </div>
          </Plegable>

          <details className="f-mas t-fuentes">
            <summary>Fuentes de estos datos ({Object.keys(datos.fuentes).length})</summary>
            <ul className="f-lista">
              {Object.entries(datos.fuentes).map(([k, f]) => (
                <li key={k} className="f-prosa">
                  <strong>{f.nombre}</strong>
                  {f.fecha ? `, datos del ${f.fecha}` : ', sin fecha registrada'}
                  {f.licencia ? `. Licencia: ${f.licencia}${f.licenciaVerificada ? '' : ' (sin verificar)'}` : '. Sin licencia registrada'}.
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}
      <p className="solo-lectores" aria-live="polite" aria-atomic="true" data-testid="anuncio-de-entorno">
        {anuncio}
      </p>
    </section>
  );
}
