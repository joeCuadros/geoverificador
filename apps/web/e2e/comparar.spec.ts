/**
 * Comparar avisos por su entorno (ADR 0009): se eligen dos o tres avisos con «Agregar a comparar» y se ven lado a lado el semáforo y los servicios por anillo de cada uno.
 * La comparación no nombra un ganador ni ordena los avisos: las columnas siguen el orden en que se agregaron.
 */
import type { Locator, Page } from '@playwright/test';
import { CONSULTA_AVISOS, abrir, expect, preguntar, test } from './apoyo.ts';

const conBoton = (page: Page): Locator => page.locator('.tarjeta-aviso', { has: page.getByRole('button', { name: /^(Agregar a|Quitar de) comparar:/ }) });
const pestana = (page: Page, nombre: string | RegExp) => page.getByRole('tab', { name: nombre });
const tabla = (page: Page) => page.getByTestId('comparar').getByRole('table');

async function buscarAvisos(page: Page) {
  await abrir(page);
  await preguntar(page, CONSULTA_AVISOS);
  // De los tres avisos de prueba, dos tienen ubicación (el tercero no tiene botón para comparar: sin ubicación no se puede medir su entorno).
  await expect(page.locator('.tarjeta-aviso')).toHaveCount(3);
  await expect(conBoton(page)).toHaveCount(2);
}

