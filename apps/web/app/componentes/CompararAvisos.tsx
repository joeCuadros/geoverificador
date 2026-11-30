'use client';
import { useMemo } from 'react';
import { MAX_COMPARAR, construirComparacion, textoDePorcentaje, textoDeRadio, type AvisoAComparar, type CeldaDeGrupo } from '../../lib/tablero.ts';
import '../tablero.css';
import { InsigniaDeNivel } from './TableroPartes.tsx';
import { useEntornosDeAvisos } from './useEntorno.ts';

interface Props {
  avisos: readonly AvisoAComparar[];
  radios: readonly number[];
  onQuitar: (id: number) => void;
  onVaciar: () => void;
  /** Abre la ficha del punto del aviso (null si ya no está en el mapa). */
  onVerFicha: (id: number, boton: HTMLElement) => void;
}

const conteos = (porAnillo: CeldaDeGrupo['porAnillo']): string => porAnillo.map((a) => `${textoDeRadio(a.radioM)}: ${a.n}`).join(' · ');

/**
 * Compara el entorno de dos o tres avisos lado a lado: el semáforo, los servicios por anillo y los peligros que restaron puntos, con los mismos radios para todos.
 * No nombra un ganador ni ordena los avisos: las columnas siguen el orden en que se agregaron y las filas, el de los grupos. Que un aviso salga en verde y otro en rojo
 * dice cuántos servicios hay cerca de cada uno según los datos (con pesos que son una convención), no cuál conviene.
 */
export function CompararAvisos({ avisos, radios, onQuitar, onVaciar, onVerFicha }: Props) {
  const ids = useMemo(() => avisos.map((a) => a.id), [avisos]);
  const porAviso = useEntornosDeAvisos(ids, radios);
  const cuadro = useMemo(
    () =>
      construirComparacion(
        avisos.map((a) => {
          const e = porAviso[a.id];
          return e?.tipo === 'listo' && e.datos ? { aviso: a, estado: 'listo' as const, entorno: e.datos } : { aviso: a, estado: e?.tipo === 'error' ? ('error' as const) : ('cargando' as const), error: e?.mensaje ?? undefined };
        }),
        radios,
      ),
    [avisos, porAviso, radios],
  );

  if (avisos.length === 0) {
    return (
      <div className="comparar comparar-vacia">
        <h2>Comparar avisos</h2>
        <p className="comparar-nota">Elige de dos a {MAX_COMPARAR} avisos con «Agregar a comparar» en sus tarjetas del asistente para ver, lado a lado, qué servicios hay cerca de cada uno.</p>
      </div>
    );
  }

  const celdaVacia = (c: (typeof cuadro.columnas)[number], i: number) => (
    <td key={i} className="cmp-vacia">
      {c.estado === 'error' ? c.error ?? 'No se pudo medir el entorno de este aviso.' : 'Midiendo…'}
    </td>
  );

  return (
    <div className="comparar" data-testid="comparar">
      <h2 tabIndex={-1}>Comparar avisos</h2>
      <p className="comparar-nota">
        El entorno de cada aviso con los mismos anillos ({radios.map(textoDeRadio).join(' y ')}). No hay un ganador: las columnas siguen el orden en que agregaste los avisos y el semáforo es una convención del proyecto, no una recomendación. Que dos avisos difieran no dice cuál conviene.
      </p>
      {avisos.length < 2 && <p className="t-ayuda">Agrega al menos un aviso más para compararlos (hasta {MAX_COMPARAR}).</p>}
      <p className="solo-lectores" role="status">
        {avisos.length} {avisos.length === 1 ? 'aviso elegido' : 'avisos elegidos'} para comparar.
      </p>
      <div className="comparar-envoltorio" role="region" aria-label="Comparación lado a lado (se desplaza en horizontal)" tabIndex={0}>
        <table>
          <caption className="solo-lectores">Servicios cercanos de los avisos elegidos, por anillo y por grupo</caption>
          <thead>
            <tr>
              <th scope="col">Dato</th>
              {cuadro.columnas.map((c) => (
                <th key={c.aviso.id} scope="col" data-aviso={c.aviso.id}>
                  <span className="cmp-titulo">
                    <span>{c.aviso.titulo}</span>
                    <button type="button" className="boton-secundario" aria-label={`Ver ficha y entorno: ${c.aviso.titulo}`} onClick={(e) => onVerFicha(c.aviso.id, e.currentTarget)}>
                      Ver ficha
                    </button>
                    <button type="button" className="boton-secundario" aria-label={`Quitar de la comparación: ${c.aviso.titulo}`} onClick={() => onQuitar(c.aviso.id)}>
                      Quitar
                    </button>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="cmp-global" data-fila="global">
              <th scope="row">Semáforo global</th>
              {cuadro.global.map((g, i) =>
                g ? (
                  <td key={i}>
                    <span className="cmp-celda">
                      <InsigniaDeNivel nivel={g.nivel} />
                      <span className="cmp-pct">{textoDePorcentaje(g.pct)}</span>
                    </span>
                  </td>
                ) : (
                  celdaVacia(cuadro.columnas[i], i)
                ),
              )}
            </tr>
            <tr data-fila="totales">
              <th scope="row">Servicios en total</th>
              {cuadro.totales.map((t, i) => (t ? <td key={i} className="cmp-conteos">{conteos(t.porAnillo)}</td> : celdaVacia(cuadro.columnas[i], i)))}
            </tr>
            <tr data-fila="peligros">
              <th scope="row">Peligros que restaron puntos</th>
              {cuadro.penalizaciones.map((p, i) => (p ? <td key={i}>{p.puntos > 0 ? `${String(p.puntos).replace('.', ',')} puntos (${p.cantidad} ${p.cantidad === 1 ? 'clase' : 'clases'})` : 'Ninguno'}</td> : celdaVacia(cuadro.columnas[i], i)))}
            </tr>
            {cuadro.filas.map((f) => (
              <tr key={f.grupo} data-fila={f.grupo}>
                <th scope="row">{f.etiqueta}</th>
                {f.celdas.map((c, i) =>
                  c ? (
                    <td key={i}>
                      <span className="cmp-celda">
                        <span>
                          <InsigniaDeNivel nivel={c.nivel} /> <span className="cmp-pct">{textoDePorcentaje(c.pct)}</span>
                        </span>
                        <span className="cmp-conteos">{conteos(c.porAnillo)}</span>
                        {!c.contabiliza && <span className="cmp-conteos">No suma ni resta en el semáforo.</span>}
                      </span>
                    </td>
                  ) : (
                    celdaVacia(cuadro.columnas[i], i)
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="comparar-acciones">
        <button type="button" className="boton-secundario" onClick={onVaciar}>
          Vaciar la comparación
        </button>
      </div>
    </div>
  );
}
