'use client';
import { useId, useMemo } from 'react';
import type { PeligroCercano } from '@geoverificador/dominio/anillos';
import type { FuenteDeEntorno } from '../../lib/entorno.ts';
import { filasDePeligros, textoDeRadio } from '../../lib/tablero.ts';

interface Props {
  peligros: readonly PeligroCercano[];
  radios: readonly number[];
  fuentes: Record<string, FuenteDeEntorno>;
  peligroResaltado: string | null;
  peligroElegido: string | null;
  onResaltar: (id: string | null) => void;
  onElegir: (id: string) => void;
}

/**
 * Los peligros cercanos, del más cercano al más lejano, con su distancia, su anillo y su fuente. Es contexto de riesgo, no una evaluación. Cada peligro que tiene un punto
 * en el mapa es un botón (igual que los servicios): al pasar el ratón o el foco se resalta su marcador, y el marcador resalta su fila; al activarlo se elige y el mapa abre
 * su cuadro. Uno que cubre el punto mismo (la zona volcánica) no tiene marcador y se lee como texto.
 */
export function ListaPeligros({ peligros, radios, fuentes, peligroResaltado, peligroElegido, onResaltar, onElegir }: Props) {
  const id = useId();
  const filas = useMemo(() => filasDePeligros(peligros, radios, fuentes), [peligros, radios, fuentes]);
  if (filas.length === 0) return <p className="f-prosa">No hay peligros registrados en los datos dentro de {textoDeRadio(radios[radios.length - 1])}.</p>;
  return (
    <ul className="t-lista-peligros">
      {filas.map((x) => {
        const activo = x.id === peligroResaltado || x.id === peligroElegido;
        const idDatos = `${id}-${x.id.replace(/[^a-zA-Z0-9]/g, '-')}`;
        const datos = (
          <span id={idDatos} className="t-peligro-datos">
            <span className="t-peligro-cab">
              <strong>{x.etiqueta}</strong>
              {x.nivel && <span className="t-peligro-nivel">nivel {x.nivel}</span>}
            </span>
            {x.nombre && <span className="t-peligro-nombre">{x.nombre}</span>}
            <span className="t-peligro-dist">
              {x.distancia} · {x.anillo}
            </span>
            <span className="f-fuente">{x.fuente}</span>
            {!x.enMapa && <span className="t-nota">No tiene un lugar que marcar en el mapa: el peligro cubre el punto mismo.</span>}
          </span>
        );
        return (
          <li key={x.clave} className={`t-peligro${activo ? ' t-activo' : ''}`} data-clase={x.clase} data-peligro={x.id} aria-current={x.id === peligroElegido ? 'true' : undefined}>
            {x.enMapa ? (
              <button
                type="button"
                className="t-peligro-boton"
                aria-pressed={x.id === peligroElegido}
                aria-label={`Ver en el mapa: ${x.etiqueta}${x.nombre ? `, ${x.nombre}` : ''}`}
                aria-describedby={idDatos}
                onPointerEnter={() => onResaltar(x.id)}
                onPointerLeave={() => onResaltar(null)}
                onFocus={() => onResaltar(x.id)}
                onBlur={() => onResaltar(null)}
                onClick={() => onElegir(x.id)}
              >
                {datos}
              </button>
            ) : (
              datos
            )}
          </li>
        );
      })}
    </ul>
  );
}
