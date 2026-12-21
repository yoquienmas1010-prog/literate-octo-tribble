// Área del cliente: catálogo, cotización, pedidos propios y perfil.
// Todo se filtra por el cliente de la sesión: nunca ve costos, utilidad ni pedidos de otros.
const router = require('express').Router();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { pool } = require('../db');
const { soloCliente } = require('../auth');
const { HttpError, r2, metodoValido, tx } = require('../helpers');

router.use(soloCliente);
const wrap = (fn) => async (req, res, next) => { try { res.json(await fn(req)); } catch (e) { if (e instanceof HttpError) return res.status(e.status).json({ error: e.message }); next(e); } };

// id del cliente vinculado al usuario (lo crea si falta, p. ej. usuario Cliente creado por el administrador)
async function clienteDe(conn, user) {
  const [[u]] = await conn.query('SELECT id, nombre, email, cliente_id FROM usuarios WHERE id=?', [user.id]);
  if (!u) throw new HttpError(401, 'Sesión no válida');
  if (u.cliente_id) { const [[c]] = await conn.query('SELECT id FROM clientes WHERE id=?', [u.cliente_id]); if (c) return c.id; }
  const [r] = await conn.query('INSERT INTO clientes (nombre,email) VALUES (?,?)', [u.nombre, u.email || null]);
  await conn.query('UPDATE usuarios SET cliente_id=? WHERE id=?', [r.insertId, u.id]);
  return r.insertId;
}

// Calcula subtotal, envío, descuento y total con los precios REALES del servidor
async function calcular(conn, b) {
  if (!Array.isArray(b.items) || !b.items.length) throw new HttpError(400, 'Agregue al menos un producto');
  const tipo = b.tipo === 'recojo' ? 'recojo' : 'delivery';
  const [[emp]] = await conn.query('SELECT costo_envio_base, envio_gratis_desde, pedido_minimo FROM empresa WHERE id=1');
  let subtotal = 0; const lineas = [];
  for (const it of b.items.slice(0, 60)) {
    const [[pr]] = await conn.query('SELECT id,nombre,precio,costo,disponible,activo FROM productos WHERE id=?', [it.producto_id]);
    if (!pr || !pr.activo) throw new HttpError(400, 'Un producto del carrito ya no existe');
    if (!pr.disponible) throw new HttpError(400, `“${pr.nombre}” no está disponible por ahora`);
    const cant = Math.floor(Number(it.cantidad) || 0);
    if (cant <= 0 || cant > 99) throw new HttpError(400, 'Cantidad inválida');
    subtotal += cant * Number(pr.precio);
    lineas.push([pr.id, pr.nombre, cant, pr.precio, pr.costo, String(it.nota || '').slice(0, 150) || null]);
  }
  subtotal = r2(subtotal);
  if (Number(emp.pedido_minimo) > 0 && subtotal < Number(emp.pedido_minimo)) throw new HttpError(400, `El pedido mínimo es ${Number(emp.pedido_minimo).toFixed(2)}`);
  let envio = 0, zonaId = null;
  if (tipo === 'delivery') {
    const [[{ nz }]] = await conn.query('SELECT COUNT(*) nz FROM zonas WHERE activo=1');
    if (b.zona_id) {
      const [[z]] = await conn.query('SELECT id, costo_envio FROM zonas WHERE id=? AND activo=1', [b.zona_id]);
      if (!z) throw new HttpError(400, 'Zona de entrega no válida');
      envio = Number(z.costo_envio); zonaId = z.id;
    } else if (nz > 0) throw new HttpError(400, 'Seleccione su zona de entrega');
    else envio = Number(emp.costo_envio_base);
    if (Number(emp.envio_gratis_desde) > 0 && subtotal >= Number(emp.envio_gratis_desde)) envio = 0;
  }
  let descuento = 0, cupon = null;
  if (String(b.cupon || '').trim()) {
    const [[pm]] = await conn.query(`SELECT * FROM promociones WHERE cupon=? AND activo=1 AND (desde IS NULL OR desde<=CURDATE()) AND (hasta IS NULL OR hasta>=CURDATE())`, [String(b.cupon).trim()]);
    if (!pm) throw new HttpError(400, 'El cupón no existe o ya venció');
    if (subtotal < Number(pm.min_compra)) throw new HttpError(400, `El cupón requiere una compra mínima de ${Number(pm.min_compra).toFixed(2)}`);
    descuento = pm.tipo === 'porcentaje' ? subtotal * Number(pm.valor) / 100 : pm.tipo === 'monto' ? Number(pm.valor) : 0;
    if (pm.tipo === 'envio_gratis') envio = 0;
    descuento = r2(Math.min(descuento, subtotal)); cupon = pm.cupon;
  }
  return { tipo, lineas, subtotal, descuento, envio: r2(envio), total: r2(subtotal - descuento + envio), cupon, zonaId };
}

