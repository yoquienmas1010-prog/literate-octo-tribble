const router = require('express').Router();
const { pool } = require('../db');
const { verCostos } = require('../permisos');

const fecha = (s, def) => (/^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? s : def);
const hoy = () => new Date().toISOString().slice(0, 10);

router.get('/', async (req, res, next) => {
  try {
    const costos = verCostos(req.user);
    const h = new Date(); h.setDate(h.getDate() - 29);
    const desde = fecha(req.query.desde, h.toISOString().slice(0, 10)), hasta = fecha(req.query.hasta, hoy());
    const R = [desde, hasta];
    const q = async (sql, p = R) => (await pool.query(sql, p))[0];
    const W = "p.estado<>'cancelado' AND DATE(p.fecha) BETWEEN ? AND ?";

    const [r] = await q(`SELECT COUNT(*) pedidos, COALESCE(SUM(p.total),0) ventas, COALESCE(SUM(p.envio),0) envios, COALESCE(SUM(p.descuento),0) descuentos,
      ROUND(AVG(CASE WHEN p.estado='entregado' THEN TIMESTAMPDIFF(MINUTE,p.fecha,p.fecha_entrega) END)) tiempo FROM pedidos p WHERE ${W}`);
    const [c] = await q("SELECT COUNT(*) n FROM pedidos p WHERE p.estado='cancelado' AND DATE(p.fecha) BETWEEN ? AND ?");
    const [u] = costos ? await q(`SELECT COALESCE(SUM(d.cantidad*(d.precio-d.costo)),0) u FROM pedido_detalle d JOIN pedidos p ON p.id=d.pedido_id WHERE ${W}`) : [{ u: 0 }];
    const porDia = await q(`SELECT DATE(p.fecha) fecha, COUNT(*) pedidos, SUM(p.total) ventas FROM pedidos p WHERE ${W} GROUP BY DATE(p.fecha) ORDER BY fecha`);
    const porProducto = await q(`SELECT d.nombre, SUM(d.cantidad) cantidad, SUM(d.cantidad*d.precio) total, ${costos ? 'SUM(d.cantidad*(d.precio-d.costo))' : '0'} utilidad
      FROM pedido_detalle d JOIN pedidos p ON p.id=d.pedido_id WHERE ${W} GROUP BY d.nombre ORDER BY total DESC LIMIT 15`);
    const porCategoria = await q(`SELECT COALESCE(c.nombre,'Sin categoría') nombre, SUM(d.cantidad) cantidad, SUM(d.cantidad*d.precio) total FROM pedido_detalle d JOIN pedidos p ON p.id=d.pedido_id
      LEFT JOIN productos pr ON pr.id=d.producto_id LEFT JOIN categorias c ON c.id=pr.categoria_id WHERE ${W} GROUP BY c.id, c.nombre ORDER BY total DESC`);
    const porZona = await q(`SELECT COALESCE(z.nombre,'Sin zona') zona, COUNT(*) pedidos, SUM(p.total) total, SUM(p.envio) envios,
      ROUND(AVG(CASE WHEN p.estado='entregado' THEN TIMESTAMPDIFF(MINUTE,p.fecha,p.fecha_entrega) END)) tiempo FROM pedidos p LEFT JOIN zonas z ON z.id=p.zona_id
      WHERE ${W} AND p.tipo='delivery' GROUP BY z.id, z.nombre ORDER BY pedidos DESC`);
    const porRepartidor = await q(`SELECT r.nombre, r.vehiculo, COUNT(*) entregas, ROUND(AVG(TIMESTAMPDIFF(MINUTE,p.fecha,p.fecha_entrega))) tiempo,
      ROUND(AVG(p.calificacion),1) calificacion, COUNT(*)*r.comision_fija pago FROM pedidos p JOIN repartidores r ON r.id=p.repartidor_id
      WHERE p.estado='entregado' AND DATE(p.fecha) BETWEEN ? AND ? GROUP BY r.id, r.nombre, r.vehiculo, r.comision_fija ORDER BY entregas DESC`);
    const porCanal = await q(`SELECT p.canal, COUNT(*) pedidos, SUM(p.total) total FROM pedidos p WHERE ${W} GROUP BY p.canal ORDER BY pedidos DESC`);
    const porMetodo = await q(`SELECT p.metodo_pago metodo, COUNT(*) pedidos, SUM(p.total) total FROM pedidos p WHERE ${W} GROUP BY p.metodo_pago ORDER BY total DESC`);
    const cancelaciones = await q(`SELECT COALESCE(p.motivo_cancelacion,'Sin motivo') motivo, COUNT(*) n FROM pedidos p WHERE p.estado='cancelado' AND DATE(p.fecha) BETWEEN ? AND ? GROUP BY p.motivo_cancelacion ORDER BY n DESC`);
    const cupones = await q(`SELECT p.cupon, COUNT(*) usos, SUM(p.descuento) descuento FROM pedidos p WHERE ${W} AND p.cupon IS NOT NULL GROUP BY p.cupon ORDER BY usos DESC`);

    res.json({ desde, hasta, permisos: { costos },
      resumen: { pedidos: r.pedidos, ventas: Number(r.ventas), ticket: r.pedidos ? Number(r.ventas) / r.pedidos : 0, envios: Number(r.envios), descuentos: Number(r.descuentos),
        tiempo: Number(r.tiempo || 0), cancelados: c.n, tasaCancelacion: r.pedidos + c.n ? (c.n / (r.pedidos + c.n)) * 100 : 0, utilidad: costos ? Number(u.u) - Number(r.descuentos) : 0 },
      porDia, porProducto, porCategoria, porZona, porRepartidor, porCanal, porMetodo, cancelaciones, cupones });
  } catch (e) { next(e); }
});
module.exports = router;
