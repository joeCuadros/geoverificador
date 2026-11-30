import type { Locator, Page } from '@playwright/test';
import { abrir, expect, preguntar, test } from './apoyo.ts';

/**
 * Filtros de la lista de avisos: Venta o Alquiler y Casa, Cuarto o Departamento. Son botones con aria-pressed dentro del asistente; cada toque repite la búsqueda con lo ya entendido.
 * Datos de e2e/datos/avisos.json: 4 avisos de venta (3 departamentos en Yanahuara y una casa en Cayma) y 3 de alquiler (un departamento y un cuarto en Yanahuara, una casa en Cayma).
 */
const DEPARTAMENTO_ALQUILER = 'Departamento en alquiler de prueba en Yanahuara';
const CASA_ALQUILER = 'Casa en alquiler de prueba en Cayma';
const CUARTO_ALQUILER = 'Cuarto de prueba en alquiler en Yanahuara';

const barra = (page: Page): Locator => page.getByTestId('filtros-avisos');
const boton = (page: Page, nombre: string): Locator => barra(page).getByRole('button', { name: nombre, exact: true });
const ultima = (page: Page): Locator => page.locator('.burbuja-agente').last();

/** Toca un botón de la barra y espera la respuesta nueva del asistente. */
async function tocar(page: Page, nombre: string): Promise<Locator> {
  const antes = await page.locator('.burbuja-agente').count();
  await boton(page, nombre).click();
  await expect(page.locator('.burbuja-agente')).toHaveCount(antes + 1);
  return ultima(page);
}
const pulsado = async (b: Locator): Promise<string | null> => b.getAttribute('aria-pressed');

