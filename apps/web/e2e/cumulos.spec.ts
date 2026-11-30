/**
 * Los servicios de los anillos en una zona densa (la Plaza de Armas trae más de mil dentro de 1,5 km): se juntan en cúmulos con su número en vez de apilarse, los cúmulos
 * se parten al acercar o al tocarlos, y con un grupo elegido solo se ven los marcadores de ese grupo (sueltos si son pocos). El resalte entre fila y marcador sigue
 * funcionando cuando el servicio está dentro de un cúmulo.
 */
import type { Page } from '@playwright/test';
import { abrir, abrirTablero, expect, filaDeServicio, mapa, marcadorDeServicio, tablero, test, vista } from './apoyo.ts';

const cumulos = (page: Page) => mapa(page).locator('.leaflet-marker-icon.ent-cumulo');
const sueltos = (page: Page) => mapa(page).locator('.leaflet-marker-icon.ent-servicio');
const atributo = async (page: Page, nombre: string) => Number(await mapa(page).getAttribute(nombre));

test.describe('servicios agrupados en el mapa', () => {
  test.beforeEach(async ({ page }) => abrir(page));

  test('en una zona densa los servicios se juntan en cúmulos con su número y el mapa dibuja decenas de marcas, no cientos', async ({ page }) => {
    const e = await abrirTablero(page);
    expect(e.servicios.length).toBeGreaterThan(300); // la zona de prueba es densa: ese es el caso
    await expect(cumulos(page).first()).toBeVisible();
    expect(await atributo(page, 'data-cumulos')).toBeGreaterThan(0);
    // Cada cúmulo dice cuántos servicios junta y cómo se reparten (su título), y el número es el que se ve.
    const primero = cumulos(page).first();
    const n = Number(await primero.getAttribute('data-n'));
    expect(n).toBeGreaterThanOrEqual(2);
    await expect(primero).toHaveText(String(n));
    await expect(primero).toHaveAttribute('title', new RegExp(`^${n} servicios: \\d+ [^,]+`));
    // Lo dibujado es una fracción de lo que se midió: nada de cientos de marcadores montados.
    const marcas = await atributo(page, 'data-marcadores');
    expect(marcas).toBeLessThan(120);
    expect(await atributo(page, 'data-servicios')).toBe(e.servicios.length);
    // Ningún servicio se pierde ni se cuenta dos veces: los cúmulos y los sueltos de la vista nunca suman más que los servicios medidos.
    const enCumulos = (await cumulos(page).evaluateAll((cs) => cs.map((c) => Number(c.getAttribute('data-n'))))).reduce((a, b) => a + b, 0);
    expect(enCumulos + (await sueltos(page).count())).toBeLessThanOrEqual(e.servicios.length);
  });

  test('tocar un cúmulo acerca el mapa y lo parte en cúmulos menores o en servicios sueltos', async ({ page }) => {
    await abrirTablero(page);
    const antes = await vista(page);
    const cumulo = cumulos(page).first();
    const n = Number(await cumulo.getAttribute('data-n'));
    const clave = await cumulo.getAttribute('data-cumulo');
    // Los cúmulos vecinos pueden tapar el centro del elemento: el clic se le manda al cúmulo mismo.
    await cumulo.dispatchEvent('click');
    await expect.poll(async () => (await vista(page)).zoom).toBeGreaterThan(antes.zoom);
    // Ese cúmulo ya no existe tal cual: lo que juntaba se repartió.
    await expect(mapa(page).locator(`.ent-cumulo[data-cumulo="${clave}"]`)).toHaveCount(0);
    const restantes = await cumulos(page).evaluateAll((cs) => cs.map((c) => Number(c.getAttribute('data-n'))));
    expect(restantes.every((m) => m < n) || (await sueltos(page).count()) > 0).toBe(true);
  });

  test('con el zoom del mapa (botón «Acercar») los cúmulos se parten y aparecen servicios sueltos con la forma de su grupo', async ({ page }) => {
    await abrirTablero(page);
    expect(await atributo(page, 'data-cumulos')).toBeGreaterThan(0);
    // Cada clic espera a que el zoom suba (Leaflet descarta un clic que llega a mitad de una animación).
    for (let i = 0; i < 5; i++) {
      const z = (await vista(page)).zoom;
      await page.getByRole('button', { name: 'Acercar' }).click();
      await expect.poll(async () => (await vista(page)).zoom).toBeGreaterThan(z);
    }
    // Cerca ya no se agrupa (desde el zoom 18): todo lo que se ve son servicios sueltos.
    expect((await vista(page)).zoom).toBeGreaterThanOrEqual(18);
    await expect(cumulos(page)).toHaveCount(0);
    await expect(sueltos(page).first()).toBeVisible();
    expect(await sueltos(page).evaluateAll((ms) => ms.every((m) => m.getAttribute('data-grupo') && m.querySelector('svg path.figura')))).toBe(true);
  });

  test('con un grupo elegido solo se ven marcadores de ese grupo, sin cúmulos si son pocos', async ({ page }) => {
    const e = await abrirTablero(page);
    const ultimo = e.metricas.anillos[e.metricas.anillos.length - 1].porGrupo as Record<string, { n: number }>;
    const [grupo, { n }] = Object.entries(ultimo)
      .filter(([, c]) => c.n >= 2 && c.n <= 25)
      .sort((a, b) => b[1].n - a[1].n)[0];
    await tablero(page).locator(`li.t-fila[data-grupo="${grupo}"] button`).click();
    await expect(mapa(page)).toHaveAttribute('data-servicios', String(n));
    await expect(cumulos(page)).toHaveCount(0);
    await expect(mapa(page)).toHaveAttribute('data-cumulos', '0');
    expect(await sueltos(page).evaluateAll((ms) => [...new Set(ms.map((m) => m.getAttribute('data-grupo')))])).toEqual([grupo]);
    expect(await sueltos(page).count()).toBeGreaterThan(0);
    // Quitar el filtro vuelve a agrupar la zona densa.
    await tablero(page).getByRole('button', { name: /Quitar filtro$/ }).first().click();
    await expect(cumulos(page).first()).toBeVisible();
  });

  test('con un grupo numeroso elegido los cúmulos juntan solo servicios de ese grupo', async ({ page }) => {
    const e = await abrirTablero(page);
    const ultimo = e.metricas.anillos[e.metricas.anillos.length - 1].porGrupo as Record<string, { n: number }>;
    const [grupo, { n }] = Object.entries(ultimo).sort((a, b) => b[1].n - a[1].n)[0];
    test.skip(n <= 25, 'ningún grupo tiene más de 25 servicios aquí');
    await tablero(page).locator(`li.t-fila[data-grupo="${grupo}"] button`).click();
    const etiqueta = (await tablero(page).locator(`li.t-fila[data-grupo="${grupo}"] .t-fila-nombre`).innerText()).trim();
    await expect(cumulos(page).first()).toBeVisible();
    const titulos = await cumulos(page).evaluateAll((cs) => cs.map((c) => c.getAttribute('title') ?? ''));
    for (const t of titulos) expect(t).toMatch(new RegExp(`^\\d+ servicios: \\d+ ${etiqueta}\\.`));
    expect(await atributo(page, 'data-marcadores')).toBeLessThan(n);
  });

  test('resaltar una fila cuyo servicio está dentro de un cúmulo resalta el cúmulo', async ({ page }) => {
    const e = await abrirTablero(page);
    // El primero de la lista (el más cercano) cae en el centro denso: se busca uno que no esté suelto en el mapa.
    const id: string = (await tablero(page).locator('li.t-servicio').evaluateAll((ls) => ls.map((l) => l.getAttribute('data-servicio')!))).find(Boolean)!;
    test.skip((await marcadorDeServicio(page, id).count()) > 0, 'el servicio más cercano ya está suelto en el mapa');
    await expect(e.servicios.some((s: any) => s.id === id)).toBe(true);
    await filaDeServicio(page, id).getByRole('button').hover();
    await expect(mapa(page).locator('.ent-cumulo.ent-activo')).toHaveCount(1);
    await page.mouse.move(0, 0);
    await expect(mapa(page).locator('.ent-cumulo.ent-activo')).toHaveCount(0);
  });

  test('elegir en la lista un servicio que está dentro de un cúmulo acerca el mapa hasta verlo suelto, resaltado y con su cuadro abierto', async ({ page }) => {
    await abrirTablero(page);
    const id: string = (await tablero(page).locator('li.t-servicio').first().getAttribute('data-servicio'))!;
    test.skip((await marcadorDeServicio(page, id).count()) > 0, 'el servicio más cercano ya está suelto en el mapa');
    const antes = (await vista(page)).zoom;
    await filaDeServicio(page, id).getByRole('button').click();
    await expect(marcadorDeServicio(page, id)).toHaveCount(1);
    await expect(marcadorDeServicio(page, id)).toHaveClass(/ent-activo/);
    expect((await vista(page)).zoom).toBeGreaterThan(antes);
    await expect(page.locator('.leaflet-popup .cuadro-aviso')).toBeVisible();
    await expect(page.locator('.leaflet-popup .cuadro-aviso')).toContainText(/Hasta \d|De \d/);
    // La fila sigue elegida: el mapa y la lista se mantienen de acuerdo.
    await expect(filaDeServicio(page, id).getByRole('button')).toHaveAttribute('aria-pressed', 'true');
  });

  test('desplazar el mapa no cierra el cuadro abierto de un servicio suelto', async ({ page }) => {
    await abrirTablero(page);
    const id: string = (await tablero(page).locator('li.t-servicio').first().getAttribute('data-servicio'))!;
    await filaDeServicio(page, id).getByRole('button').click();
    const cuadro = page.locator('.leaflet-popup .cuadro-aviso');
    await expect(cuadro).toBeVisible();
    await page.locator('.mapa').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(cuadro).toBeVisible();
  });
});