// Catálogo para el cliente (sin costos ni datos internos)
router.get('/menu', wrap(async () => {
  const [categorias] = await pool.query('SELECT id, nombre, color, icono FROM categorias WHERE activo=1 ORDER BY nombre');
  const [productos] = await pool.query('SELECT id, categoria_id, nombre, descripcion, precio, tiempo_prep_min, destacado, imagen, disponible FROM productos WHERE activo=1 ORDER BY destacado DESC, nombre');
  const [zonas] = await pool.query('SELECT id, nombre, costo_envio, tiempo_min FROM zonas WHERE activo=1 ORDER BY nombre');
  return { categorias, productos, zonas };
}));

router.post('/cotizar', (req, res, next) => tx(res, next, async (conn) => {
  const c = await calcular(conn, req.body || {});
  return { subtotal: c.subtotal, descuento: c.descuento, envio: c.envio, total: c.total, cupon: c.cupon };
}));

router.post('/pedidos', (req, res, next) => tx(res, next, async (conn) => {
  const b = req.body || {};
  const cid = await clienteDe(conn, req.user);
  const [[{ n }]] = await conn.query("SELECT COUNT(*) n FROM pedidos WHERE cliente_id=? AND estado='pendiente'", [cid]);
  if (n >= 3) throw new HttpError(400, 'Ya tienes 3 pedidos esperando confirmación. Espera a que el local los confirme.');
  const [[cli]] = await conn.query('SELECT nombre, telefono FROM clientes WHERE id=?', [cid]);
  const tel = String(b.telefono || cli.telefono || '').replace(/[^\d+]/g, '');
  if (tel.replace(/\D/g, '').length < 7) throw new HttpError(400, 'Ingresa un teléfono de contacto válido');
  const c = await calcular(conn, b);
  const dir = String(b.direccion || '').trim().slice(0, 200);
  if (c.tipo === 'delivery' && !dir) throw new HttpError(400, 'Ingresa la dirección de entrega');
  const pagaCon = Number(b.paga_con) > 0 ? Number(b.paga_con) : null;
  if (pagaCon && pagaCon < c.total) throw new HttpError(400, 'El monto con el que pagas no cubre el total');
  const [r] = await conn.query(`INSERT INTO pedidos (numero,cliente_id,cliente_nombre,telefono,direccion,referencia,zona_id,usuario_id,canal,tipo,estado,subtotal,descuento,envio,total,metodo_pago,paga_con,cupon,nota,token_seguimiento)
    VALUES ('',?,?,?,?,?,?,?,'app',?, 'pendiente',?,?,?,?,?,?,?,?,?)`,
    [cid, cli.nombre, tel, c.tipo === 'delivery' ? dir : null, String(b.referencia || '').slice(0, 200) || null, c.zonaId, req.user.id, c.tipo,
     c.subtotal, c.descuento, c.envio, c.total, metodoValido(b.metodo_pago), pagaCon, c.cupon, String(b.nota || '').slice(0, 250) || null, crypto.randomBytes(12).toString('hex')]);
  const numero = 'PD-' + String(r.insertId).padStart(5, '0');
  await conn.query('UPDATE pedidos SET numero=? WHERE id=?', [numero, r.insertId]);
  for (const l of c.lineas) await conn.query('INSERT INTO pedido_detalle (pedido_id,producto_id,nombre,cantidad,precio,costo,nota) VALUES (?,?,?,?,?,?,?)', [r.insertId, ...l]);
  await conn.query('INSERT INTO pedido_historial (pedido_id,estado,usuario) VALUES (?,?,?)', [r.insertId, 'pendiente', req.user.usuario]);
  // Recuerda teléfono y última dirección para el próximo pedido
  await conn.query('UPDATE clientes SET telefono=?, direccion=COALESCE(?,direccion), referencia=COALESCE(?,referencia), zona_id=COALESCE(?,zona_id) WHERE id=?',
    [tel, c.tipo === 'delivery' ? dir : null, c.tipo === 'delivery' ? (String(b.referencia || '').slice(0, 200) || null) : null, c.zonaId, cid]);
  return { id: r.insertId, numero, total: c.total };
}));

const LISTA = `SELECT p.id, p.numero, p.estado, p.tipo, p.subtotal, p.descuento, p.envio, p.total, p.metodo_pago, p.fecha, p.fecha_entrega, p.calificacion, p.motivo_cancelacion,
  (SELECT COUNT(*) FROM pedido_detalle d WHERE d.pedido_id=p.id) items FROM pedidos p`;

router.get('/pedidos', wrap(async (req) => {
  const [[u]] = await pool.query('SELECT cliente_id FROM usuarios WHERE id=?', [req.user.id]);
  if (!u?.cliente_id) return [];
  const [rows] = await pool.query(`${LISTA} WHERE p.cliente_id=? ORDER BY p.id DESC LIMIT 100`, [u.cliente_id]);
  return rows;
}));

