-- Base de datos del sistema de Delivery
CREATE DATABASE IF NOT EXISTS apps_delivery CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE apps_delivery;
SET FOREIGN_KEY_CHECKS=0;

CREATE TABLE IF NOT EXISTS roles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(50) NOT NULL UNIQUE,
  descripcion VARCHAR(150)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS usuarios (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL,
  usuario VARCHAR(50) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  email VARCHAR(120),
  rol_id INT NOT NULL,
  repartidor_id INT NULL,
  cliente_id INT NULL,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  ultimo_acceso DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (rol_id) REFERENCES roles(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS empresa (
  id INT PRIMARY KEY DEFAULT 1,
  razon_social VARCHAR(160) NOT NULL DEFAULT 'Mi Delivery S.A.C.',
  nombre_comercial VARCHAR(120) NOT NULL DEFAULT 'Mi Delivery',
  ruc VARCHAR(20),
  direccion VARCHAR(200),
  telefono VARCHAR(30),
  email VARCHAR(120),
  web VARCHAR(120),
  logo LONGTEXT,
  moneda_codigo VARCHAR(5) NOT NULL DEFAULT 'PEN',
  moneda_simbolo VARCHAR(6) NOT NULL DEFAULT 'S/',
  simbolo_posicion ENUM('antes','despues') NOT NULL DEFAULT 'antes',
  decimales TINYINT NOT NULL DEFAULT 2,
  sep_decimal CHAR(1) NOT NULL DEFAULT '.',
  sep_miles CHAR(1) NOT NULL DEFAULT ',',
  impuesto_nombre VARCHAR(20) NOT NULL DEFAULT 'IGV',
  impuesto_porcentaje DECIMAL(5,2) NOT NULL DEFAULT 18.00,
  precios_incluyen_impuesto TINYINT(1) NOT NULL DEFAULT 1,
  propina_porcentaje DECIMAL(5,2) NOT NULL DEFAULT 0,
  zona_horaria VARCHAR(50) NOT NULL DEFAULT 'America/Lima',
  formato_fecha VARCHAR(20) NOT NULL DEFAULT 'DD/MM/YYYY',
  pie_ticket VARCHAR(250) DEFAULT '¡Gracias por tu pedido! Esperamos verte pronto.',
  costo_envio_base DECIMAL(10,2) NOT NULL DEFAULT 5.00,
  envio_gratis_desde DECIMAL(10,2) NOT NULL DEFAULT 0,
  pedido_minimo DECIMAL(10,2) NOT NULL DEFAULT 0,
  tiempo_entrega_min INT NOT NULL DEFAULT 35,
  horario_apertura VARCHAR(5) NOT NULL DEFAULT '09:00',
  horario_cierre VARCHAR(5) NOT NULL DEFAULT '23:00',
  url_publica VARCHAR(200) NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS categorias (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(80) NOT NULL,
  color VARCHAR(9) DEFAULT '#F97316',
  icono VARCHAR(40) DEFAULT 'restaurant',
  activo TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS productos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  categoria_id INT NULL,
  codigo VARCHAR(40),
  nombre VARCHAR(160) NOT NULL,
  descripcion VARCHAR(300),
  precio DECIMAL(12,2) NOT NULL DEFAULT 0,
  costo DECIMAL(12,2) NOT NULL DEFAULT 0,
  tiempo_prep_min INT NOT NULL DEFAULT 15,
  destacado TINYINT(1) NOT NULL DEFAULT 0,
  imagen LONGTEXT NULL,
  disponible TINYINT(1) NOT NULL DEFAULT 1,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (categoria_id) REFERENCES categorias(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS zonas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL,
  costo_envio DECIMAL(10,2) NOT NULL DEFAULT 0,
  tiempo_min INT NOT NULL DEFAULT 30,
  color VARCHAR(9) DEFAULT '#3F7FBF',
  activo TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS clientes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(150) NOT NULL,
  telefono VARCHAR(30),
  email VARCHAR(120),
  documento VARCHAR(20),
  direccion VARCHAR(200),
  referencia VARCHAR(200),
  zona_id INT NULL,
  notas VARCHAR(250),
  activo TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (zona_id) REFERENCES zonas(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS repartidores (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL,
  telefono VARCHAR(30),
  documento VARCHAR(20),
  vehiculo ENUM('moto','bicicleta','auto','a_pie') NOT NULL DEFAULT 'moto',
  placa VARCHAR(15),
  estado ENUM('disponible','ocupado','descanso') NOT NULL DEFAULT 'disponible',
  comision_fija DECIMAL(10,2) NOT NULL DEFAULT 0,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS promociones (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL,
  tipo ENUM('porcentaje','monto','envio_gratis') NOT NULL DEFAULT 'porcentaje',
  valor DECIMAL(12,2) NOT NULL DEFAULT 0,
  min_compra DECIMAL(12,2) NOT NULL DEFAULT 0,
  desde DATE NULL,
  hasta DATE NULL,
  cupon VARCHAR(30) NULL,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS pedidos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  numero VARCHAR(20) NOT NULL,
  cliente_id INT NULL,
  cliente_nombre VARCHAR(150),
  telefono VARCHAR(30),
  direccion VARCHAR(200),
  referencia VARCHAR(200),
  zona_id INT NULL,
  repartidor_id INT NULL,
  usuario_id INT NULL,
  canal ENUM('app','whatsapp','telefono','web','local') NOT NULL DEFAULT 'telefono',
  tipo ENUM('delivery','recojo') NOT NULL DEFAULT 'delivery',
  estado ENUM('pendiente','confirmado','preparando','listo','en_camino','entregado','cancelado') NOT NULL DEFAULT 'pendiente',
  subtotal DECIMAL(12,2) NOT NULL DEFAULT 0,
  descuento DECIMAL(12,2) NOT NULL DEFAULT 0,
  envio DECIMAL(12,2) NOT NULL DEFAULT 0,
  total DECIMAL(12,2) NOT NULL DEFAULT 0,
  metodo_pago ENUM('efectivo','tarjeta','yape_plin','transferencia') NOT NULL DEFAULT 'efectivo',
  pagado TINYINT(1) NOT NULL DEFAULT 0,
  paga_con DECIMAL(12,2) NULL,
  cupon VARCHAR(30) NULL,
  nota VARCHAR(250),
  motivo_cancelacion VARCHAR(150) NULL,
  calificacion TINYINT NULL,
  fecha DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fecha_entrega DATETIME NULL,
  token_seguimiento VARCHAR(40) NULL,
  INDEX (fecha), INDEX (estado), INDEX (repartidor_id),
  FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE SET NULL,
  FOREIGN KEY (zona_id) REFERENCES zonas(id) ON DELETE SET NULL,
  FOREIGN KEY (repartidor_id) REFERENCES repartidores(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS pedido_detalle (
  id INT AUTO_INCREMENT PRIMARY KEY,
  pedido_id INT NOT NULL,
  producto_id INT NULL,
  nombre VARCHAR(160) NOT NULL,
  cantidad DECIMAL(12,2) NOT NULL,
  precio DECIMAL(12,2) NOT NULL,
  costo DECIMAL(12,2) NOT NULL DEFAULT 0,
  nota VARCHAR(150) NULL,
  FOREIGN KEY (pedido_id) REFERENCES pedidos(id) ON DELETE CASCADE,
  FOREIGN KEY (producto_id) REFERENCES productos(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS pedido_historial (
  id INT AUTO_INCREMENT PRIMARY KEY,
  pedido_id INT NOT NULL,
  estado VARCHAR(20) NOT NULL,
  usuario VARCHAR(60),
  fecha DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (pedido_id) REFERENCES pedidos(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS gastos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  concepto VARCHAR(160) NOT NULL,
  categoria VARCHAR(60),
  monto DECIMAL(12,2) NOT NULL,
  fecha DATE NOT NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS backups_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  archivo VARCHAR(200) NOT NULL,
  tamano BIGINT DEFAULT 0,
  tipo ENUM('manual','restauracion','reset') NOT NULL DEFAULT 'manual',
  usuario VARCHAR(60),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

SET FOREIGN_KEY_CHECKS=1;
