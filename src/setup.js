// Crea la base apps_delivery, las tablas y datos iniciales (con datos demo para el dashboard)
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const { base, dbName } = require('./db');
const { sembrarDemo } = require('./demo');

const DEMO = !process.argv.includes('--sin-demo');

const crypto = require('crypto');

(async () => {
  const conn = await mysql.createConnection({ ...base, multipleStatements: true, charset: 'utf8mb4' });
  console.log('› Creando base de datos y tablas...');
  await conn.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  await conn.query(`USE \`${dbName}\``);

  // Migraciones para bases creadas con versiones anteriores
  const addCol = async (tabla, col, def) => {
    const [r] = await conn.query('SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND COLUMN_NAME=?', [dbName, tabla, col]);
    if (!r.length) { await conn.query(`ALTER TABLE \`${tabla}\` ADD COLUMN \`${col}\` ${def}`); console.log(`  + ${tabla}.${col}`); }
  };

  await addCol('usuarios', 'repartidor_id', 'INT NULL');
  await addCol('usuarios', 'cliente_id', 'INT NULL');
  await addCol('empresa', 'url_publica', 'VARCHAR(200) NULL');
  await addCol('pedidos', 'token_seguimiento', 'VARCHAR(40) NULL');
  // Enlace de seguimiento para pedidos que aún no lo tienen
  const tokens = async () => {
    const [sin] = await conn.query('SELECT id FROM pedidos WHERE token_seguimiento IS NULL');
    for (const x of sin) await conn.query('UPDATE pedidos SET token_seguimiento=? WHERE id=?', [crypto.randomBytes(12).toString('hex'), x.id]);
    if (sin.length) console.log(`  + ${sin.length} enlaces de seguimiento`);
  };
  await tokens();

  const [[{ n }]] = await conn.query('SELECT COUNT(*) n FROM roles');
  if (n > 0) {
    const [[{ c }]] = await conn.query("SELECT COUNT(*) c FROM roles WHERE nombre='Cliente'");
    if (!c) { await conn.query("INSERT INTO roles (nombre,descripcion) VALUES ('Cliente','Cliente que se registra y hace pedidos desde la app')"); console.log('  + rol Cliente'); }
    console.log('✔ La base ya tenía datos. No se vuelve a sembrar.'); return conn.end();
  }

  console.log('› Insertando datos iniciales...');
  await conn.query(`INSERT INTO roles (nombre,descripcion) VALUES
    ('Administrador','Acceso total'),('Despachador','Pedidos, despacho y clientes'),('Cajero','Pedidos y cobros'),('Repartidor','Entregas asignadas'),('Cliente','Cliente que se registra y hace pedidos desde la app')`);
  const hash = await bcrypt.hash('admin123', 10);
  await conn.query(`INSERT INTO usuarios (nombre,usuario,password_hash,email,rol_id) VALUES ('Administrador','admin',?, 'admin@deliveryexpress.com',1)`, [hash]);
  await conn.query(`INSERT INTO empresa (id,razon_social,nombre_comercial,ruc,direccion,telefono,email) VALUES
    (1,'Delivery Express S.A.C.','Delivery Express','20123456789','Av. Principal 456, Lima','(01) 555-4567','pedidos@deliveryexpress.com')`);

  if (!DEMO) { console.log('✔ Listo (sin datos demo). Usuario: admin / admin123'); return conn.end(); }
  console.log('› Generando datos demo (30 días de pedidos)...');
  await sembrarDemo(conn);
  await tokens();
  console.log('✔ Listo. Usuario: admin  |  Contraseña: admin123');
  await conn.end();
})().catch(e => { console.error('✖ Error:', e.message); process.exit(1); });
