import { etiquetaDeGrupo } from '@geoverificador/dominio/categorias-servicio';
import type * as Leaflet from 'leaflet';
import { agrupar, resumenDeCumulo, type Agrupacion, type Cumulo } from '../../lib/agrupar.ts';
import type { ServicioConAnillo } from '../../lib/tablero.ts';
import { areaDeToque, cuadro, iconoDeServicio } from './dibujo.ts';

type L = typeof Leaflet;

/** Cuántos servicios hay en el mapa y cómo se dibujan: marcas en total, cuántas son cúmulos y cuántos servicios sueltos. */
export interface CuentaDeMarcas {
  marcas: number;
  cumulos: number;
  sueltos: number;
}

export interface GanchosDeServicios {
  describir: (s: ServicioConAnillo) => { titulo: string; lineas: string[] };
  alResaltar: (id: string | null) => void;
  alElegir: (id: string) => void;
  /** Se tocó un cúmulo: quien lo recibe decide si acerca el mapa o lo explica. */
  alAbrirCumulo: (c: Cumulo<ServicioConAnillo>) => void;
  /** Se dibujó (o se redibujó) lo que hay a la vista. */
  alPintar?: (cuenta: CuentaDeMarcas) => void;
}

/** Lo que dibuja el mapa por cada servicio o cúmulo de servicios. */
interface Marca {
  marcador: Leaflet.Marker;
  /** Identificadores de los servicios que representa: uno si está suelto, dos o más si es un cúmulo. */
  ids: string[];
  cumulo: boolean;
}

/** El tamaño de un cúmulo crece con lo que junta (36, 42 o 48 px): se ve que uno es más denso que otro además de leerlo en su número. */
export const tamanoDeCumulo = (n: number): number => (n < 10 ? 36 : n < 50 ? 42 : 48);

/**
 * El marcador de un cúmulo de servicios: un círculo de tinta con el número de servicios que junta. No es la forma de ningún grupo (esas son cuadrados, rombos, hexágonos…),
 * así que no se confunde con un servicio; el número escrito dice cuántos son y el título, cómo se reparten.
 */
export function iconoDeCumulo(L: L, n: number): Leaflet.DivIcon {
  const span = document.createElement('span');
  span.setAttribute('aria-hidden', 'true');
  span.textContent = String(n);
  const tamano = tamanoDeCumulo(n);
  span.style.width = span.style.height = `${tamano}px`;
  const area = areaDeToque(tamano);
  return L.divIcon({ className: 'ent-cumulo', html: span, iconSize: [area, area], iconAnchor: [area / 2, area / 2], popupAnchor: [0, -tamano / 2] });
}

export interface CapaDeServicios {
  /** Cambia la lista que se dibuja (otro punto, otros radios, otro filtro): se borra lo anterior. Hay que llamar a `pintar` después. */
  establecer: (servicios: readonly ServicioConAnillo[]) => void;
  /** Dibuja, para el zoom y la vista dados, los cúmulos y los servicios sueltos que caen dentro de la vista (sin tocar los que ya estaban bien). */
  pintar: (zoom: number, vista: Leaflet.LatLngBounds) => void;
  /** El marcador de un servicio que está suelto y a la vista (no el de un cúmulo). */
  marcador: (id: string) => Leaflet.Marker | null;
  /** Marca como activos (resaltados) los servicios con esos identificadores y los cúmulos que los contienen. */
  resaltar: (activos: ReadonlySet<string>) => void;
  /** Quita todo del mapa. */
  vaciar: () => void;
}

/**
 * Los servicios de los anillos como una capa de marcadores que se agrupan (ADR 0009). Un servicio suelto lleva la forma, la letra y el color de su grupo; los que quedan
 * a menos de una celda de distancia (según el zoom) se juntan en un cúmulo con su número. Solo se dibuja lo que está a la vista y, al mover o acercar el mapa,
 * se reconcilia: lo que sigue igual no se toca (un cuadro abierto sobre un marcador no se cierra al desplazar el mapa). Los marcadores no entran en el orden del
 * teclado (serían cientos): la lista de servicios del tablero es la vía con teclado a los mismos elementos, y los cúmulos se resumen en su título.
 */
