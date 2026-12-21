const router = require('express').Router();
const { pool } = require('../db');
const { requireAuth, requireAdmin } = require('../auth');

// Público: nombre y logo para la pantalla de login
router.get('/publica', async (_, res, next) => {
  try {
    const [r] = await pool.query('SELECT nombre_comercial, logo FROM empresa WHERE id=1');
    res.json(r[0] || { nombre_comercial: 'Mi Delivery', logo: null });
  } catch (e) { next(e); }
});

router.get('/', requireAuth, async (req, res, next) => {
  try {
    if (req.user.rol === 'Cliente') { // el cliente no ve datos fiscales ni internos
      const [c] = await pool.query(`SELECT nombre_comercial, logo, direccion, telefono, moneda_codigo, moneda_simbolo, simbolo_posicion, decimales, sep_decimal, sep_miles,
        costo_envio_base, envio_gratis_desde, pedido_minimo, tiempo_entrega_min, horario_apertura, horario_cierre FROM empresa WHERE id=1`);
      return res.json(c[0]);
    }
    const [r] = await pool.query('SELECT * FROM empresa WHERE id=1'); res.json(r[0]);
  }
  catch (e) { next(e); }
});

const CAMPOS = ['razon_social','nombre_comercial','ruc','direccion','telefono','email','web','logo','moneda_codigo',
  'moneda_simbolo','simbolo_posicion','decimales','sep_decimal','sep_miles','impuesto_nombre','impuesto_porcentaje',
  'precios_incluyen_impuesto','propina_porcentaje','zona_horaria','formato_fecha','pie_ticket','costo_envio_base','envio_gratis_desde','pedido_minimo','tiempo_entrega_min','horario_apertura','horario_cierre','url_publica'];

router.put('/', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const b = req.body || {};
    if (b.sep_decimal && b.sep_decimal === b.sep_miles)
      return res.status(400).json({ error: 'El separador decimal y el de miles deben ser distintos' });
    const sets = [], vals = [];
    for (const c of CAMPOS) if (c in b) { sets.push(`${c}=?`); vals.push(b[c] === '' ? null : b[c]); }
    if (sets.length) await pool.query(`UPDATE empresa SET ${sets.join(',')} WHERE id=1`, vals);
    const [r] = await pool.query('SELECT * FROM empresa WHERE id=1');
    res.json(r[0]);
  } catch (e) { next(e); }
});
module.exports = router;
