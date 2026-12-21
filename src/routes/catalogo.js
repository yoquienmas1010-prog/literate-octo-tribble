// Listados de los módulos (lectura). La escritura va por /api/crud
const router = require('express').Router();
const { pool } = require('../db');
const { verCostos } = require('../permisos');

const TABLAS = {
  productos: `SELECT p.id, p.categoria_id, p.codigo, p.nombre, p.descripcion, p.precio, p.costo, p.tiempo_prep_min, p.destacado, p.imagen, p.disponible, p.activo,
    c.nombre categoria, c.color FROM productos p LEFT JOIN categorias c ON c.id=p.categoria_id ORDER BY c.nombre, p.nombre`,
  categorias: `SELECT c.id, c.nombre, c.color, c.icono, c.activo, (SELECT COUNT(*) FROM productos p WHERE p.categoria_id=c.id) productos FROM categorias c ORDER BY c.nombre`,
  zonas: `SELECT z.id, z.nombre, z.costo_envio, z.tiempo_min, z.color, z.activo,
    (SELECT COUNT(*) FROM pedidos p WHERE p.zona_id=z.id AND p.estado<>'cancelado') pedidos,
    (SELECT COUNT(*) FROM clientes c WHERE c.zona_id=z.id) clientes FROM zonas z ORDER BY z.nombre`,
  repartidores: `SELECT r.id, r.nombre, r.telefono, r.documento, r.vehiculo, r.placa, r.estado, r.comision_fija, r.activo,
    (SELECT COUNT(*) FROM pedidos p WHERE p.repartidor_id=r.id AND p.estado='entregado' AND DATE(p.fecha)=CURDATE()) entregas_hoy,
    (SELECT COUNT(*) FROM pedidos p WHERE p.repartidor_id=r.id AND p.estado='entregado') entregas,
    (SELECT COUNT(*) FROM pedidos p WHERE p.repartidor_id=r.id AND p.estado='en_camino') en_ruta,
    (SELECT ROUND(AVG(p.calificacion),1) FROM pedidos p WHERE p.repartidor_id=r.id AND p.calificacion IS NOT NULL) calificacion
    FROM repartidores r ORDER BY r.activo DESC, r.nombre`,
  clientes: `SELECT c.id, c.nombre, c.telefono, c.email, c.documento, c.direccion, c.referencia, c.zona_id, c.notas, c.activo, z.nombre zona,
    (SELECT COUNT(*) FROM pedidos p WHERE p.cliente_id=c.id AND p.estado<>'cancelado') pedidos,
    COALESCE((SELECT SUM(p.total) FROM pedidos p WHERE p.cliente_id=c.id AND p.estado='entregado'),0) gastado,
    (SELECT MAX(p.fecha) FROM pedidos p WHERE p.cliente_id=c.id) ultimo
    FROM clientes c LEFT JOIN zonas z ON z.id=c.zona_id ORDER BY c.nombre`,
  promociones: `SELECT p.*, CASE WHEN p.activo=0 THEN 'inactiva' WHEN p.desde IS NOT NULL AND p.desde>CURDATE() THEN 'programada'
    WHEN p.hasta IS NOT NULL AND p.hasta<CURDATE() THEN 'vencida' ELSE 'vigente' END estado,
    (SELECT COUNT(*) FROM pedidos o WHERE o.cupon=p.cupon AND p.cupon IS NOT NULL AND o.estado<>'cancelado') usos
    FROM promociones p ORDER BY p.activo DESC, p.id DESC`,
  gastos: `SELECT id, concepto, categoria, monto, fecha FROM gastos ORDER BY fecha DESC, id DESC LIMIT 300`,
  usuarios: `SELECT u.id, u.nombre, u.usuario, u.email, r.nombre rol, u.activo, u.ultimo_acceso FROM usuarios u JOIN roles r ON r.id=u.rol_id ORDER BY u.nombre`,
};

router.get('/:tabla', async (req, res, next) => {
  try {
    const sql = TABLAS[req.params.tabla];
    if (!sql) return res.status(404).json({ error: 'Módulo no encontrado' });
    const [rows] = await pool.query(sql);
    if (!verCostos(req.user)) rows.forEach(r => { if ('costo' in r) r.costo = 0; });
    res.json(rows);
  } catch (e) { next(e); }
});
module.exports = router;