// Devuelve el pedido solo si pertenece al cliente de la sesión
async function pedidoPropio(conn, req) {
  const [[u]] = await conn.query('SELECT cliente_id FROM usuarios WHERE id=?', [req.user.id]);
  const [[p]] = await conn.query('SELECT * FROM pedidos WHERE id=? AND cliente_id=?', [req.params.id, u?.cliente_id || 0]);
  if (!p) throw new HttpError(404, 'Pedido no encontrado');
  return p;
}

router.get('/pedidos/:id', wrap(async (req) => {
  const p = await pedidoPropio(pool, req);
  const [[x]] = await pool.query(`${LISTA} WHERE p.id=?`, [p.id]);
  const [detalle] = await pool.query('SELECT nombre, cantidad, precio, nota FROM pedido_detalle WHERE pedido_id=?', [p.id]);
  const [historial] = await pool.query('SELECT estado, fecha FROM pedido_historial WHERE pedido_id=? ORDER BY id', [p.id]);
  const [[ex]] = await pool.query(`SELECT z.nombre zona, z.tiempo_min, r.nombre repartidor, r.vehiculo, (SELECT tiempo_entrega_min FROM empresa WHERE id=1) tiempo_empresa
    FROM pedidos p LEFT JOIN zonas z ON z.id=p.zona_id LEFT JOIN repartidores r ON r.id=p.repartidor_id WHERE p.id=?`, [p.id]);
  return { ...x, direccion: p.direccion, referencia: p.referencia, nota: p.nota, cupon: p.cupon, paga_con: p.paga_con, zona: ex.zona,
    repartidor: ex.repartidor ? String(ex.repartidor).split(' ')[0] : null, vehiculo: ex.vehiculo, minutos_estimados: Number(ex.tiempo_min || ex.tiempo_empresa || 35), detalle, historial };
}));

router.put('/pedidos/:id/cancelar', (req, res, next) => tx(res, next, async (conn) => {
  const p = await pedidoPropio(conn, req);
  if (p.estado !== 'pendiente') throw new HttpError(400, 'El local ya confirmó tu pedido. Llámalos si necesitas cambiarlo.');
  await conn.query("UPDATE pedidos SET estado='cancelado', motivo_cancelacion='Cancelado por el cliente' WHERE id=?", [p.id]);
  await conn.query('INSERT INTO pedido_historial (pedido_id,estado,usuario) VALUES (?,?,?)', [p.id, 'cancelado', req.user.usuario]);
  return { ok: true };
}));

router.put('/pedidos/:id/calificacion', wrap(async (req) => {
  const p = await pedidoPropio(pool, req);
  if (p.estado !== 'entregado') throw new HttpError(400, 'Solo puedes calificar pedidos entregados');
  const n = Math.min(5, Math.max(1, Number(req.body?.calificacion) || 0));
  await pool.query('UPDATE pedidos SET calificacion=? WHERE id=?', [n, p.id]);
  return { ok: true };
}));

router.get('/perfil', wrap(async (req) => {
  const conn = pool; const cid = await clienteDe(conn, req.user);
  const [[c]] = await conn.query('SELECT c.nombre, c.telefono, c.email, c.direccion, c.referencia, c.zona_id FROM clientes c WHERE c.id=?', [cid]);
  const [[u]] = await conn.query('SELECT usuario FROM usuarios WHERE id=?', [req.user.id]);
  return { ...c, usuario: u.usuario };
}));

router.put('/perfil', wrap(async (req) => {
  const b = req.body || {}; const cid = await clienteDe(pool, req.user);
  const nombre = String(b.nombre || '').trim();
  if (nombre.length < 3) throw new HttpError(400, 'Ingresa tu nombre completo');
  const tel = String(b.telefono || '').replace(/[^\d+]/g, '');
  if (tel.replace(/\D/g, '').length < 7) throw new HttpError(400, 'Ingresa un teléfono válido');
  const email = String(b.email || '').trim() || null;
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'El correo no es válido');
  await pool.query('UPDATE clientes SET nombre=?, telefono=?, email=?, direccion=?, referencia=?, zona_id=? WHERE id=?',
    [nombre, tel, email, String(b.direccion || '').slice(0, 200) || null, String(b.referencia || '').slice(0, 200) || null, b.zona_id || null, cid]);
  await pool.query('UPDATE usuarios SET nombre=?, email=? WHERE id=?', [nombre, email, req.user.id]);
  return { ok: true };
}));

router.put('/perfil/password', wrap(async (req) => {
  const { actual, nueva } = req.body || {};
  if (String(nueva || '').length < 6) throw new HttpError(400, 'La nueva contraseña debe tener al menos 6 caracteres');
  const [[u]] = await pool.query('SELECT password_hash FROM usuarios WHERE id=?', [req.user.id]);
  if (!u || !(await bcrypt.compare(String(actual || ''), u.password_hash))) throw new HttpError(400, 'La contraseña actual es incorrecta');
  await pool.query('UPDATE usuarios SET password_hash=? WHERE id=?', [await bcrypt.hash(String(nueva), 10), req.user.id]);
  return { ok: true };
}));

module.exports = router;