test.describe('comparar avisos', () => {
  test('la pestaña «Comparar» aparece junto a la ficha al agregar un aviso, cuenta los elegidos y se va al quitarlos todos', async ({ page }) => {
    await buscarAvisos(page);
    await expect(pestana(page, /^Comparar/)).toHaveCount(0);
    const primero = conBoton(page).nth(0).getByRole('button', { name: /comparar:/ });
    await expect(primero).toHaveAttribute('aria-pressed', 'false');
    await expect(primero).toHaveText('Agregar a comparar');
    await primero.click();
    await expect(primero).toHaveAttribute('aria-pressed', 'true');
    await expect(primero).toHaveText('Quitar de comparar');
    await expect(pestana(page, 'Comparar (1)')).toBeVisible();
    await expect(page.getByTestId('anuncio-de-pestana')).toContainText(/Aviso agregado a la comparación: 1 de 3/);
    // Con uno solo se dice qué falta.
    await pestana(page, 'Comparar (1)').click();
    await expect(page.getByTestId('comparar')).toContainText(/Agrega al menos un aviso más/);
    // Quitarlo deja el lateral sin pestañas ni comparación (sin punto elegido tampoco queda ficha).
    await page.getByTestId('comparar').getByRole('button', { name: /^Quitar de la comparación:/ }).click();
    await expect(pestana(page, /^Comparar/)).toHaveCount(0);
    await expect(page.getByTestId('comparar')).toHaveCount(0);
  });

  test('dos avisos lado a lado: las columnas siguen el orden en que se agregaron y cada una trae su semáforo y sus servicios por anillo', async ({ page }) => {
    await buscarAvisos(page);
    const ids = await conBoton(page).evaluateAll((ts) => ts.map((t) => t.getAttribute('data-aviso-id')));
    // Se agrega primero el segundo y después el primero: ese es el orden de las columnas (no el de la lista ni el del semáforo).
    await conBoton(page).nth(1).getByRole('button', { name: /comparar:/ }).click();
    await conBoton(page).nth(0).getByRole('button', { name: /comparar:/ }).click();
    await pestana(page, 'Comparar (2)').click();
    await expect(tabla(page)).toBeVisible();
    await expect(tabla(page).locator('thead th[data-aviso]')).toHaveCount(2);
    expect(await tabla(page).locator('thead th[data-aviso]').evaluateAll((ths) => ths.map((t) => t.getAttribute('data-aviso')))).toEqual([ids[1], ids[0]]);
    // Cada columna: semáforo global con nivel (icono y palabra) y los conteos que devuelve el servidor.
    const globales = tabla(page).locator('tr[data-fila="global"] td');
    await expect(globales).toHaveCount(2);
    for (let i = 0; i < 2; i++) {
      await expect(globales.nth(i).locator('.nivel')).toContainText(/Verde|Ámbar|Rojo/);
      expect(await globales.nth(i).locator('.nivel svg').count()).toBe(1);
    }
    const totales = tabla(page).locator('tr[data-fila="totales"] td');
    for (const [i, id] of [ids[1], ids[0]].entries()) {
      const e = await (await page.request.get(`/api/entorno?aviso=${id}&radios=1000,1500`)).json();
      await expect(totales.nth(i)).toHaveText(`1 km: ${e.metricas.anillos[0].total} · 1,5 km: ${e.metricas.anillos[1].total}`);
      await expect(globales.nth(i).locator('.nivel')).toHaveAttribute('data-nivel', e.semaforo.global.nivel);
    }
    // Una fila por grupo de servicio, con las mismas columnas.
    expect(await tabla(page).locator('tbody tr[data-fila]').count()).toBeGreaterThanOrEqual(11);
    await expect(tabla(page).locator('tr[data-fila="salud"] td')).toHaveCount(2);
  });

  test('no nombra un ganador ni recomienda: lo dice y no ordena', async ({ page }) => {
    await buscarAvisos(page);
    for (const i of [0, 1]) await conBoton(page).nth(i).getByRole('button', { name: /comparar:/ }).click();
    await pestana(page, 'Comparar (2)').click();
    const comparar = page.getByTestId('comparar');
    await expect(comparar.locator('thead th[data-aviso]')).toHaveCount(2);
    await expect(comparar).toContainText('No hay un ganador');
    await expect(comparar).toContainText('no una recomendación');
    await expect(comparar).not.toContainText(/el mejor|la mejor|mejor opción|te recomendamos|conviene más|recomendado/i);
    // Ninguna columna ni celda está marcada como «elegida» o destacada.
    await expect(comparar.locator('[aria-current], [data-ganador], .destacado')).toHaveCount(0);
  });

  test('el nombre de cada botón dice cuál aviso es, la tabla se desplaza con el teclado y las pestañas del lateral siguen con las flechas', async ({ page }) => {
    await buscarAvisos(page);
    await conBoton(page).nth(0).getByRole('button', { name: /comparar:/ }).click();
    await conBoton(page).nth(1).getByRole('button', { name: /comparar:/ }).click();
    const nombres = await conBoton(page).evaluateAll((ts) => ts.map((t) => t.querySelector('.aviso-nombre')?.textContent));
    await expect(conBoton(page).nth(0).getByRole('button', { name: `Quitar de comparar: ${nombres[0]}` })).toBeVisible();
    // Con un punto elegido el lateral tiene dos pestañas, la ficha y la comparación, que se recorren con las flechas.
    await page.getByRole('button', { name: 'Ver ficha del centro del mapa' }).click();
    await expect(page.getByTestId('ficha')).toBeVisible();
    await pestana(page, 'Ficha del punto').click();
    await expect(pestana(page, 'Ficha del punto')).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowRight');
    await expect(pestana(page, 'Comparar (2)')).toBeFocused();
    await expect(pestana(page, 'Comparar (2)')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('region', { name: /Comparación lado a lado/ })).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(pestana(page, 'Ficha del punto')).toBeFocused();
    await expect(pestana(page, 'Ficha del punto')).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('End');
    await expect(pestana(page, 'Comparar (2)')).toBeFocused();
  });

  test('si se cambian los anillos con el asistente, la comparación se mide de nuevo con los mismos radios para todos', async ({ page }) => {
    await buscarAvisos(page);
    await conBoton(page).nth(0).getByRole('button', { name: /comparar:/ }).click();
    await conBoton(page).nth(1).getByRole('button', { name: /comparar:/ }).click();
    await preguntar(page, 'anillos de 1 y 2 km');
    await pestana(page, 'Comparar (2)').click();
    await expect(page.getByTestId('comparar')).toContainText('1 km y 2 km');
    await expect(tabla(page).locator('tr[data-fila="totales"] td').first()).toContainText(/^1 km: \d+ · 2 km: \d+$/);
  });
});
