// Datos de demostración: catálogo, zonas, repartidores, clientes y 30 días de pedidos
const r = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
const pick = (arr) => arr[r(0, arr.length - 1)];
const pad = (n) => String(n).padStart(2, '0');
const dt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(r(0, 59))}`;

async function sembrarDemo(conn) {
  const cats = [['Hamburguesas', '#F97316', 'fast-food'], ['Pizzas', '#EF4444', 'pizza'], ['Pollo a la brasa', '#F59E0B', 'restaurant'], ['Criollo', '#16A34A', 'nutrition'],
    ['Bebidas', '#3B82F6', 'beer'], ['Postres', '#EC4899', 'ice-cream']];
  for (const c of cats) await conn.query('INSERT INTO categorias (nombre,color,icono) VALUES (?,?,?)', c);
  const prods = [
    [1, 'Hamburguesa clásica', 18, 7, 12], [1, 'Hamburguesa doble queso', 25, 10, 14], [1, 'Hamburguesa BBQ', 27, 11, 14], [1, 'Hamburguesa pollo crispy', 22, 8, 12],
    [2, 'Pizza personal pepperoni', 24, 9, 18], [2, 'Pizza familiar americana', 49, 19, 25], [2, 'Pizza familiar hawaiana', 52, 21, 25], [2, 'Pizza margarita', 32, 11, 20],
    [3, '1/4 pollo a la brasa', 17, 7, 20], [3, '1/2 pollo a la brasa', 32, 13, 22], [3, 'Pollo entero + papas', 64, 26, 25], [3, 'Mostrito (arroz chaufa + brasa)', 28, 11, 20],
    [4, 'Lomo saltado', 28, 11, 18], [4, 'Ají de gallina', 24, 9, 15], [4, 'Arroz con pollo', 22, 8, 15], [4, 'Tallarín saltado', 26, 10, 16],
    [5, 'Gaseosa personal', 5, 2, 1], [5, 'Gaseosa 1.5 L', 10, 5, 1], [5, 'Chicha morada 1 L', 12, 4, 2], [5, 'Limonada frozen', 9, 3, 5],
    [6, 'Cheesecake', 14, 5, 3], [6, 'Brownie con helado', 13, 5, 6], [6, 'Torta de chocolate', 12, 4, 2], [6, 'Helado artesanal', 8, 3, 2]];
  for (const p of prods) await conn.query('INSERT INTO productos (categoria_id,codigo,nombre,precio,costo,tiempo_prep_min,destacado) VALUES (?,?,?,?,?,?,?)', [p[0], 'PD' + (1000 + prods.indexOf(p)), p[1], p[2], p[3], p[4], r(0, 4) === 0 ? 1 : 0]);

  const zonas = [['Centro', 4, 20, '#F97316'], ['Miraflores', 6, 30, '#3B82F6'], ['San Isidro', 6, 30, '#8B5CF6'], ['Surco', 8, 40, '#16A34A'], ['La Molina', 10, 50, '#EC4899']];
  for (const z of zonas) await conn.query('INSERT INTO zonas (nombre,costo_envio,tiempo_min,color) VALUES (?,?,?,?)', z);
  const reps = [['Carlos Mendoza', '987 111 222', 'moto', 'ABC-123'], ['Luis Quispe', '987 333 444', 'moto', 'XYZ-456'], ['Miguel Ramos', '987 555 666', 'moto', 'LMN-789'],
    ['Andrea Torres', '987 777 888', 'bicicleta', null], ['Jorge Salas', '987 999 000', 'moto', 'QRS-321'], ['Pedro Vega', '987 123 456', 'auto', 'TUV-654']];
  for (const x of reps) await conn.query('INSERT INTO repartidores (nombre,telefono,vehiculo,placa,comision_fija) VALUES (?,?,?,?,2.5)', x);

  const nombres = ['María López', 'Juan Pérez', 'Ana Torres', 'Luis García', 'Rosa Díaz', 'Pedro Castillo', 'Carmen Ruiz', 'José Flores', 'Lucía Vargas', 'Diego Rojas', 'Sofía Mendoza', 'Andrés Soto',
    'Valeria Cruz', 'Marco Silva', 'Paola Herrera', 'Renzo Ortiz', 'Camila Paredes', 'Bruno Navarro', 'Daniela Chávez', 'Fabián Ponce', 'Gabriela Ríos', 'Héctor Luna', 'Isabel Campos', 'Kevin Aguilar'];
  const calles = ['Av. Larco', 'Jr. Lima', 'Calle Los Pinos', 'Av. Primavera', 'Jr. Cusco', 'Av. Arequipa', 'Calle Las Flores', 'Av. Javier Prado', 'Jr. Puno', 'Av. Benavides'];
  for (let i = 0; i < nombres.length; i++) {
    const created = new Date(); created.setDate(created.getDate() - r(0, 60));
    await conn.query('INSERT INTO clientes (nombre,telefono,direccion,referencia,zona_id,created_at) VALUES (?,?,?,?,?,?)',
      [nombres[i], '9' + r(10000000, 99999999), `${pick(calles)} ${r(100, 1999)}`, pick(['Frente al parque', 'Casa de rejas negras', 'Edificio azul, piso 3', 'Al costado de la farmacia', 'Portón verde']), r(1, 5), dt(created)]);
  }
  await conn.query(`INSERT INTO promociones (nombre,tipo,valor,min_compra,cupon,desde,hasta) VALUES
    ('Bienvenida 10%','porcentaje',10,30,'BIENVENIDO10',NULL,NULL),('Envío gratis fin de semana','envio_gratis',0,40,'ENVIOFREE',NULL,NULL),('S/ 5 de descuento','monto',5,35,'AHORRA5',NULL,NULL)`);
  const gcat = ['Operativo', 'Servicios', 'Planilla', 'Transporte', 'Mantenimiento'];
  for (let i = 0; i < 12; i++) { const d = new Date(); d.setDate(d.getDate() - r(0, 28));
    await conn.query('INSERT INTO gastos (concepto,categoria,monto,fecha) VALUES (?,?,?,?)', [pick(['Gas y combustible', 'Pago de luz', 'Empaques descartables', 'Mantenimiento de motos', 'Publicidad en redes', 'Insumos de cocina']), pick(gcat), r(40, 520), dt(d).slice(0, 10)]); }

  // 30 días de pedidos
  const canales = ['app', 'app', 'whatsapp', 'telefono', 'web', 'local'], metodos = ['efectivo', 'efectivo', 'yape_plin', 'yape_plin', 'tarjeta', 'transferencia'];
  const horas = [12, 13, 13, 14, 19, 19, 20, 20, 21, 21, 22, 18, 15, 17];
  const now = new Date(); let n = 0;
  for (let back = 30; back >= 0; back--) {
    const dia = new Date(now); dia.setDate(dia.getDate() - back);
    const finde = [0, 5, 6].includes(dia.getDay());
    const cant = back === 0 ? r(14, 22) : r(14, 26) + (finde ? 8 : 0);
    for (let k = 0; k < cant; k++) {
      const f = new Date(dia); f.setHours(pick(horas), r(0, 59));
      if (back === 0 && f > now) f.setHours(Math.max(8, now.getHours() - r(0, 4)), r(0, 59));
      const cli = r(1, nombres.length), zona = r(1, 5), tipo = r(0, 9) === 0 ? 'recojo' : 'delivery';
      const nl = r(1, 4); let subtotal = 0; const lineas = [];
      for (let j = 0; j < nl; j++) { const pi = r(0, prods.length - 1), p = prods[pi], c = r(1, 3); subtotal += p[2] * c; lineas.push([pi + 1, p[1], c, p[2], p[3]]); }
      const envio = tipo === 'recojo' ? 0 : subtotal >= 70 ? 0 : zonas[zona - 1][1];
      const desc = r(0, 9) === 0 ? 5 : 0;
      const total = subtotal - desc + envio;
      let estado = r(0, 24) === 0 ? 'cancelado' : 'entregado';
      if (back === 0 && f > new Date(now.getTime() - 90 * 60000)) estado = pick(['pendiente', 'confirmado', 'preparando', 'listo', 'en_camino', 'en_camino', 'entregado']);
      const rep = tipo === 'delivery' && !['pendiente', 'confirmado', 'cancelado'].includes(estado) ? r(1, 6) : null;
      const mins = r(18, 62); const fe = estado === 'entregado' ? new Date(f.getTime() + mins * 60000) : null;
      const [ins] = await conn.query(`INSERT INTO pedidos (numero,cliente_id,cliente_nombre,telefono,direccion,zona_id,repartidor_id,canal,tipo,estado,subtotal,descuento,envio,total,metodo_pago,pagado,cupon,calificacion,motivo_cancelacion,fecha,fecha_entrega)
        VALUES ('',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [cli, nombres[cli - 1], '9' + r(10000000, 99999999), `${pick(calles)} ${r(100, 1999)}`, tipo === 'delivery' ? zona : null, rep, pick(canales), tipo, estado, subtotal, desc, envio, total, pick(metodos),
         estado === 'entregado' ? 1 : 0, desc ? 'AHORRA5' : null, estado === 'entregado' && r(0, 2) > 0 ? r(3, 5) : null, estado === 'cancelado' ? pick(['Cliente se arrepintió', 'Dirección fuera de zona', 'Sin stock de insumos']) : null, dt(f), fe ? dt(fe) : null]);
      n++;
      await conn.query('UPDATE pedidos SET numero=? WHERE id=?', ['PD-' + String(ins.insertId).padStart(5, '0'), ins.insertId]);
      for (const l of lineas) await conn.query('INSERT INTO pedido_detalle (pedido_id,producto_id,nombre,cantidad,precio,costo) VALUES (?,?,?,?,?,?)', [ins.insertId, ...l]);
      await conn.query('INSERT INTO pedido_historial (pedido_id,estado,usuario,fecha) VALUES (?,?,?,?)', [ins.insertId, estado, 'admin', dt(f)]);
    }
  }
  // Repartidores con pedidos en camino hoy quedan ocupados
  await conn.query(`UPDATE repartidores SET estado='ocupado' WHERE id IN (SELECT repartidor_id FROM pedidos WHERE estado='en_camino' AND repartidor_id IS NOT NULL)`);
  await conn.query(`UPDATE repartidores SET estado='descanso' WHERE id=6 AND estado<>'ocupado'`);
  console.log(`  ${n} pedidos de demostración creados`);
}
module.exports = { sembrarDemo };
