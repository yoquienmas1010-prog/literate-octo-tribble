const router = require('express').Router();
const { pool } = require('../db');
const { verCostos } = require('../permisos');

const OK = "p.estado<>'cancelado'";

router.get('/', async (req, res, next) => {
  try {
    const dias = Math.min(Math.max(Number(req.query.dias) || 14, 7), 90);
    const costos = verCostos(req.user);
    const q = async (sql, params = []) => (await pool.query(sql, params))[0];
    const one = async (sql, params = []) => (await q(sql, params))[0] || {};

    const agg = (cond) => one(`SELECT COALESCE(SUM(p.total),0) ventas, COUNT(*) pedidos, COALESCE(SUM(p.envio),0) envios,
      COALESCE(SUM(p.estado='entregado'),0) entregados FROM pedidos p WHERE ${OK} AND ${cond}`);
    const hoy = await agg('DATE(p.fecha)=CURDATE()');
    const ayer = await agg('DATE(p.fecha)=DATE_SUB(CURDATE(),INTERVAL 1 DAY)');
    const mes = await agg('YEAR(p.fecha)=YEAR(CURDATE()) AND MONTH(p.fecha)=MONTH(CURDATE())');
    const mesAnt = await agg('YEAR(p.fecha)=YEAR(DATE_SUB(CURDATE(),INTERVAL 1 MONTH)) AND MONTH(p.fecha)=MONTH(DATE_SUB(CURDATE(),INTERVAL 1 MONTH))');
    const canc = await one("SELECT COALESCE(SUM(DATE(fecha)=CURDATE()),0) hoy, COUNT(*) mes FROM pedidos WHERE estado='cancelado' AND YEAR(fecha)=YEAR(CURDATE()) AND MONTH(fecha)=MONTH(CURDATE())");
    const utilMes = costos ? await one(`SELECT COALESCE(SUM(d.cantidad*(d.precio-d.costo)),0) u FROM pedido_detalle d JOIN pedidos p ON p.id=d.pedido_id
      WHERE ${OK} AND YEAR(p.fecha)=YEAR(CURDATE()) AND MONTH(p.fecha)=MONTH(CURDATE())`) : { u: 0 };
    const descMes = await one(`SELECT COALESCE(SUM(descuento),0) d FROM pedidos p WHERE ${OK} AND YEAR(p.fecha)=YEAR(CURDATE()) AND MONTH(p.fecha)=MONTH(CURDATE())`);
    const gastosMes = await one('SELECT COALESCE(SUM(monto),0) t FROM gastos WHERE YEAR(fecha)=YEAR(CURDATE()) AND MONTH(fecha)=MONTH(CURDATE())');
    const estados = await q(`SELECT estado, COUNT(*) n FROM pedidos WHERE estado IN ('pendiente','confirmado','preparando','listo','en_camino') GROUP BY estado`);
    const enCurso = Object.fromEntries(['pendiente', 'confirmado', 'preparando', 'listo', 'en_camino'].map(e => [e, Number((estados.find(x => x.estado === e) || {}).n || 0)]));
    const tiempos = await one(`SELECT ROUND(AVG(TIMESTAMPDIFF(MINUTE,fecha,fecha_entrega))) t, ROUND(AVG(calificacion),1) cal,
      COALESCE(SUM(fecha_entrega IS NOT NULL AND TIMESTAMPDIFF(MINUTE,fecha,fecha_entrega)<=(SELECT tiempo_entrega_min FROM empresa WHERE id=1)),0) aTiempo, COUNT(*) n
      FROM pedidos WHERE estado='entregado' AND fecha>=DATE_SUB(CURDATE(),INTERVAL 30 DAY)`);
    const rep = await one(`SELECT COUNT(*) total, COALESCE(SUM(estado='disponible'),0) disponibles, COALESCE(SUM(estado='ocupado'),0) ocupados, COALESCE(SUM(estado='descanso'),0) descanso FROM repartidores WHERE activo=1`);
    const cli = await one(`SELECT COUNT(*) total, COALESCE(SUM(YEAR(created_at)=YEAR(CURDATE()) AND MONTH(created_at)=MONTH(CURDATE())),0) nuevos FROM clientes WHERE activo=1`);
    const prods = await one('SELECT COUNT(*) total, COALESCE(SUM(disponible=0),0) agotados FROM productos WHERE activo=1');

    const serie = await q(`SELECT DATE(p.fecha) fecha, COALESCE(SUM(p.total),0) ventas, COUNT(*) pedidos FROM pedidos p
      WHERE ${OK} AND p.fecha>=DATE_SUB(CURDATE(),INTERVAL ? DAY) GROUP BY DATE(p.fecha) ORDER BY fecha`, [dias - 1]);
    const utilDia = costos ? await q(`SELECT DATE(p.fecha) fecha, COALESCE(SUM(d.cantidad*(d.precio-d.costo)),0) u FROM pedido_detalle d JOIN pedidos p ON p.id=d.pedido_id
      WHERE ${OK} AND p.fecha>=DATE_SUB(CURDATE(),INTERVAL ? DAY) GROUP BY DATE(p.fecha)`, [dias - 1]) : [];
    const ventasDias = [];
    for (let i = dias - 1; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const s = serie.find(x => String(x.fecha).slice(0, 10) === k), u = utilDia.find(x => String(x.fecha).slice(0, 10) === k);
      ventasDias.push({ fecha: k, ventas: Number(s?.ventas || 0), pedidos: Number(s?.pedidos || 0), utilidad: Number(u?.u || 0) });
    }
    const heat = await q(`SELECT DAYOFWEEK(fecha) dow, HOUR(fecha) h, COUNT(*) n FROM pedidos p WHERE ${OK} AND fecha>=DATE_SUB(CURDATE(),INTERVAL 60 DAY) GROUP BY dow, h`);
    const porCategoria = await q(`SELECT COALESCE(c.nombre,'Sin categoría') nombre, COALESCE(c.color,'#9AA5B1') color, SUM(d.cantidad*d.precio) total
      FROM pedido_detalle d JOIN pedidos p ON p.id=d.pedido_id LEFT JOIN productos pr ON pr.id=d.producto_id LEFT JOIN categorias c ON c.id=pr.categoria_id
      WHERE ${OK} AND p.fecha>=DATE_SUB(CURDATE(),INTERVAL ? DAY) GROUP BY c.id, c.nombre, c.color ORDER BY total DESC`, [dias - 1]);
    const topProductos = await q(`SELECT d.nombre, SUM(d.cantidad) cantidad, SUM(d.cantidad*d.precio) total FROM pedido_detalle d JOIN pedidos p ON p.id=d.pedido_id
      WHERE ${OK} AND p.fecha>=DATE_SUB(CURDATE(),INTERVAL ? DAY) GROUP BY d.nombre ORDER BY cantidad DESC LIMIT 6`, [dias - 1]);
    const porZona = await q(`SELECT COALESCE(z.nombre,'Sin zona') zona, COALESCE(z.color,'#9AA5B1') color, COUNT(*) pedidos, SUM(p.total) total
      FROM pedidos p LEFT JOIN zonas z ON z.id=p.zona_id WHERE ${OK} AND p.tipo='delivery' AND p.fecha>=DATE_SUB(CURDATE(),INTERVAL ? DAY) GROUP BY z.id, z.nombre, z.color ORDER BY pedidos DESC`, [dias - 1]);
    const metodos = await q(`SELECT metodo_pago metodo, SUM(total) total FROM pedidos p WHERE ${OK} AND p.fecha>=DATE_SUB(CURDATE(),INTERVAL ? DAY) GROUP BY metodo_pago ORDER BY total DESC`, [dias - 1]);
    const canales = await q(`SELECT canal, COUNT(*) n FROM pedidos p WHERE ${OK} AND p.fecha>=DATE_SUB(CURDATE(),INTERVAL ? DAY) GROUP BY canal ORDER BY n DESC`, [dias - 1]);
    const repartidoresTop = await q(`SELECT r.nombre, r.vehiculo, COUNT(*) entregas, ROUND(AVG(p.calificacion),1) calificacion,
      ROUND(AVG(TIMESTAMPDIFF(MINUTE,p.fecha,p.fecha_entrega))) minutos FROM pedidos p JOIN repartidores r ON r.id=p.repartidor_id
      WHERE p.estado='entregado' AND p.fecha>=DATE_SUB(CURDATE(),INTERVAL ? DAY) GROUP BY r.id, r.nombre, r.vehiculo ORDER BY entregas DESC LIMIT 5`, [dias - 1]);
    const ultimas = await q(`SELECT p.id, p.numero, p.estado, p.tipo, p.total, p.fecha, COALESCE(p.cliente_nombre,c.nombre) cliente, z.nombre zona,
      (SELECT COUNT(*) FROM pedido_detalle d WHERE d.pedido_id=p.id) items FROM pedidos p LEFT JOIN clientes c ON c.id=p.cliente_id LEFT JOIN zonas z ON z.id=p.zona_id
      ORDER BY p.fecha DESC, p.id DESC LIMIT 8`);

    res.json({
      permisos: { costos },
      kpis: {
        pedidosHoy: hoy.pedidos, pedidosAyer: ayer.pedidos, ventasHoy: Number(hoy.ventas), ventasAyer: Number(ayer.ventas),
        entregadosHoy: Number(hoy.entregados), canceladosHoy: Number(canc.hoy), ticketPromedio: hoy.pedidos ? Number(hoy.ventas) / hoy.pedidos : 0,
        ventasMes: Number(mes.ventas), ventasMesAnterior: Number(mesAnt.ventas), pedidosMes: mes.pedidos, enviosMes: Number(mes.envios),
        utilidadMes: costos ? Number(utilMes.u) - Number(descMes.d) : 0, gastosMes: Number(gastosMes.t), canceladosMes: Number(canc.mes),
        tasaCancelacion: mes.pedidos + canc.mes ? (canc.mes / (mes.pedidos + canc.mes)) * 100 : 0,
        enCurso, tiempoPromedio: Number(tiempos.t || 0), calificacion: Number(tiempos.cal || 0),
        aTiempo: tiempos.n ? (Number(tiempos.aTiempo) / tiempos.n) * 100 : 0,
        repartidores: { total: Number(rep.total), disponibles: Number(rep.disponibles), ocupados: Number(rep.ocupados), descanso: Number(rep.descanso) },
        clientes: Number(cli.total), clientesNuevos: Number(cli.nuevos), productos: Number(prods.total), agotados: Number(prods.agotados),
      },
      ventasDias, heat, porCategoria, topProductos, porZona, metodos, canales, repartidoresTop, ultimas,
    });
  } catch (e) { next(e); }
});
module.exports = router;
