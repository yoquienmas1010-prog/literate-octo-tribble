// Utilidades compartidas por las rutas
const { pool } = require('./db');

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const METODOS = ['efectivo', 'tarjeta', 'yape_plin', 'transferencia'];
const metodoValido = (m) => (METODOS.includes(m) ? m : 'efectivo');

/** Ejecuta fn(conn) dentro de una transacción y traduce HttpError a respuesta JSON */
async function tx(res, next, fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    res.json(out);
  } catch (e) {
    await conn.rollback().catch(() => {});
    if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
    next(e);
  } finally { conn.release(); }
}
module.exports = { HttpError, r2, METODOS, metodoValido, tx };
