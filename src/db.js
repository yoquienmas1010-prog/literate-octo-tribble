require('dotenv').config();
const mysql = require('mysql2/promise');

const base = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  port: Number(process.env.DB_PORT || 3306),
  ssl: { rejectUnauthorized: false },
};

const pool = mysql.createPool({
  ...base,
  database: process.env.DB_NAME || 'apps_delivery',
  waitForConnections: true,
  connectionLimit: 10,
  decimalNumbers: true,
  dateStrings: true,
  charset: 'utf8mb4',
});

const NOMBRE = (a = 'p') => `${a}.nombre`;

module.exports = { NOMBRE, pool, base, dbName: process.env.DB_NAME || 'apps_delivery' };
