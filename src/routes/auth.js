const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { pool } = require('../db');
const { sign, requireAuth } = require('../auth');
const { HttpError, tx } = require('../helpers');

router.post('/login', async (req, res, next) => {
  try {
    const { usuario, password } = req.body || {};
    if (!usuario || !password) return res.status(400).json({ error: 'Ingrese usuario y contraseña' });
    const [rows] = await pool.query(
      `SELECT u.*, r.nombre AS rol FROM usuarios u JOIN roles r ON r.id=u.rol_id WHERE u.usuario=? LIMIT 1`, [usuario]);
    const u = rows[0];
    if (!u || !u.activo || !(await bcrypt.compare(password, u.password_hash)))
      return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
    await pool.query('UPDATE usuarios SET ultimo_acceso=NOW() WHERE id=?', [u.id]);
    res.json({ token: sign(u), user: { id: u.id, nombre: u.nombre, usuario: u.usuario, email: u.email, rol: u.rol } });
  } catch (e) { next(e); }
});

// Registro público: el cliente crea su propia cuenta (rol Cliente) y entra directo
const intentos = new Map(); // límite simple por IP: 10 registros por hora
router.post('/registro', (req, res, next) => tx(res, next, async (conn) => {
  const ip = req.ip || 'x', ahora = Date.now();
  const previos = (intentos.get(ip) || []).filter(t => ahora - t < 3600000);
  if (previos.length >= 10) throw new HttpError(429, 'Demasiados registros desde este dispositivo. Intente más tarde.');
  const b = req.body || {};
  const nombre = String(b.nombre || '').trim(), usuario = String(b.usuario || '').trim().toLowerCase();
  const telefono = String(b.telefono || '').replace(/[^\d+]/g, ''), email = String(b.email || '').trim() || null;
  if (nombre.length < 3) throw new HttpError(400, 'Ingrese su nombre completo');
  if (telefono.replace(/\D/g, '').length < 7) throw new HttpError(400, 'Ingrese un teléfono válido');
  if (!/^[a-z0-9._-]{3,30}$/.test(usuario)) throw new HttpError(400, 'Usuario: 3 a 30 caracteres (letras, números, . _ -)');
  if (String(b.password || '').length < 6) throw new HttpError(400, 'La contraseña debe tener al menos 6 caracteres');
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'El correo no es válido');
  const [dup] = await conn.query('SELECT id FROM usuarios WHERE usuario=?', [usuario]);
  if (dup.length) throw new HttpError(400, 'Ese usuario ya existe, elija otro');
  let [[rol]] = await conn.query("SELECT id FROM roles WHERE nombre='Cliente'");
  if (!rol) { const [r] = await conn.query("INSERT INTO roles (nombre,descripcion) VALUES ('Cliente','Cliente que se registra y hace pedidos desde la app')"); rol = { id: r.insertId }; }
  const [c] = await conn.query('INSERT INTO clientes (nombre,telefono,email) VALUES (?,?,?)', [nombre, telefono, email]);
  const hash = await bcrypt.hash(String(b.password), 10);
  const [u] = await conn.query('INSERT INTO usuarios (nombre,usuario,password_hash,email,rol_id,cliente_id,activo,ultimo_acceso) VALUES (?,?,?,?,?,?,1,NOW())', [nombre, usuario, hash, email, rol.id, c.insertId]);
  intentos.set(ip, [...previos, ahora]);
  const user = { id: u.insertId, nombre, usuario, email, rol: 'Cliente' };
  return { token: sign(user), user };
}));

router.get('/me', requireAuth, (req, res) => res.json(req.user));
module.exports = router;
