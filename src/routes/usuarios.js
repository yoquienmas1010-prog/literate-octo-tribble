const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { pool } = require('../db');
const { requireAdmin } = require('../auth');

router.use(requireAdmin);

router.get('/', async (_, res, next) => {
  try {
    const [rows] = await pool.query(`SELECT u.id, u.nombre, u.usuario, u.email, u.rol_id, u.repartidor_id, r.nombre rol, u.activo, u.ultimo_acceso, u.created_at
      FROM usuarios u JOIN roles r ON r.id=u.rol_id ORDER BY u.activo DESC, u.nombre`);
    res.json(rows);
  } catch (e) { next(e); }
});

router.get('/roles', async (_, res, next) => {
  try {
    const [rows] = await pool.query(`SELECT r.id, r.nombre, r.descripcion, (SELECT COUNT(*) FROM usuarios u WHERE u.rol_id=r.id AND u.activo=1) usuarios FROM roles r ORDER BY r.id`);
    res.json(rows);
  } catch (e) { next(e); }
});

const validar = (b, nuevo) => {
  if (!b.nombre?.trim()) return 'El nombre es obligatorio';
  if (nuevo && !/^[a-zA-Z0-9._-]{3,30}$/.test(b.usuario || '')) return 'Usuario: 3 a 30 caracteres (letras, números, . _ -)';
  if (!b.rol_id) return 'Seleccione un rol';
  if ((nuevo || b.password) && String(b.password || '').length < 6) return 'La contraseña debe tener al menos 6 caracteres';
  return null;
};

router.post('/', async (req, res, next) => {
  try {
    const b = req.body || {};
    const err = validar(b, true);
    if (err) return res.status(400).json({ error: err });
    const hash = await bcrypt.hash(String(b.password), 10);
    const [r] = await pool.query('INSERT INTO usuarios (nombre,usuario,password_hash,email,rol_id,repartidor_id,activo) VALUES (?,?,?,?,?,?,?)',
      [b.nombre.trim(), b.usuario.trim().toLowerCase(), hash, b.email || null, b.rol_id, b.repartidor_id || null, b.activo === 0 ? 0 : 1]);
    res.json({ id: r.insertId });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(400).json({ error: 'Ese nombre de usuario ya existe' });
    next(e);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id), b = req.body || {};
    const err = validar(b, false);
    if (err) return res.status(400).json({ error: err });
    const [[u]] = await pool.query('SELECT rol_id, activo FROM usuarios WHERE id=?', [id]);
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado' });
    const activo = b.activo === 0 ? 0 : 1;
    if (id === req.user.id && !activo) return res.status(400).json({ error: 'No puedes desactivar tu propio usuario' });
    // siempre debe quedar al menos un administrador activo
    const [[adm]] = await pool.query(`SELECT id FROM roles WHERE nombre='Administrador'`);
    if (u.rol_id === adm.id && (Number(b.rol_id) !== adm.id || !activo)) {
      const [[{ n }]] = await pool.query('SELECT COUNT(*) n FROM usuarios WHERE rol_id=? AND activo=1 AND id<>?', [adm.id, id]);
      if (!n) return res.status(400).json({ error: 'Debe existir al menos un administrador activo' });
    }
    const sets = ['nombre=?', 'email=?', 'rol_id=?', 'repartidor_id=?', 'activo=?'], vals = [b.nombre.trim(), b.email || null, b.rol_id, b.repartidor_id || null, activo];
    if (b.password) { sets.push('password_hash=?'); vals.push(await bcrypt.hash(String(b.password), 10)); }
    await pool.query(`UPDATE usuarios SET ${sets.join(',')} WHERE id=?`, [...vals, id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (id === req.user.id) return res.status(400).json({ error: 'No puedes eliminar tu propio usuario' });
    const [[u]] = await pool.query(`SELECT r.nombre rol FROM usuarios u JOIN roles r ON r.id=u.rol_id WHERE u.id=?`, [id]);
    if (!u) return res.status(404).json({ error: 'Usuario no encontrado' });
    if (u.rol === 'Administrador') {
      const [[{ n }]] = await pool.query(`SELECT COUNT(*) n FROM usuarios x JOIN roles r ON r.id=x.rol_id WHERE r.nombre='Administrador' AND x.activo=1 AND x.id<>?`, [id]);
      if (!n) return res.status(400).json({ error: 'Debe existir al menos un administrador activo' });
    }
    await pool.query('DELETE FROM usuarios WHERE id=?', [id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

module.exports = router;
