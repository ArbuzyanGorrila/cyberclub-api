import { resource } from '../resource.js';
import { ApiError, positiveInt, timestamp } from '../validation.js';

export function sessionsController(db) {
  const client = db.prepare('SELECT id FROM clients WHERE id = ? AND deleted_at IS NULL');
  const computer = db.prepare('SELECT status FROM computers WHERE id = ? AND deleted_at IS NULL');
  const tariff = db.prepare('SELECT id FROM tariffs WHERE id = ? AND deleted_at IS NULL');
  const changeStatus = db.prepare('UPDATE computers SET status = ? WHERE id = ?');

  // Соседние сеансы могут иметь общую границу. NULL означает открытый конец.
  const overlap = db.prepare(`
    SELECT 1 FROM sessions
    WHERE computer = ? AND id != ? AND deleted_at IS NULL
      AND (? IS NULL OR start_time < ?)
      AND (end_time IS NULL OR end_time > ?)
    LIMIT 1
  `);

  return resource(db, {
    table: 'sessions',
    fields: {
      client: positiveInt,
      computer: positiveInt,
      tariff: positiveInt,
      start_time: timestamp,
      end_time: value => value === null || timestamp(value)
    },
    defaults: { end_time: null },
    beforeSave(next, current) {
      next.start_time = new Date(next.start_time).toISOString();
      if (next.end_time !== null) {
        next.end_time = new Date(next.end_time).toISOString();
        if (next.end_time <= next.start_time) {
          throw new ApiError(400, 'Конец сеанса должен быть позже начала');
        }
      }
      const pc = computer.get(next.computer);
      if (!pc || !client.get(next.client) || !tariff.get(next.tariff)) {
        throw new ApiError(400, 'Клиент, компьютер или тариф не найден');
      }
      const sameOpen = current?.end_time === null && current.computer === next.computer;
      if (next.end_time === null && pc.status === 'занят' && !sameOpen) {
        throw new ApiError(409, 'Компьютер занят');
      }
      if (overlap.get(next.computer, current?.id ?? 0, next.end_time, next.end_time, next.start_time)) {
        throw new ApiError(409, 'Сеансы на одном компьютере не могут пересекаться');
      }
    },
    afterChange(previous, next) {
      if (previous?.end_time === null) changeStatus.run('free', previous.computer);
      if (next?.end_time === null) changeStatus.run('занят', next.computer);
    }
  });
}
