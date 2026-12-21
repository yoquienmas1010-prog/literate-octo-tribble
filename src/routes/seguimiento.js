// Seguimiento público de un pedido por enlace (sin login). El token es aleatorio y no adivinable.
// Solo expone lo necesario: nunca teléfono ni dirección del cliente.
const router = require('express').Router();
const { pool } = require('../db');

router.get('/:token', async (req, res, next) => {
  try {
    const t = String(req.params.token || '');
    if (!/^[a-f0-9]{24}$/.test(t)) return res.status(404).json({ error: 'Enlace no válido' });
    const [[p]] = await pool.query(`SELECT p.id, p.numero, p.estado, p.tipo, p.total, p.envio, p.descuento, p.subtotal, p.fecha, p.fecha_entrega, p.motivo_cancelacion, p.calificacion,
      r.nombre repartidor, r.vehiculo, z.tiempo_min FROM pedidos p LEFT JOIN repartidores r ON r.id=p.repartidor_id LEFT JOIN zonas z ON z.id=p.zona_id WHERE p.token_seguimiento=?`, [t]);
    if (!p) return res.status(404).json({ error: 'Pedido no encontrado' });
    const [items] = await pool.query('SELECT nombre, cantidad FROM pedido_detalle WHERE pedido_id=?', [p.id]);
    const [hist] = await pool.query('SELECT estado, fecha FROM pedido_historial WHERE pedido_id=? ORDER BY id', [p.id]);
    const [[e]] = await pool.query('SELECT nombre_comercial, logo, telefono, moneda_simbolo, simbolo_posicion, decimales, sep_decimal, sep_miles, tiempo_entrega_min FROM empresa WHERE id=1');
    const [[ahora]] = await pool.query('SELECT NOW() ahora');
    res.json({
      numero: p.numero, estado: p.estado, tipo: p.tipo, fecha: p.fecha, fecha_entrega: p.fecha_entrega, ahora: ahora.ahora, motivo: p.estado === 'cancelado' ? p.motivo_cancelacion : null,
      repartidor: p.repartidor ? String(p.repartidor).split(' ')[0] : null, vehiculo: p.vehiculo, minutos_estimados: Number(p.tiempo_min || e.tiempo_entrega_min || 35),
      subtotal: Number(p.subtotal), descuento: Number(p.descuento), envio: Number(p.envio), total: Number(p.total), items, historial: hist, empresa: e,
    });
  } catch (e) { next(e); }
});
module.exports = router;
