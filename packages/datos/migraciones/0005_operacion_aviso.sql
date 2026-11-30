-- 0005 · Operación del aviso: venta o alquiler. El precio de un alquiler es el MENSUAL: nunca se compara con el de una venta, por eso toda búsqueda filtra por operación.
-- Los avisos que ya estaban son de venta (hasta ahora el recolector descartaba los alquileres).

ALTER TABLE aviso ADD COLUMN operacion text NOT NULL DEFAULT 'venta' CHECK (operacion IN ('venta', 'alquiler'));

-- El índice de búsqueda incluye la operación antes del tipo y del precio.
DROP INDEX aviso_busqueda;
CREATE INDEX aviso_busqueda ON aviso (estado, operacion, tipo_inmueble, precio_pen);
