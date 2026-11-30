/**
 * Los anillos de servicio en el mapa (ADR 0009): se dibujan alrededor del punto elegido (1 km y 1,5 km por omisión), se cambian hablando con el asistente o con los
 * controles del tablero, y los dos caminos se mantienen de acuerdo. El mapa los anota en `data-anillos` («lat|lon|radios visibles»).
 */
import { abrir, abrirTablero, anillosDibujados, expect, mapa, preguntar, tablero, test } from './apoyo.ts';

type Pagina = import('@playwright/test').Page;
const controles = (page: Pagina) => tablero(page).getByTestId('control-anillos');
const irA = (page: Pagina, pestana: 'Asistente' | 'Ficha del punto') => page.getByRole('tab', { name: pestana }).click();

test.describe('anillos en el mapa', () => {
  test.beforeEach(async ({ page }) => abrir(page));

  test('sin punto elegido no hay anillos; al elegir uno se dibujan los de siempre alrededor de él', async ({ page }) => {
    expect(await anillosDibujados(page)).toBeNull();
    await abrirTablero(page);
    const a = (await anillosDibujados(page))!;
    expect(a.radios).toEqual([1000, 1500]);
    // Un círculo por anillo, con su rótulo («Anillo 1: 1 km»), y distintos por su trazo y no solo por el color.
    await expect(mapa(page).locator('path.circulo-anillo')).toHaveCount(2);
    await expect(mapa(page).locator('.etiqueta-circulo')).toHaveText(['Anillo 1: 1 km', 'Anillo 2: 1,5 km']);
    const trazos = await mapa(page).locator('path.circulo-anillo').evaluateAll((ps) => ps.map((p) => getComputedStyle(p).strokeDasharray));
    expect(new Set(trazos).size).toBe(2);
  });

  test('«muéstrame a 2 km» redibuja los anillos y «Restablecer» vuelve a 1 km y 1,5 km', async ({ page }) => {
    await abrirTablero(page);
    await irA(page, 'Asistente');
    const respuesta = await preguntar(page, 'muéstrame a 2 km');
    await expect(respuesta).toContainText(/anillos de 2 km/i);
    await expect(mapa(page)).toHaveAttribute('data-anillos', /\|2000$/);
    await expect(mapa(page).locator('path.circulo-anillo')).toHaveCount(1);
    await irA(page, 'Ficha del punto');
    // El tablero sigue al asistente: un solo anillo, con su radio en el campo, y mide de nuevo el entorno.
    await expect(controles(page).getByRole('spinbutton')).toHaveCount(1);
    await expect(controles(page).getByRole('spinbutton', { name: 'Anillo 1, radio en metros' })).toHaveValue('2000');
    await expect(tablero(page)).toHaveAttribute('data-estado', 'listo');
    // Restablecer desde la interfaz.
    await controles(page).getByRole('button', { name: /^Restablecer a 1 km y 1,5 km$/ }).click();
    await expect(mapa(page)).toHaveAttribute('data-anillos', /\|1000,1500$/);
    await expect(controles(page).getByRole('spinbutton')).toHaveCount(2);
  });

  test('cambiar un radio en el tablero redibuja los anillos y el asistente lo recibe al hablar', async ({ page }) => {
    await abrirTablero(page);
    const campo = controles(page).getByRole('spinbutton', { name: 'Anillo 1, radio en metros' });
    await campo.fill('800');
    await campo.press('Enter');
    await expect(mapa(page)).toHaveAttribute('data-anillos', /\|800,1500$/);
    await expect(tablero(page)).toHaveAttribute('data-estado', 'listo');
    // Lo que se cambió con el campo vale al hablar: el estado que se manda lleva los anillos.
    const pedido = page.waitForRequest((r) => r.url().endsWith('/api/agente') && r.method() === 'POST');
    await irA(page, 'Asistente');
    await preguntar(page, '¿qué hay en el punto que elegí?');
    expect((await pedido).postDataJSON().estado.anillos).toEqual([800, 1500]);
  });

  test('los radios se acotan a 100–5 000 m y la interfaz lo dice; no caben más de tres anillos', async ({ page }) => {
    await abrirTablero(page);
    const campo = controles(page).getByRole('spinbutton', { name: 'Anillo 1, radio en metros' });
    await campo.fill('50');
    await campo.press('Enter');
    await expect(mapa(page)).toHaveAttribute('data-anillos', /\|100,1500$/);
    await expect(controles(page).locator('.t-avisos')).toContainText(/mínimo/i);
    const agregar = controles(page).getByRole('button', { name: 'Agregar anillo' });
    await agregar.click();
    await expect(controles(page).getByRole('spinbutton')).toHaveCount(3);
    await expect(agregar).toBeDisabled();
    // Siempre queda al menos un anillo.
    await controles(page).getByRole('button', { name: /^Quitar el anillo 3/ }).click();
    await controles(page).getByRole('button', { name: /^Quitar el anillo 2/ }).click();
    await expect(controles(page).getByRole('button', { name: /^Quitar el anillo 1/ })).toBeDisabled();
  });

  test('ocultar un anillo quita su círculo y su rótulo; los controles se manejan con el teclado y tienen nombre', async ({ page }) => {
    await abrirTablero(page);
    const casilla = controles(page).getByRole('checkbox', { name: /^Ver en el mapa el anillo 2 \(1,5 km\)$/ });
    await casilla.focus();
    await expect(casilla).toBeChecked();
    await page.keyboard.press('Space');
    await expect(casilla).not.toBeChecked();
    await expect(mapa(page)).toHaveAttribute('data-anillos', /\|1000$/);
    await expect(mapa(page).locator('path.circulo-anillo')).toHaveCount(1);
    await expect(mapa(page).locator('.etiqueta-circulo')).toHaveText(['Anillo 1: 1 km']);
    await casilla.check();
    await expect(mapa(page)).toHaveAttribute('data-anillos', /\|1000,1500$/);
  });

  test('una respuesta del asistente sin anillos (de antes de esta función) no rompe nada ni cambia los que hay', async ({ page }) => {
    await abrirTablero(page);
    await page.route('**/api/agente', (ruta) =>
      ruta.fulfill({ json: { texto: 'Te escucho.', titular: 'Te escucho.', tipo: 'info', modo: 'reglas', estado: { consulta: null, pendiente: null, aclaracion: null, sinAvanzar: 0, ultimosAvisos: [] }, avisos: [], entendido: [], sugerencias: [], mapa: { lugares: [], sectores: [], pideViaje: false } } }),
    );
    await irA(page, 'Asistente');
    await preguntar(page, 'hola');
    await expect(page.locator('.burbuja-agente').last()).toContainText('Te escucho.');
    await expect(mapa(page)).toHaveAttribute('data-anillos', /\|1000,1500$/);
  });
});
