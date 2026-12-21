const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const { pool, base, dbName } = require('../db');
const { requireAdmin } = require('../auth');

const DIR = path.join(__dirname, '..', '..', 'backups');
fs.mkdirSync(DIR, { recursive: true });
router.use(requireAdmin);

const stamp = () => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
const safe = (n) => path.basename(String(n)).replace(/[^\w.\-]/g, '');

// Genera el volcado SQL completo (estructura + datos) sin depender de mysqldump
async function generarDump() {
  const [tablas] = await pool.query('SHOW FULL TABLES WHERE Table_type="BASE TABLE"');
  const key = Object.keys(tablas[0])[0];
  let sql = `-- Copia de seguridad ${dbName}\n-- Fecha: ${new Date().toISOString()}\nSET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS=0;\n\n`;
  for (const t of tablas) {
    const name = t[key];
    const [[c]] = await pool.query(`SHOW CREATE TABLE \`${name}\``);
    sql += `DROP TABLE IF EXISTS \`${name}\`;\n${c['Create Table']};\n\n`;
    const [rows] = await pool.query(`SELECT * FROM \`${name}\``);
    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200);
      const cols = Object.keys(chunk[0]).map(k => `\`${k}\``).join(',');
      const vals = chunk.map(r => '(' + Object.values(r).map(v => pool.escape(v)).join(',') + ')').join(',\n');
      sql += `INSERT INTO \`${name}\` (${cols}) VALUES\n${vals};\n`;
    }
    sql += '\n';
  }
  return sql + 'SET FOREIGN_KEY_CHECKS=1;\n';
}

async function ejecutarSQL(sql) {
  const conn = await mysql.createConnection({ ...base, database: dbName, multipleStatements: true, charset: 'utf8mb4' });
  try { await conn.query(sql); } finally { await conn.end(); }
}

async function guardar(tipo, usuario, prefijo = 'backup') {
  const archivo = `${prefijo}_${dbName}_${stamp()}.sql`;
  const sql = await generarDump();
  fs.writeFileSync(path.join(DIR, archivo), sql, 'utf8');
  const tamano = fs.statSync(path.join(DIR, archivo)).size;
  await pool.query('INSERT INTO backups_log (archivo,tamano,tipo,usuario) VALUES (?,?,?,?)', [archivo, tamano, tipo, usuario]);
  return { archivo, tamano };
}

router.get('/', async (_, res, next) => {
  try {
    const [rows] = await pool.query('SELECT * FROM backups_log ORDER BY id DESC LIMIT 100');
    res.json(rows.filter(r => fs.existsSync(path.join(DIR, r.archivo))));
  } catch (e) { next(e); }
});

router.post('/crear', async (req, res, next) => {
  try { res.json(await guardar('manual', req.user.usuario)); } catch (e) { next(e); }
});

router.get('/descargar/:archivo', (req, res) => {
  const f = path.join(DIR, safe(req.params.archivo));
  if (!fs.existsSync(f)) return res.status(404).json({ error: 'Archivo no encontrado' });
  res.type('text/plain').send(fs.readFileSync(f, 'utf8'));
});

router.delete('/:archivo', async (req, res, next) => {
  try {
    const a = safe(req.params.archivo);
    fs.rmSync(path.join(DIR, a), { force: true });
    await pool.query('DELETE FROM backups_log WHERE archivo=?', [a]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

// Restaurar desde un respaldo del servidor ({archivo}) o desde un archivo .sql enviado por la app ({sql})
router.post('/restaurar', async (req, res, next) => {
  try {
    let sql = req.body.sql;
    if (!sql && req.body.archivo) {
      const f = path.join(DIR, safe(req.body.archivo));
      if (!fs.existsSync(f)) return res.status(404).json({ error: 'Archivo no encontrado' });
      sql = fs.readFileSync(f, 'utf8');
    }
    if (!sql || !/CREATE TABLE/i.test(sql)) return res.status(400).json({ error: 'El archivo no es una copia de seguridad válida' });
    const seguridad = await guardar('restauracion', req.user.usuario, 'pre-restauracion'); // red de seguridad
    await ejecutarSQL(sql);
    await require('../migrate').asegurarEsquema(); // respaldos antiguos: agrega lo nuevo (rol Cliente)
    res.json({ ok: true, respaldoPrevio: seguridad.archivo });
  } catch (e) { next(e); }
});

// Resetear para una empresa nueva: borra datos operativos; conserva estructura y usuario administrador
router.post('/reset', async (req, res, next) => {
  try {
    const { confirmacion, password, mantenerCatalogo, mantenerUsuarios } = req.body || {};
    if (confirmacion !== 'RESETEAR') return res.status(400).json({ error: 'Escriba RESETEAR para confirmar' });
    const [[u]] = await pool.query('SELECT password_hash FROM usuarios WHERE id=?', [req.user.id]);
    if (!u || !(await bcrypt.compare(password || '', u.password_hash)))
      return res.status(401).json({ error: 'Contraseña incorrecta' });

    const seguridad = await guardar('reset', req.user.usuario, 'pre-reset');
    const tablas = ['pedido_historial', 'pedido_detalle', 'pedidos', 'gastos', 'clientes'];
    if (!mantenerCatalogo) tablas.push('promociones', 'productos', 'categorias', 'zonas', 'repartidores');
    const conn = await pool.getConnection();
    try {
      await conn.query('SET FOREIGN_KEY_CHECKS=0');
      for (const t of tablas) await conn.query(`TRUNCATE TABLE \`${t}\``);
      if (!mantenerUsuarios) await conn.query('DELETE FROM usuarios WHERE id<>?', [req.user.id]);
      await conn.query(`UPDATE empresa SET razon_social='Nueva Empresa', nombre_comercial='Nuevo Delivery', ruc=NULL,
        direccion=NULL, telefono=NULL, email=NULL, web=NULL, logo=NULL WHERE id=1`);
      await conn.query('SET FOREIGN_KEY_CHECKS=1');
    } finally { conn.release(); }
    res.json({ ok: true, respaldoPrevio: seguridad.archivo });
  } catch (e) { next(e); }
});

module.exports = router;
