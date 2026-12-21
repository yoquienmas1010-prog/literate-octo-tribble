const router = require('express').Router();
const crypto = require('crypto');
const sinPermiso = (res) => res.status(403).json({ error: 'No tienes permiso para esta acción' });
// Para el rol Repartidor: id del repartidor vinculado a su usuario (0 si no tiene)
const repDe = async (user) => (user.rol === 'Repartidor' ? Number((await pool.query('SELECT repartidor_id FROM usuarios WHERE id=?', [user.id]))[0][0]?.repartidor_id || 0) : null);
const { pool } = require('../db');
const { HttpError, r2, metodoValido, tx } = require('../helpers');

const FLUJO = ['pendiente', 'confirmado', 'preparando', 'listo', 'en_camino', 'entregado'];
const BASE = `SELECT p.id, p.numero, p.cliente_id, COALESCE(p.cliente_nombre,c.nombre) cliente, p.telefono, p.direccion, p.referencia, p.zona_id, z.nombre zona,
  p.repartidor_id, r.nombre repartidor, p.canal, p.tipo, p.estado, p.subtotal, p.descuento, p.envio, p.total, p.metodo_pago, p.pagado, p.paga_con, p.cupon,
  p.nota, p.motivo_cancelacion, p.calificacion, p.fecha, p.fecha_entrega, p.token_seguimiento token,
  (SELECT COUNT(*) FROM pedido_detalle d WHERE d.pedido_id=p.id) items,
  TIMESTAMPDIFF(MINUTE, p.fecha, COALESCE(p.fecha_entrega, NOW())) minutos
  FROM pedidos p LEFT JOIN clientes c ON c.id=p.cliente_id LEFT JOIN zonas z ON z.id=p.zona_id LEFT JOIN repartidores r ON r.id=p.repartidor_id`;

router.get('/', async (req, res, next) => {
  try {
    const rep = await repDe(req.user);
    const where = rep === null ? '' : "WHERE p.repartidor_id=? AND (p.estado IN ('listo','en_camino') OR DATE(p.fecha)=CURDATE())";
    const [rows] = await pool.query(`${BASE} ${where} ORDER BY p.fecha DESC, p.id DESC LIMIT 400`, rep === null ? [] : [rep]);
    res.json(rows);
  } catch (e) { next(e); }
});

// Aviso de pedidos nuevos hechos por clientes (canal app). Sin ?desde solo devuelve la línea base.
router.get('/nuevos', async (req, res, next) => {
  try {
    if (req.user.rol === 'Repartidor') return sinPermiso(res);
    const [[r]] = await pool.query("SELECT COUNT(CASE WHEN estado='pendiente' THEN 1 END) pendientes, COALESCE(MAX(id),0) ultimo_id FROM pedidos WHERE canal='app'");
    let nuevos = [];
    if (req.query.desde !== undefined) {
      [nuevos] = await pool.query(`SELECT p.id, p.numero, COALESCE(p.cliente_nombre,'Cliente') cliente, p.total, p.tipo,
        (SELECT COUNT(*) FROM pedido_detalle d WHERE d.pedido_id=p.id) items FROM pedidos p WHERE p.canal='app' AND p.id>? ORDER BY p.id LIMIT 10`, [Number(req.query.desde) || 0]);
    }
    res.json({ pendientes: r.pendientes, ultimo_id: r.ultimo_id, nuevos });
  } catch (e) { next(e); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const [[p]] = await pool.query(`${BASE} WHERE p.id=?`, [req.params.id]);
    if (!p) return res.status(404).json({ error: 'Pedido no encontrado' });
    const rep = await repDe(req.user);
    if (rep !== null && p.repartidor_id !== rep) return sinPermiso(res);
    const [items] = await pool.query('SELECT id, producto_id, nombre, cantidad, precio, nota FROM pedido_detalle WHERE pedido_id=?', [p.id]);
    const [historial] = await pool.query('SELECT estado, usuario, fecha FROM pedido_historial WHERE pedido_id=? ORDER BY id', [p.id]);
    res.json({ ...p, detalle: items, historial });
  } catch (e) { next(e); }
});

