'use client';
import { useCallback, useEffect, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { CAPAS_DE_FICHA, capaActual } from '../../lib/ficha-capas.ts';
import { textoDePosicion } from '../../lib/ubicacion-aviso.ts';
import { irAlInicioDe } from './desplazar.ts';
import { IconoAnterior, IconoCerrar, IconoSiguiente } from './Iconos.tsx';

export interface NavegacionDeAvisos {
  posicion: number;
  total: number;
  /** null: no hay otro aviso de ese lado (el botón queda deshabilitado). */
  anterior: (() => void) | null;
  siguiente: (() => void) | null;
}

interface Props {
  /** Qué ficha es (el aviso o el lugar), en una línea. */
  titulo: string;
  /** La ficha ya está armada: sus capas existen y se puede ir a ellas. */
  lista: boolean;
  /** Cambia con cada punto: las capas se buscan de nuevo. */
  clave: string;
  /** La zona de la ficha que se desplaza (en el teléfono, la página). */
  zona: RefObject<HTMLElement | null>;
  navegacion: NavegacionDeAvisos | null;
  onCerrar: () => void;
}

/** ¿La zona llegó al final de su desplazamiento? (`raiz` null: la página.) */
function alFinalDe(raiz: HTMLElement | null): boolean {
  return raiz ? raiz.scrollTop + raiz.clientHeight >= raiz.scrollHeight - 2 : window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
}

/**
 * La barra fija de la ficha: qué ficha es, el botón de cerrar, «Aviso 2 de 5» con anterior y siguiente (si se llegó desde una lista de avisos) y las capas de lectura
 * (En pocas palabras, Entorno, Por tema, Antes de decidir), que llevan a su sección sin mover la página y marcan la que se está leyendo. La misma barra sirve en escritorio
 * (queda sobre el panel que se desplaza) y en el teléfono (queda pegada arriba de la pantalla).
 */
export function BarraDeFicha({ titulo, lista, clave, zona, navegacion, onCerrar }: Props) {
  const barra = useRef<HTMLDivElement>(null);
  const nav = useRef<HTMLElement>(null);
  const [capas, setCapas] = useState<readonly { id: string; texto: string }[]>([]);
  const [actual, setActual] = useState<string | null>(null);

  /** Lo que queda fijo arriba de lo que se lee: en el teléfono la barra pegada (en escritorio la barra está fuera de la zona que se desplaza). */
  const reserva = useCallback((): number => {
    const b = barra.current;
    return b && getComputedStyle(b).position === 'sticky' ? Math.ceil(b.getBoundingClientRect().height) : 0;
  }, []);

  // Las capas que existen en la ficha armada, en su orden.
  useEffect(() => {
    if (!lista) {
      setCapas([]);
      setActual(null);
      return;
    }
    setCapas(CAPAS_DE_FICHA.filter((c) => document.getElementById(c.id)));
  }, [lista, clave]);

  // Cuál se lee: un IntersectionObserver avisa cuando el borde de una sección cruza la línea de lectura (una franja de 2 px bajo lo que queda fijo) y, al llegar al final, el
  // desplazamiento marca la última capa (su sección puede ser demasiado corta para llegar a la línea).
  useEffect(() => {
    const z = zona.current;
    if (!z || capas.length === 0) return;
    const raiz: HTMLElement | null = ['auto', 'scroll'].includes(getComputedStyle(z).overflowY) ? z : null;
    const elementos = capas.map((c) => ({ id: c.id, el: document.getElementById(c.id)! })).filter((x) => x.el);
    const calcular = () => {
      const base = raiz ? raiz.getBoundingClientRect().top : 0;
      setActual(capaActual(elementos.map((x) => ({ id: x.id, arriba: x.el.getBoundingClientRect().top - base })), reserva() + 24, alFinalDe(raiz)));
    };
    calcular();
    let observador: IntersectionObserver | undefined;
    const armar = () => {
      observador?.disconnect();
      const alto = raiz ? raiz.clientHeight : window.innerHeight;
      const linea = Math.min(reserva() + 24, Math.max(0, alto - 4));
      observador = new IntersectionObserver(calcular, { root: raiz, rootMargin: `-${linea}px 0px -${Math.max(0, alto - linea - 2)}px 0px`, threshold: [0, 1] });
      for (const x of elementos) observador.observe(x.el);
    };
    armar();
    const alDesplazar = () => {
      if (alFinalDe(raiz)) calcular();
    };
    (raiz ?? window).addEventListener('scroll', alDesplazar, { passive: true });
    window.addEventListener('resize', armar);
    return () => {
      observador?.disconnect();
      (raiz ?? window).removeEventListener('scroll', alDesplazar);
      window.removeEventListener('resize', armar);
    };
  }, [capas, zona, reserva]);

  // La capa que se lee se asoma en la barra si ésta se desplaza de lado (en una columna angosta no caben las cuatro).
  useEffect(() => {
    const n = nav.current;
    const a = actual ? n?.querySelector<HTMLElement>(`[data-capa="${actual}"]`) : null;
    if (!n || !a || n.scrollWidth <= n.clientWidth) return;
    n.scrollTo({ left: a.offsetLeft - (n.clientWidth - a.offsetWidth) / 2, behavior: 'auto' });
  }, [actual]);

  /** Lleva a una capa: desplaza el panel (no la página), deja el foco en su título para quien usa teclado o lector de pantalla y la marca como la que se lee. */
  function irA(e: MouseEvent<HTMLAnchorElement>, id: string) {
    e.preventDefault();
    const el = document.getElementById(id);
    if (!el) return;
    irAlInicioDe(el, reserva() + 12);
    const encabezado = el.matches('h1, h2, h3') ? el : el.querySelector<HTMLElement>('h3');
    if (encabezado) {
      encabezado.tabIndex = -1;
      encabezado.focus({ preventScroll: true });
    }
    setActual(id);
  }

  return (
    <div className="ficha-barra" ref={barra} role="group" aria-label="Navegación de la ficha" data-testid="ficha-barra">
      <div className="ficha-barra-fila">
        <p className="ficha-barra-titulo" title={titulo}>
          {titulo}
        </p>
        <button type="button" className="ficha-cerrar" aria-label="Cerrar la ficha del punto" onClick={onCerrar}>
          <IconoCerrar />
        </button>
      </div>
      {navegacion && (
        // Con aria-disabled (no disabled) el foco se queda en el botón al llegar al primero o al último aviso, en lugar de perderse.
        <div className="ficha-barra-avisos" data-testid="ficha-avisos">
          <button type="button" className="boton-secundario ficha-vecino" aria-label="Aviso anterior" aria-disabled={!navegacion.anterior} onClick={() => navegacion.anterior?.()}>
            <IconoAnterior />
            <span className="ficha-vecino-texto">Anterior</span>
          </button>
          <p className="ficha-barra-posicion" aria-live="polite" data-testid="ficha-posicion">
            {textoDePosicion(navegacion.posicion, navegacion.total)}
          </p>
          <button type="button" className="boton-secundario ficha-vecino" aria-label="Aviso siguiente" aria-disabled={!navegacion.siguiente} onClick={() => navegacion.siguiente?.()}>
            <span className="ficha-vecino-texto">Siguiente</span>
            <IconoSiguiente />
          </button>
        </div>
      )}
      {capas.length > 0 && (
        <nav className="ficha-capas" ref={nav} aria-label="Capas de la ficha">
          {capas.map((c) => (
            <a key={c.id} href={`#${c.id}`} data-capa={c.id} aria-current={actual === c.id ? 'location' : undefined} onClick={(e) => irA(e, c.id)}>
              {c.texto}
            </a>
          ))}
        </nav>
      )}
    </div>
  );
}