test.describe('filtros de avisos: operación y tipo', () => {
  test.beforeEach(async ({ page }) => abrir(page));

  test('al empezar marca Venta y ningún tipo, con todos los controles como botones con estado', async ({ page }) => {
    await expect(barra(page)).toBeVisible();
    await expect(barra(page).getByRole('group', { name: 'Operación' })).toBeVisible();
    await expect(barra(page).getByRole('group', { name: 'Tipo' })).toBeVisible();
    expect(await pulsado(boton(page, 'Venta'))).toBe('true');
    for (const nombre of ['Alquiler', 'Casa', 'Cuarto', 'Departamento']) expect(await pulsado(boton(page, nombre))).toBe('false');
    // Una zona de toque cómoda: no se ven más chicos que lo que ya usa el resto del chat.
    for (const nombre of ['Venta', 'Alquiler', 'Casa', 'Cuarto', 'Departamento']) expect((await boton(page, nombre).boundingBox())!.height).toBeGreaterThanOrEqual(40);
  });

  test('Alquiler muestra los alquileres de cualquier tipo; cada tipo filtra y se quita tocándolo otra vez', async ({ page }) => {
    const alquileres = await tocar(page, 'Alquiler');
    await expect(alquileres).toContainText(DEPARTAMENTO_ALQUILER);
    await expect(alquileres).toContainText(CASA_ALQUILER);
    await expect(alquileres).toContainText(CUARTO_ALQUILER);
    await expect(alquileres.locator('.tarjeta-aviso')).toHaveCount(3);
    await expect(alquileres).not.toContainText('Departamento de prueba en Yanahuara');
    expect(await pulsado(boton(page, 'Alquiler'))).toBe('true');
    expect(await pulsado(boton(page, 'Venta'))).toBe('false');
    // La renta se dice por mes: no se lee como un precio de venta.
    await expect(alquileres).toContainText('S/ 650 al mes');

    const cuartos = await tocar(page, 'Cuarto');
    await expect(cuartos.locator('.tarjeta-aviso')).toHaveCount(1);
    await expect(cuartos).toContainText(CUARTO_ALQUILER);
    expect(await pulsado(boton(page, 'Cuarto'))).toBe('true');

    const casas = await tocar(page, 'Casa');
    await expect(casas.locator('.tarjeta-aviso')).toHaveCount(1);
    await expect(casas).toContainText(CASA_ALQUILER);
    expect(await pulsado(boton(page, 'Casa'))).toBe('true');
    expect(await pulsado(boton(page, 'Cuarto'))).toBe('false');

    const otra = await tocar(page, 'Casa');
    await expect(otra.locator('.tarjeta-aviso')).toHaveCount(3);
    expect(await pulsado(boton(page, 'Casa'))).toBe('false');
  });

  test('Venta vuelve a las ventas y no mezcla los alquileres', async ({ page }) => {
    await tocar(page, 'Alquiler');
    const ventas = await tocar(page, 'Venta');
    await expect(ventas.locator('.tarjeta-aviso')).toHaveCount(4);
    await expect(ventas).toContainText('Departamento de prueba en Yanahuara');
    await expect(ventas).toContainText('Casa de prueba en Cayma');
    await expect(ventas).not.toContainText('en alquiler de prueba');
    await expect(ventas).not.toContainText('al mes');
    expect(await pulsado(boton(page, 'Venta'))).toBe('true');
  });

  test('un cuarto en venta no existe: Cuarto con Venta lo dice y no inventa avisos', async ({ page }) => {
    const r = await tocar(page, 'Cuarto');
    await expect(r).toContainText('No encontré avisos');
    await expect(r.locator('.tarjeta-aviso')).toHaveCount(0);
    expect(await pulsado(boton(page, 'Cuarto'))).toBe('true');
    // El alivio es cambiar de operación, y con Alquiler aparece el cuarto.
    const alquiler = await tocar(page, 'Alquiler');
    await expect(alquiler).toContainText(CUARTO_ALQUILER);
  });

  test('se usan con el teclado: Tab llega a cada botón y Intro o Espacio lo activan', async ({ page }) => {
    await boton(page, 'Alquiler').focus();
    await expect(boton(page, 'Alquiler')).toBeFocused();
    const antes = await page.locator('.burbuja-agente').count();
    await page.keyboard.press('Enter');
    await expect(page.locator('.burbuja-agente')).toHaveCount(antes + 1);
    await expect(ultima(page)).toContainText(CUARTO_ALQUILER);
    await expect(boton(page, 'Alquiler')).toHaveAttribute('aria-pressed', 'true');

    // Los botones siguen en este orden: Venta, Alquiler, Casa, Cuarto, Departamento.
    await boton(page, 'Alquiler').focus();
    await page.keyboard.press('Tab');
    await expect(boton(page, 'Casa')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(boton(page, 'Cuarto')).toBeFocused();
    const antes2 = await page.locator('.burbuja-agente').count();
    await page.keyboard.press('Space');
    await expect(page.locator('.burbuja-agente')).toHaveCount(antes2 + 1);
    await expect(ultima(page)).toContainText(CUARTO_ALQUILER);
    await expect(boton(page, 'Cuarto')).toHaveAttribute('aria-pressed', 'true');
  });

  test('se combinan con lo que se escribió: el distrito se conserva y lo entendido dice la operación', async ({ page }) => {
    await preguntar(page, 'un departamento en Yanahuara');
    const r = await tocar(page, 'Alquiler');
    await expect(r.locator('.tarjeta-aviso')).toHaveCount(1);
    await expect(r).toContainText(DEPARTAMENTO_ALQUILER);
    await expect(r).toContainText('Busco en alquiler');
    await expect(r.locator('[data-chip="operacion"]')).toContainText('Alquiler');
    await expect(r.locator('[data-chip="distrito"]')).toContainText('Yanahuara');
  });

  test('cambiar de operación quita el tope de precio (era de venta) y lo dice', async ({ page }) => {
    await preguntar(page, 'un departamento en Yanahuara hasta 450 mil soles');
    const r = await tocar(page, 'Alquiler');
    await expect(r).toContainText('Quité el tope de precio');
    await expect(r.locator('[data-chip="precio"]')).toHaveCount(0);
    await expect(r).toContainText(DEPARTAMENTO_ALQUILER);
  });

  test('lo que se escribe también mueve la barra: «un cuarto en alquiler» marca Alquiler y Cuarto', async ({ page }) => {
    const r = await preguntar(page, 'un cuarto en alquiler en Yanahuara hasta 800 soles');
    await expect(r).toContainText(CUARTO_ALQUILER);
    await expect(r).not.toContainText('solo hay avisos de venta');
    await expect(boton(page, 'Alquiler')).toHaveAttribute('aria-pressed', 'true');
    await expect(boton(page, 'Cuarto')).toHaveAttribute('aria-pressed', 'true');
    await expect(boton(page, 'Venta')).toHaveAttribute('aria-pressed', 'false');
    await expect(r.locator('[data-chip="precio"]')).toContainText('S/ 800 al mes');
    const venta = await preguntar(page, 'cambia a venta');
    await expect(boton(page, 'Venta')).toHaveAttribute('aria-pressed', 'true');
    await expect(venta).toContainText('Busco en venta');
  });
});