router.post('/', (req, res, next) => req.user.rol === 'Repartidor' ? sinPermiso(res) : tx(res, next, async (conn) => {
  const b = req.body || {};
  if (!Array.isArray(b.items) || !b.items.length) throw new HttpError(400, 'Agregue al menos un producto al pedido');
  const tipo = b.tipo === 'recojo' ? 'recojo' : 'delivery';
  if (tipo === 'delivery' && !String(b.direccion || '').trim()) throw new HttpError(400, 'Ingrese la dirección de entrega');
  const [[emp]] = await conn.query('SELECT costo_envio_base, envio_gratis_desde, pedido_minimo FROM empresa WHERE id=1');

  let subtotal = 0; const lineas = [];
  for (const it of b.items) {
    const [[pr]] = await conn.query('SELECT id,nombre,precio,costo,disponible,activo FROM productos WHERE id=?', [it.producto_id]);
    if (!pr || !pr.activo) throw new HttpError(400, 'Producto no encontrado');
    if (!pr.disponible) throw new HttpError(400, `“${pr.nombre}” no está disponible por ahora`);
    const cant = Number(it.cantidad) || 0;
    if (cant <= 0) throw new HttpError(400, 'Cantidad inválida');
    subtotal += cant * Number(pr.precio);
    lineas.push([pr.id, pr.nombre, cant, pr.precio, pr.costo, it.nota || null]);
  }
  subtotal = r2(subtotal);
  if (Number(emp.pedido_minimo) > 0 && subtotal < Number(emp.pedido_minimo)) throw new HttpError(400, `El pedido mínimo es ${Number(emp.pedido_minimo).toFixed(2)}`);

  let envio = 0;
  if (tipo === 'delivery') {
    if (b.zona_id) { const [[z]] = await conn.query('SELECT costo_envio FROM zonas WHERE id=?', [b.zona_id]); envio = Number(z ? z.costo_envio : emp.costo_envio_base); }
    else envio = Number(emp.costo_envio_base);
    if (Number(emp.envio_gratis_desde) > 0 && subtotal >= Number(emp.envio_gratis_desde)) envio = 0;
  }
  let descuento = 0, cupon = null;
  if (b.cupon) {
    const [[pm]] = await conn.query(`SELECT * FROM promociones WHERE cupon=? AND activo=1 AND (desde IS NULL OR desde<=CURDATE()) AND (hasta IS NULL OR hasta>=CURDATE())`, [String(b.cupon).trim()]);
    if (!pm) throw new HttpError(400, 'El cupón no existe o ya venció');
    if (subtotal < Number(pm.min_compra)) throw new HttpError(400, `El cupón requiere una compra mínima de ${Number(pm.min_compra).toFixed(2)}`);
    descuento = pm.tipo === 'porcentaje' ? subtotal * Number(pm.valor) / 100 : pm.tipo === 'monto' ? Number(pm.valor) : 0;
    if (pm.tipo === 'envio_gratis') envio = 0;
    descuento = r2(Math.min(descuento, subtotal)); cupon = pm.cupon;
  }
  const total = r2(subtotal - descuento + envio);
  let nombre = b.cliente_nombre, tel = b.telefono;
  if (b.cliente_id && (!nombre || !tel)) { const [[c]] = await conn.query('SELECT nombre,telefono FROM clientes WHERE id=?', [b.cliente_id]); nombre = nombre || c?.nombre; tel = tel || c?.telefono; }

  const [r] = await conn.query(`INSERT INTO pedidos (numero,cliente_id,cliente_nombre,telefono,direccion,referencia,zona_id,usuario_id,canal,tipo,estado,subtotal,descuento,envio,total,metodo_pago,paga_con,cupon,nota,token_seguimiento)
    VALUES ('',?,?,?,?,?,?,?,?,?, 'pendiente',?,?,?,?,?,?,?,?,?)`,
    [b.cliente_id || null, nombre || 'Cliente', tel || null, b.direccion || null, b.referencia || null, b.zona_id || null, req.user.id,
     ['app', 'whatsapp', 'telefono', 'web', 'local'].includes(b.canal) ? b.canal : 'telefono', tipo, subtotal, descuento, envio, total, metodoValido(b.metodo_pago), b.paga_con || null, cupon, b.nota || null, crypto.randomBytes(12).toString('hex')]);
  const numero = 'PD-' + String(r.insertId).padStart(5, '0');
  await conn.query('UPDATE pedidos SET numero=? WHERE id=?', [numero, r.insertId]);
  for (const l of lineas) await conn.query('INSERT INTO pedido_detalle (pedido_id,producto_id,nombre,cantidad,precio,costo,nota) VALUES (?,?,?,?,?,?,?)', [r.insertId, ...l]);
  await conn.query('INSERT INTO pedido_historial (pedido_id,estado,usuario) VALUES (?,?,?)', [r.insertId, 'pendiente', req.user.usuario]);
  return { id: r.insertId, numero, total };
}));

