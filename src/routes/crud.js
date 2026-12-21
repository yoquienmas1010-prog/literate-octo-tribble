const router = require('express').Router();
const { pool } = require('../db');

const CFG = {
  productos: ['categoria_id', 'codigo', 'nombre', 'descripcion', 'precio', 'costo', 'tiempo_prep_min', 'destacado', 'imagen', 'disponible', 'activo'],
  categorias: ['nombre', 'color', 'icono', 'activo'],
  zonas: ['nombre', 'costo_envio', 'tiempo_min', 'color', 'activo'],
  clientes: ['nombre', 'telefono', 'email', 'documento', 'direccion', 'referencia', 'zona_id', 'notas', 'activo'],
  repartidores: ['nombre', 'telefono', 'documento', 'vehiculo', 'placa', 'estado', 'comision_fija', 'activo'],
  promociones: ['nombre', 'tipo', 'valor', 'min_compra', 'desde', 'hasta', 'cupon', 'activo'],
  gastos: ['concepto', 'categoria', 'monto', 'fecha'],
};
const SOLO_ADMIN = ['promociones', 'productos', 'categorias', 'zonas', 'repartidores'];

router.use('/:tabla', (req, res, next) => {
  const t = req.params.tabla;
  if (!CFG[t]) return res.status(404).json({ error: 'Módulo no encontrado' });
  if (req.method !== 'GET' && SOLO_ADMIN.includes(t) && req.user.rol !== 'Administrador')
    return res.status(403).json({ error: 'Solo el administrador puede modificar este módulo' });
  next();
});

const limpiar = (t, body, soloPresentes = false) => {
  const cols = [], vals = [];
  for (const c of CFG[t]) {
    if (!(c in body)) continue;
    let v = body[c];
    if (v === '' || v === undefined) { if (soloPresentes) continue; v = null; }
    cols.push(c); vals.push(v);
  }
  return { cols, vals };
};

router.post('/:tabla', async (req, res, next) => {
  try {
    const t = req.params.tabla;
    const { cols, vals } = limpiar(t, req.body, true);
    if (!cols.length) return res.status(400).json({ error: 'Sin datos' });
    const [r] = await pool.query(`INSERT INTO \`${t}\` (${cols.map(c => `\`${c}\``).join(',')}) VALUES (${cols.map(() => '?').join(',')})`, vals);
    res.json({ id: r.insertId });
  } catch (e) { next(e); }
});

router.put('/:tabla/:id', async (req, res, next) => {
  try {
    const t = req.params.tabla;
    const { cols, vals } = limpiar(t, req.body);
    if (!cols.length) return res.status(400).json({ error: 'Sin datos' });
    await pool.query(`UPDATE \`${t}\` SET ${cols.map(c => `\`${c}\`=?`).join(',')} WHERE id=?`, [...vals, req.params.id]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

router.delete('/:tabla/:id', async (req, res, next) => {
  try {
    await pool.query(`DELETE FROM \`${req.params.tabla}\` WHERE id=?`, [req.params.id]);
    res.json({ ok: true });
  } catch (e) {
    if (e.code === 'ER_ROW_IS_REFERENCED_2')
      return res.status(409).json({ error: 'No se puede eliminar: tiene registros asociados. Desactívalo en su lugar.' });
    next(e);
  }
});
module.exports = router;
