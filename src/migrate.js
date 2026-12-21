// Migración liviana e idempotente: se ejecuta al iniciar la API y tras restaurar un respaldo.
// Agrega usuarios.cliente_id y el rol "Cliente" si faltan (bases/respaldos de versiones anteriores).
const { pool, dbName } = require('./db');

async function asegurarEsquema() {
  const [col] = await pool.query(
    "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME='usuarios' AND COLUMN_NAME='cliente_id'", [dbName]);
  if (!col.length) { await pool.query('ALTER TABLE usuarios ADD COLUMN cliente_id INT NULL'); console.log('  + usuarios.cliente_id'); }
  const [[{ n }]] = await pool.query('SELECT COUNT(*) n FROM roles');
  if (n > 0) {
    const [[{ c }]] = await pool.query("SELECT COUNT(*) c FROM roles WHERE nombre='Cliente'");
    if (!c) { await pool.query("INSERT INTO roles (nombre,descripcion) VALUES ('Cliente','Cliente que se registra y hace pedidos desde la app')"); console.log('  + rol Cliente'); }
  }
}
module.exports = { asegurarEsquema };