// Cambia el estado: avanza por el flujo o cancela. Libera/ocupa al repartidor automáticamente.
router.put('/:id/estado', (req, res, next) => tx(res, next, async (conn) => {
  const { estado, motivo } = req.body || {};
  const [[p]] = await conn.query('SELECT * FROM pedidos WHERE id=? FOR UPDATE', [req.params.id]);
  if (!p) throw new HttpError(404, 'Pedido no encontrado');
  const rep = await repDe(req.user);
  if (rep !== null && (p.repartidor_id !== rep || !['en_camino', 'entregado'].includes(estado))) throw new HttpError(403, 'Solo puedes iniciar la ruta o confirmar la entrega de tus pedidos');
  if (['entregado', 'cancelado'].includes(p.estado)) throw new HttpError(400, `El pedido ya está ${p.estado}`);
  if (estado !== 'cancelado' && !FLUJO.includes(estado)) throw new HttpError(400, 'Estado inválido');
  if (estado === 'en_camino' && p.tipo === 'delivery' && !p.repartidor_id) throw new HttpError(400, 'Asigne un repartidor antes de despachar el pedido');
  if (estado === 'cancelado') {
    if (!String(motivo || '').trim()) throw new HttpError(400, 'Indique el motivo de la cancelación');
    await conn.query("UPDATE pedidos SET estado='cancelado', motivo_cancelacion=? WHERE id=?", [motivo, p.id]);
  } else if (estado === 'entregado') {
    await conn.query("UPDATE pedidos SET estado='entregado', pagado=1, fecha_entrega=NOW() WHERE id=?", [p.id]);
  } else await conn.query('UPDATE pedidos SET estado=? WHERE id=?', [estado, p.id]);
  if (p.repartidor_id) {
    if (estado === 'en_camino') await conn.query("UPDATE repartidores SET estado='ocupado' WHERE id=?", [p.repartidor_id]);
    if (estado === 'entregado' || estado === 'cancelado') {
      const [[{ n }]] = await conn.query("SELECT COUNT(*) n FROM pedidos WHERE repartidor_id=? AND estado='en_camino' AND id<>?", [p.repartidor_id, p.id]);
      if (!n) await conn.query("UPDATE repartidores SET estado='disponible' WHERE id=? AND estado='ocupado'", [p.repartidor_id]);
    }
  }
  await conn.query('INSERT INTO pedido_historial (pedido_id,estado,usuario) VALUES (?,?,?)', [p.id, estado, req.user.usuario]);
  return { ok: true };
}));

router.put('/:id/repartidor', (req, res, next) => req.user.rol === 'Repartidor' ? sinPermiso(res) : tx(res, next, async (conn) => {
  const rid = req.body?.repartidor_id || null;
  const [[p]] = await conn.query('SELECT estado FROM pedidos WHERE id=?', [req.params.id]);
  if (!p) throw new HttpError(404, 'Pedido no encontrado');
  if (['entregado', 'cancelado'].includes(p.estado)) throw new HttpError(400, 'El pedido ya está cerrado');
  if (rid) { const [[r]] = await conn.query('SELECT activo,estado FROM repartidores WHERE id=?', [rid]); if (!r || !r.activo) throw new HttpError(400, 'Repartidor no válido'); }
  await conn.query('UPDATE pedidos SET repartidor_id=? WHERE id=?', [rid, req.params.id]);
  return { ok: true };
}));

router.put('/:id/calificacion', async (req, res, next) => {
  try {
    if (req.user.rol === 'Repartidor') return sinPermiso(res);
    const n = Math.min(5, Math.max(1, Number(req.body?.calificacion) || 0));
    await pool.query("UPDATE pedidos SET calificacion=? WHERE id=? AND estado='entregado'", [n, req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});
module.exports = router;
