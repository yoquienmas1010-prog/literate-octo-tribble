// Permisos finos por rol. Costos y utilidad solo los ve el administrador.
const VER_COSTOS = ['Administrador'];
const verCostos = (user) => VER_COSTOS.includes(user && user.rol);
module.exports = { verCostos };
