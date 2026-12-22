import { resource } from '../resource.js';
import { ApiError, positiveInt } from '../validation.js';

export function computersController(db) {
  const duplicate = db.prepare(
    'SELECT 1 FROM computers WHERE number = ? AND id != ? AND deleted_at IS NULL'
  );
  const inSession = db.prepare(
    'SELECT 1 FROM sessions WHERE computer = ? AND end_time IS NULL AND deleted_at IS NULL'
  );

  return resource(db, {
    table: 'computers',
    reference: 'computer',
    fields: { number: positiveInt, status: value => ['free', 'занят'].includes(value) },
    defaults: { status: 'free' },
    beforeSave(next, current) {
      if (duplicate.get(next.number, current?.id ?? 0)) {
        throw new ApiError(409, 'Номер компьютера уже используется');
      }
      if (current && next.status === 'free' && inSession.get(current.id)) {
        throw new ApiError(409, 'Сначала завершите открытый сеанс');
      }
    }
  });
}
