-- Esquema de la base de datos de la Mesa de ayuda de TI · Logística Pacífico S.A.S. (SQLite)
-- Fechas en hora de Colombia, formato 'AAAA-MM-DD HH:MM'.
-- Seguridad: no existe ninguna columna para contraseñas o claves de usuarios.

CREATE TABLE IF NOT EXISTS tecnicos (
  id             INTEGER PRIMARY KEY,
  nombre         TEXT NOT NULL,
  correo         TEXT NOT NULL UNIQUE,
  especialidades TEXT NOT NULL,                -- categorías separadas por |  (ej. hardware|red)
  activo         INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS base_conocimiento (
  id             INTEGER PRIMARY KEY,
  titulo         TEXT NOT NULL,
  categoria      TEXT NOT NULL CHECK (categoria IN ('hardware','software','red','accesos','otro')),
  palabras_clave TEXT NOT NULL,
  pasos          TEXT NOT NULL,
  activa         INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS tickets (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  radicado                TEXT NOT NULL UNIQUE,                       -- TI-0001
  fecha_creacion          TEXT NOT NULL,
  solicitante             TEXT NOT NULL CHECK (length(solicitante) BETWEEN 3 AND 100),
  correo_solicitante      TEXT,
  area                    TEXT NOT NULL,
  descripcion             TEXT NOT NULL CHECK (length(descripcion) BETWEEN 10 AND 2000),
  canal                   TEXT NOT NULL CHECK (canal IN ('formulario','correo','claude','semilla')),
  categoria               TEXT CHECK (categoria IN ('hardware','software','red','accesos','otro')),
  prioridad               TEXT CHECK (prioridad IN ('alta','media','baja')),
  estado                  TEXT NOT NULL DEFAULT 'abierto' CHECK (estado IN ('abierto','en curso','cerrado')),
  tecnico_id              INTEGER REFERENCES tecnicos(id),
  requiere_humano         INTEGER NOT NULL DEFAULT 0,                 -- escalado por el agente
  motivo_escalamiento     TEXT,
  kb_id                   INTEGER REFERENCES base_conocimiento(id),
  resuelto_con_kb         INTEGER NOT NULL DEFAULT 0,
  fecha_limite            TEXT,                                       -- creación + SLA (4 / 24 / 72 h)
  fecha_primera_respuesta TEXT,
  fecha_cierre            TEXT,
  alerta_enviada_en       TEXT
);
CREATE INDEX IF NOT EXISTS ix_tickets_estado ON tickets (estado, prioridad);

CREATE TABLE IF NOT EXISTS historial_ticket (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id       INTEGER NOT NULL REFERENCES tickets(id),
  fecha           TEXT NOT NULL,
  estado_anterior TEXT,
  estado_nuevo    TEXT NOT NULL,
  nota            TEXT NOT NULL,
  autor           TEXT NOT NULL      -- sistema, agente, personal TI (Claude Desktop) o nombre del técnico
);

CREATE TABLE IF NOT EXISTS bitacora_agente (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id        INTEGER REFERENCES tickets(id),
  fecha            TEXT NOT NULL,
  entrada          TEXT NOT NULL,     -- texto que analizó el agente
  salida_agente    TEXT,              -- JSON crudo del modelo
  decision_final   TEXT NOT NULL,     -- JSON después de las reglas de seguridad
  reglas_aplicadas TEXT NOT NULL,     -- lista separada por comas
  escalado         INTEGER NOT NULL,
  motivo           TEXT,
  modelo           TEXT
);
