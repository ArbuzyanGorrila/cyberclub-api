import { DatabaseSync } from 'node:sqlite';

export function openDatabase(filename) {
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS clients (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL CHECK (length(trim(name)) > 0),
      phone TEXT NOT NULL CHECK (length(trim(phone)) > 0),
      deleted_at TEXT
    ) STRICT;

    CREATE TABLE IF NOT EXISTS computers (
      id INTEGER PRIMARY KEY,
      number INTEGER NOT NULL CHECK (number > 0),
      status TEXT NOT NULL DEFAULT 'free' CHECK (status IN ('free', 'занят')),
      deleted_at TEXT
    ) STRICT;

    CREATE UNIQUE INDEX IF NOT EXISTS unique_computer_number
      ON computers(number) WHERE deleted_at IS NULL;

    CREATE TABLE IF NOT EXISTS tariffs (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL CHECK (length(trim(name)) > 0),
      price_per_hour REAL NOT NULL CHECK (price_per_hour > 0),
      deleted_at TEXT
    ) STRICT;

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY,
      client INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
      computer INTEGER NOT NULL REFERENCES computers(id) ON DELETE RESTRICT,
      tariff INTEGER NOT NULL REFERENCES tariffs(id) ON DELETE RESTRICT,
      start_time TEXT NOT NULL,
      end_time TEXT CHECK (end_time IS NULL OR end_time > start_time),
      deleted_at TEXT
    ) STRICT;

    CREATE UNIQUE INDEX IF NOT EXISTS one_open_session
      ON sessions(computer) WHERE end_time IS NULL AND deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS computer_schedule
      ON sessions(computer, start_time, end_time) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS client_sessions ON sessions(client);
    CREATE INDEX IF NOT EXISTS tariff_sessions ON sessions(tariff);
  `);
  return db;
}

// Проверки и связанные записи выполняются в одной синхронной транзакции.
export function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
