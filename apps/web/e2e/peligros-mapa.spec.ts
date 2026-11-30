/**
 * Los peligros cercanos en el mapa (ADR 0009): GET /api/entorno trae, para cada peligro que no cubre el punto, un punto representativo (el de su geometría más cercano);
 * el mapa lo dibuja con una forma y un rótulo propios (no solo con otro color) y los marcadores se corresponden con la lista de peligros del tablero.
 */
import type { Page } from '@playwright/test';
import { abrir, abrirTablero, expect, mapa, tablero, test } from './apoyo.ts';

const marcadoresDePeligro = (page: Page) => mapa(page).locator('.leaflet-marker-icon.ent-peligro');
const lista = (page: Page) => tablero(page).getByTestId('peligros');
/** La primera fila de peligro que tiene marcador (es un botón). */
const filaConMarcador = (page: Page) => lista(page).locator('li.t-peligro[data-peligro]').filter({ has: page.getByRole('button') }).first();

test.describe('peligros en el mapa', () => {
  test.beforeEach(async ({ page }) => abrir(page));

  test('la API trae un punto representativo para cada peligro que no cubre el punto', async ({ page }) => {
    const e = await abrirTablero(page);
    const fuera = e.peligros.filter((p: any) => p.distanciaM > 0);
    expect(fuera.length).toBeGreaterThan(0);
    for (const p of fuera) {
      expect(typeof p.lat, p.clase).toBe('number');
      expect(typeof p.lon, p.clase).toBe('number');
      expect(p.lat).toBeLessThan(-15);
      expect(p.lat).toBeGreaterThan(-18);
    }
    for (const p of e.peligros.filter((x: any) => x.distanciaM === 0)) expect(p.lat).toBeUndefined();
  });

  test('cada peligro con punto tiene su marcador, con forma de octágono, «!» y un rótulo escrito; los servicios no usan esa forma', async ({ page }) => {
    const e = await abrirTablero(page);
    const conPunto = e.peligros.filter((p: any) => typeof p.lat === 'number');
    await expect(marcadoresDePeligro(page)).toHaveCount(conPunto.length);
    await expect(mapa(page)).toHaveAttribute('data-peligros', String(conPunto.length));
    const primero = marcadoresDePeligro(page).first();
    await expect(primero.locator('.ent-peligro-rotulo')).toHaveText(/^(Cauce|Geológico|Volcánico)$/);
    await expect(primero.locator('svg text')).toHaveText('!');
    // La forma del peligro (el octágono) no es la de ningún grupo de servicio.
    const trazoPeligro = await primero.locator('svg path.figura').getAttribute('d');
    const trazosDeServicios = await mapa(page).locator('.leaflet-marker-icon.ent-servicio svg path.figura').evaluateAll((ps) => [...new Set(ps.map((p) => p.getAttribute('d')))]);
    expect(trazosDeServicios).not.toContain(trazoPeligro);
    // Lector de pantalla: el marcador es decorativo (lo que se lee es la lista), pero su título dice qué es.
    await expect(primero).toHaveAttribute('aria-hidden', 'true');
    await expect(primero).toHaveAttribute('title', /Cauce|Peligro geológico|Peligro volcánico/);
  });

  test('un peligro que cubre el punto (la zona volcánica) no tiene marcador y su fila lo dice', async ({ page }) => {
    const e = await abrirTablero(page);
    test.skip(!e.peligros.some((p: any) => p.clase === 'volcanico'), 'no hay peligro volcánico en este punto');
    const fila = lista(page).locator('li.t-peligro[data-clase="volcanico"]').first();
    await expect(fila).toContainText('No tiene un lugar que marcar en el mapa');
    await expect(fila.getByRole('button')).toHaveCount(0);
    await expect(mapa(page).locator('.ent-peligro[data-clase="volcanico"]')).toHaveCount(0);
  });

  test('pasar el ratón por la fila de un peligro resalta su marcador, y el marcador resalta su fila', async ({ page }) => {
    await abrirTablero(page);
    const fila = filaConMarcador(page);
    const id = (await fila.getAttribute('data-peligro'))!;
    const marcador = mapa(page).locator(`[data-peligro="${id}"]`);
    await expect(marcador).toHaveCount(1);
    await expect(marcador).not.toHaveClass(/ent-activo/);
    await fila.getByRole('button').hover();
    await expect(marcador).toHaveClass(/ent-activo/);
    await expect(fila).toHaveClass(/t-activo/);
    await page.mouse.move(0, 0);
    await expect(marcador).not.toHaveClass(/ent-activo/);
    // Con el teclado (foco).
    await fila.getByRole('button').focus();
    await expect(marcador).toHaveClass(/ent-activo/);
    await fila.getByRole('button').blur();
    await expect(marcador).not.toHaveClass(/ent-activo/);
    // Marcador -> fila.
    await marcador.dispatchEvent('mouseover');
    await expect(fila).toHaveClass(/t-activo/);
    await marcador.dispatchEvent('mouseout');
    await expect(fila).not.toHaveClass(/t-activo/);
  });

  test('elegir un peligro en la lista abre su cuadro en el mapa con la distancia, el anillo, la fuente y la aclaración de que es contexto', async ({ page }) => {
    await abrirTablero(page);
    const fila = filaConMarcador(page);
    const id = (await fila.getAttribute('data-peligro'))!;
    const boton = fila.getByRole('button');
    await expect(boton).toHaveAttribute('aria-pressed', 'false');
    await boton.click();
    await expect(boton).toHaveAttribute('aria-pressed', 'true');
    await expect(mapa(page).locator(`[data-peligro="${id}"]`)).toHaveClass(/ent-activo/);
    const cuadro = page.locator('.leaflet-popup .cuadro-aviso');
    await expect(cuadro).toBeVisible();
    await expect(cuadro).toContainText(/Hasta \d|De \d/);
    await expect(cuadro).toContainText(/Fuente/);
    await expect(cuadro).toContainText('contexto de riesgo');
    // Volver a tocarla la suelta.
    await boton.click();
    await expect(boton).toHaveAttribute('aria-pressed', 'false');
  });

  test('tocar el marcador de un peligro elige su fila en la lista', async ({ page }) => {
    await abrirTablero(page);
    const fila = filaConMarcador(page);
    const id = (await fila.getAttribute('data-peligro'))!;
    await page.getByRole('tab', { name: 'Asistente' }).click();
    await mapa(page).locator(`[data-peligro="${id}"]`).dispatchEvent('click');
    await expect(page.getByTestId('anuncio-de-pestana')).toContainText(/el peligro quedó resaltado/);
    await expect(page.getByRole('tab', { name: 'Ficha del punto' })).toHaveAttribute('aria-selected', 'true');
    await expect(fila.getByRole('button')).toHaveAttribute('aria-pressed', 'true');
  });

  test('ocultar los anillos quita los marcadores de peligro de su franja, igual que los servicios', async ({ page }) => {
    await abrirTablero(page);
    expect(await marcadoresDePeligro(page).count()).toBeGreaterThan(0);
    await tablero(page).getByRole('checkbox', { name: /^Ver en el mapa el anillo 2/ }).uncheck();
    await tablero(page).getByRole('checkbox', { name: /^Ver en el mapa el anillo 1/ }).uncheck();
    await expect(marcadoresDePeligro(page)).toHaveCount(0);
    await expect(mapa(page)).toHaveAttribute('data-peligros', '0');
    // La lista no cambia: los peligros siguen ahí aunque no se dibujen.
    expect(await lista(page).locator('li.t-peligro').count()).toBeGreaterThan(0);
  });
});
