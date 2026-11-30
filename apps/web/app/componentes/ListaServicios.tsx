'use client';
import { etiquetaDeGrupo, type GrupoServicio } from '@geoverificador/dominio/categorias-servicio';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FuenteDeEntorno } from '../../lib/entorno.ts';
import { filtrarServicios, textoDeAnillo, textoDeDistancia, textoDeFuente, textoDeRadio } from '../../lib/tablero.ts';
import type { ServicioCercano } from '@geoverificador/dominio/anillos';
import { IconoGrupo } from './TableroPartes.tsx';

const TAMANO_DE_PAGINA = 20;

interface Props {
  servicios: readonly ServicioCercano[];
  radios: readonly number[];
  fuentes: Record<string, FuenteDeEntorno>;
  grupo: GrupoServicio | null;
  onGrupo: (g: GrupoServicio | null) => void;
  servicioResaltado: string | null;
  servicioElegido: string | null;
  onResaltarServicio: (id: string | null) => void;
  onServicio: (id: string) => void;
}

/**
 * Los servicios dentro de los anillos, del más cercano al más lejano (el orden es la distancia, no una calificación). Se filtran por grupo (el mismo filtro de las filas del
 * tablero, que también aplica al mapa) y por anillo («hasta 1 km» incluye lo de adentro). Cada uno dice su distancia, su anillo y de qué fuente sale. Cada servicio es un
 * botón: al pasar el ratón o el foco se resalta su marcador en el mapa, y el marcador resalta su fila; al activarlo se elige y el mapa abre su cuadro.
 */
export function ListaServicios({ servicios, radios, fuentes, grupo, onGrupo, servicioResaltado, servicioElegido, onResaltarServicio, onServicio }: Props) {
  const id = useId();
  const [hastaAnillo, setHastaAnillo] = useState<number | null>(null);
  const [mostrados, setMostrados] = useState(TAMANO_DE_PAGINA);
  const lista = useRef<HTMLUListElement>(null);

  // Si cambian los radios, el filtro por anillo que ya no existe se quita.
  const anilloVigente = hastaAnillo !== null && hastaAnillo < radios.length ? hastaAnillo : null;
  const filtrados = useMemo(() => filtrarServicios(servicios, radios, { grupo, hastaAnillo: anilloVigente }), [servicios, radios, grupo, anilloVigente]);
  const total = useMemo(() => filtrarServicios(servicios, radios, { grupo: null, hastaAnillo: null }).length, [servicios, radios]);

  // Otro filtro vuelve a la primera página.
  useEffect(() => setMostrados(TAMANO_DE_PAGINA), [grupo, anilloVigente]);

  // Un servicio que se eligió desde el mapa entra en la lista: si está más allá de lo mostrado, se muestra, y la fila se acerca a la vista.
  useEffect(() => {
    if (!servicioElegido) return;
    const i = filtrados.findIndex((s) => s.id === servicioElegido);
    if (i >= mostrados) setMostrados(i + 1);
  }, [servicioElegido, filtrados, mostrados]);
  useEffect(() => {
    if (!servicioElegido) return;
    const fila = lista.current?.querySelector<HTMLElement>(`[data-servicio="${CSS.escape(servicioElegido)}"]`);
    fila?.scrollIntoView({ block: 'nearest' });
  }, [servicioElegido, mostrados]);

  const visibles = filtrados.slice(0, mostrados);
  const cuenta =
    filtrados.length === 0
      ? 'No hay servicios con este filtro.'
      : `Mostrando ${visibles.length} de ${filtrados.length}${filtrados.length !== total ? ` (de ${total} en total)` : ''}, del más cercano al más lejano.`;

  return (
    <div className="t-servicios" data-testid="lista-servicios">
      <h4 id={`${id}-t`}>Servicios cercanos</h4>
      <div className="t-filtros">
        <div role="group" aria-label="Mostrar servicios hasta" className="t-segmentos">
          <button type="button" className="t-segmento" aria-pressed={anilloVigente === null} onClick={() => setHastaAnillo(null)}>
            Todos
          </button>
          {radios.map((r, i) => (
            <button key={r} type="button" className="t-segmento" aria-pressed={anilloVigente === i} data-anillo={i} onClick={() => setHastaAnillo(i)}>
              Hasta {textoDeRadio(r)}
            </button>
          ))}
        </div>
        {grupo && (
          <button type="button" className="boton-secundario t-quitar-filtro" onClick={() => onGrupo(null)}>
            Grupo: {etiquetaDeGrupo(grupo)}. Quitar filtro
          </button>
        )}
      </div>
      <p className="t-cuenta" aria-live="polite" aria-atomic="true" data-testid="cuenta-servicios">
        {cuenta}
      </p>
      <ul ref={lista} className="t-lista" aria-labelledby={`${id}-t`}>
        {visibles.map((s) => {
          const activo = s.id === servicioResaltado || s.id === servicioElegido;
          const idDatos = `${id}-${s.id.replace(/[^a-zA-Z0-9]/g, '-')}`;
          const nombre = s.nombre ?? 'Sin nombre';
          return (
            <li key={s.id} className={`t-servicio${activo ? ' t-activo' : ''}`} data-servicio={s.id} data-grupo={s.grupo} aria-current={s.id === servicioElegido ? 'true' : undefined}>
              <button
                type="button"
                className="t-servicio-boton"
                aria-pressed={s.id === servicioElegido}
                aria-label={`Ver en el mapa: ${etiquetaDeGrupo(s.grupo)}, ${nombre}`}
                aria-describedby={idDatos}
                onPointerEnter={() => onResaltarServicio(s.id)}
                onPointerLeave={() => onResaltarServicio(null)}
                onFocus={() => onResaltarServicio(s.id)}
                onBlur={() => onResaltarServicio(null)}
                onClick={() => onServicio(s.id)}
              >
                <span id={idDatos} className="t-servicio-datos">
                  <span className="t-servicio-cab">
                    <IconoGrupo grupo={s.grupo} tam={22} />
                    <span className="t-servicio-nombre">{nombre}</span>
                    <span className="t-servicio-dist">{textoDeDistancia(s.distanciaM)}</span>
                  </span>
                  <span className="t-servicio-linea">
                    {etiquetaDeGrupo(s.grupo)} · {textoDeAnillo(s.anillo, radios)}
                  </span>
                  <span className="f-fuente">{textoDeFuente(fuentes, s.fuenteId)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {mostrados < filtrados.length && (
        <button type="button" className="boton-secundario t-mas" onClick={() => setMostrados((n) => n + TAMANO_DE_PAGINA)}>
          Mostrar {Math.min(TAMANO_DE_PAGINA, filtrados.length - mostrados)} más
        </button>
      )}
    </div>
  );
}
