'use client';
import { useId, useState } from 'react';
import type { EntornoDePunto } from '../../lib/entorno.ts';
import { filasDePesos, textoDeNivel, textoDePesoPorAnillo, textoDePorcentaje, textoDeRadio } from '../../lib/tablero.ts';
import { IconoNivel } from './TableroPartes.tsx';

/**
 * El semáforo global de un punto: el nivel con su icono, su palabra y su porcentaje (el color no es lo único que lo dice), la salvedad de que es una convención y
 * no una recomendación, y «¿Por qué?», que despliega cómo se llegó a él: la explicación, los peligros que restaron y los pesos usados (ADR 0009, regla 1: nada se
 * calcula a escondidas).
 */
export function SemaforoIndicador({ entorno }: { entorno: Pick<EntornoDePunto, 'semaforo' | 'pesos' | 'radios'> }) {
  const id = useId();
  const [abierto, setAbierto] = useState(false);
  const { global: g, grupos, penalizaciones } = entorno.semaforo;
  const pesos = entorno.pesos;
  const exterior = entorno.radios[entorno.radios.length - 1];

  return (
    <div className="semaforo" data-testid="semaforo">
      <div className={`sem-global sem-${g.nivel}`} data-nivel={g.nivel} data-testid="semaforo-global">
        <IconoNivel nivel={g.nivel} tam={40} />
        <div className="sem-texto">
          <p className="sem-titulo">Semáforo de servicios cercanos</p>
          <p className="sem-valor">
            <strong>{textoDeNivel(g.nivel)}</strong>
            <span aria-hidden="true"> · </span>
            <span className="solo-lectores">, </span>
            {textoDePorcentaje(g.pct)}
          </p>
          <p className="sem-nota">Convención del proyecto, no es una recomendación.</p>
        </div>
      </div>
      <button type="button" className="boton-secundario sem-porque-boton" aria-expanded={abierto} aria-controls={abierto ? `${id}-porque` : undefined} onClick={() => setAbierto((a) => !a)}>
        ¿Por qué?
      </button>
      {abierto && (
        <div id={`${id}-porque`} className="sem-porque" data-testid="semaforo-porque">
          <h4>Cómo se llegó a este resultado</h4>
          <ul className="f-lista">
            {g.explicacion.map((l, i) => (
              <li key={i} className="f-prosa">
                {l}
              </li>
            ))}
          </ul>

          <h4>Peligros que restaron puntos</h4>
          {penalizaciones.length === 0 ? (
            <p className="f-prosa">Ningún peligro registrado dentro de {textoDeRadio(exterior)} restó puntos.</p>
          ) : (
            <ul className="f-lista">
              {penalizaciones.map((x) => (
                <li key={x.clase} className="f-prosa">
                  {x.explicacion}
                </li>
              ))}
            </ul>
        )}

        <h4>Pesos usados</h4>
        <p className="f-prosa t-convencion">{pesos.nota}</p>
        <p className="t-ayuda">Cuánto pesa cada anillo (lo más cercano pesa más):</p>
        <ul className="f-lista">
          {textoDePesoPorAnillo(pesos, entorno.radios).map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <p className="t-ayuda">
          Cuánto pesa cada grupo en el global y cuántos servicios (con el peso de su anillo) llenan el grupo al 100 %. Un grupo de peso 0 se muestra y se cuenta, pero no sube ni baja el semáforo.
        </p>
        <table className="t-pesos">
          <caption className="solo-lectores">Pesos y metas por grupo de servicio</caption>
          <thead>
            <tr>
              <th scope="col">Grupo</th>
              <th scope="col">Peso en el global</th>
              <th scope="col">Meta (100 %)</th>
            </tr>
          </thead>
          <tbody>
            {filasDePesos(pesos).map((f) => (
              <tr key={f.grupo}>
                <th scope="row">{f.etiqueta}</th>
                <td>{f.peso}</td>
                <td>{f.meta}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="t-ayuda">
          Verde desde {textoDePorcentaje(pesos.umbrales.verde)}, ámbar desde {textoDePorcentaje(pesos.umbrales.ambar)}; por debajo, rojo. Cero servicios es siempre rojo. Los peligros restan hasta {pesos.penalizaciones.maxima} puntos como máximo.
        </p>

        <details className="f-mas">
          <summary>Cálculo de cada grupo</summary>
          {grupos.map((x) => (
            <div key={x.grupo} className="f-mas-bloque">
              <h4>{x.etiqueta}</h4>
              <ul className="f-lista">
                {x.explicacion.map((l, i) => (
                  <li key={i} className="f-prosa">
                    {l}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </details>
        <p className="f-prosa t-limite">
          Es un indicador descriptivo de cuántos servicios hay cerca y con qué peso se combinaron. No es una recomendación de comprar ni de vivir en un lugar, no ordena zonas ni avisos y no cambia los criterios de ninguna búsqueda. Las distancias son en línea recta.
        </p>
      </div>
      )}
    </div>
  );
}