export function crearCapaDeServicios(L: L, grupo: Leaflet.LayerGroup, g: GanchosDeServicios): CapaDeServicios {
  let lista: readonly ServicioConAnillo[] = [];
  const marcas = new Map<string, Marca>();
  let activos: ReadonlySet<string> = new Set();
  let memo: { zoom: number; lista: readonly ServicioConAnillo[]; resultado: Agrupacion<ServicioConAnillo> } | null = null;

  const quitar = (clave: string) => {
    const m = marcas.get(clave);
    if (!m) return;
    grupo.removeLayer(m.marcador);
    marcas.delete(clave);
  };

  function marcarActivos() {
    for (const m of marcas.values()) m.marcador.getElement()?.classList.toggle('ent-activo', m.ids.some((id) => activos.has(id)));
  }

  function servicioSuelto(s: ServicioConAnillo, tamano: number): Marca {
    const d = g.describir(s);
    const marcador = L.marker([s.lat, s.lon], { icon: iconoDeServicio(L, s.grupo, tamano), title: d.titulo, keyboard: false, pane: 'puntos' })
      .bindPopup(() => cuadro(d.titulo, d.lineas))
      .on('mouseover', () => g.alResaltar(s.id))
      .on('mouseout', () => g.alResaltar(null))
      .on('click', () => g.alElegir(s.id))
      .addTo(grupo);
    const el = marcador.getElement();
    el?.setAttribute('data-servicio', s.id);
    el?.setAttribute('data-grupo', s.grupo);
    el?.setAttribute('aria-hidden', 'true');
    return { marcador, ids: [s.id], cumulo: false };
  }

  function marcaDeCumulo(c: Cumulo<ServicioConAnillo>): Marca {
    const titulo = resumenDeCumulo(c.miembros, (m) => etiquetaDeGrupo(m.grupo));
    const marcador = L.marker([c.lat, c.lon], { icon: iconoDeCumulo(L, c.miembros.length), title: `${titulo}. Acerca el mapa para verlos por separado.`, keyboard: false, pane: 'puntos' })
      .on('click', () => g.alAbrirCumulo(c))
      .addTo(grupo);
    const el = marcador.getElement();
    el?.setAttribute('data-cumulo', c.clave);
    el?.setAttribute('data-n', String(c.miembros.length));
    el?.setAttribute('aria-hidden', 'true');
    return { marcador, ids: c.miembros.map((m) => m.id), cumulo: true };
  }

  return {
    establecer(servicios) {
      for (const k of [...marcas.keys()]) quitar(k);
      lista = servicios;
      memo = null;
    },
    pintar(zoom, vista) {
      if (!memo || memo.zoom !== zoom || memo.lista !== lista) memo = { zoom, lista, resultado: agrupar(lista, zoom) };
      const { cumulos, sueltos } = memo.resultado;
      const tamano = lista.length > 120 ? 22 : 26;
      const deseadas = new Map<string, () => Marca>();
      for (const s of sueltos) if (vista.contains([s.lat, s.lon])) deseadas.set(`s:${s.id}`, () => servicioSuelto(s, tamano));
      for (const c of cumulos) if (vista.contains([c.lat, c.lon])) deseadas.set(`c:${c.clave}`, () => marcaDeCumulo(c));
      for (const k of [...marcas.keys()]) if (!deseadas.has(k)) quitar(k);
      for (const [k, crear] of deseadas) if (!marcas.has(k)) marcas.set(k, crear());
      marcarActivos();
      const dibujadas = [...marcas.values()];
      g.alPintar?.({ marcas: dibujadas.length, cumulos: dibujadas.filter((m) => m.cumulo).length, sueltos: dibujadas.filter((m) => !m.cumulo).length });
    },
    marcador(id) {
      return marcas.get(`s:${id}`)?.marcador ?? null;
    },
    resaltar(nuevos) {
      activos = nuevos;
      marcarActivos();
    },
    vaciar() {
      for (const k of [...marcas.keys()]) quitar(k);
      lista = [];
      memo = null;
    },
  };
}
