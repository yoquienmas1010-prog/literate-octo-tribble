require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { requireAuth, soloPersonal } = require('./auth');
const { asegurarEsquema } = require('./migrate');

const app = express();
// El repartidor solo puede operar sobre sus propios pedidos
const noRepartidor = (req, res, next) => (req.user.rol === 'Repartidor' ? res.status(403).json({ error: 'Sin permiso para este módulo' }) : next());
app.use(cors());
app.use(express.json({ limit: '200mb' }));

app.get('/api/ping', (_, res) => res.json({ ok: true }));
// Seguimiento público del pedido (sin login)
app.use('/api/seguimiento', require('./routes/seguimiento'));
app.get('/seguimiento/:token', (_, res) => res.sendFile(require('path').join(__dirname, 'seguimiento.html')));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/empresa', require('./routes/empresa'));
app.use('/api/dashboard', requireAuth, soloPersonal, noRepartidor, require('./routes/dashboard'));
app.use('/api/pedidos', requireAuth, soloPersonal, require('./routes/pedidos'));
app.use('/api/reportes', requireAuth, soloPersonal, noRepartidor, require('./routes/reportes'));
app.use('/api/catalogo', requireAuth, soloPersonal, noRepartidor, require('./routes/catalogo'));
app.use('/api/crud', requireAuth, soloPersonal, noRepartidor, require('./routes/crud'));
app.use('/api/usuarios', requireAuth, soloPersonal, require('./routes/usuarios'));
app.use('/api/backup', requireAuth, soloPersonal, require('./routes/backup'));
// Área del cliente (registro propio, catálogo, pedidos)
app.use('/api/cliente', requireAuth, require('./routes/cliente'));

// Sirve la versión web de la app (carpeta backend/public) desde el mismo servidor
const fs = require('fs');
const path = require('path');
const pub = path.join(__dirname, '..', 'public');
if (fs.existsSync(path.join(pub, 'index.html'))) {
  app.use(express.static(pub));
  app.get(/^\/(?!api).*/, (req, res) => res.sendFile(path.join(pub, 'index.html')));
}

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Error interno' });
});

const port = process.env.PORT || 4760;
asegurarEsquema().catch(e => console.error('Aviso: no se pudo verificar el esquema:', e.message)).finally(() =>
  app.listen(port, '0.0.0.0', () => console.log(`API Delivery lista en http://0.0.0.0:${port}`)));
