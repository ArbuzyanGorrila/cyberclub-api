import { Router } from 'express';
import { transaction } from './database.js';
import { ApiError, parseId, validateBody } from './validation.js';

// Таблица и имена колонок берутся только из конфигурации контроллеров.
// Все значения из HTTP-запросов передаются как параметры SQLite.
export function resource(db, {
  table, fields, defaults = {}, reference, beforeSave, afterChange
}) {
  const router = Router();
  const keys = Object.keys(fields);
  const columns = keys.join(', ');
  const visible = 'deleted_at IS NULL';
  const list = db.prepare(`SELECT id, ${columns} FROM ${table} WHERE ${visible} ORDER BY id`);
  const select = db.prepare(`SELECT id, ${columns} FROM ${table} WHERE id = ? AND ${visible}`);
  const insert = db.prepare(`INSERT INTO ${table} (${columns}) VALUES (${keys.map(() => '?').join(', ')})`);
  const update = db.prepare(`UPDATE ${table} SET ${keys.map(k => k + ' = ?').join(', ')} WHERE id = ?`);
  const remove = db.prepare(`UPDATE ${table} SET deleted_at = ? WHERE id = ?`);
  const inUse = reference && db.prepare(
    `SELECT 1 FROM sessions WHERE ${reference} = ? AND deleted_at IS NULL LIMIT 1`
  );

  function find(id) {
    const row = select.get(id);
    if (!row) throw new ApiError(404, 'Запись не найдена');
    return row;
  }

  function save(body, id) {
    return transaction(db, () => {
      const current = id === undefined ? null : find(id);
      const data = validateBody(body, fields, defaults, !!current);
      const next = { ...current, ...data };
      beforeSave?.(next, current);
      const values = keys.map(key => next[key]);
      if (current) update.run(...values, id);
      else id = insert.run(...values).lastInsertRowid;
      const saved = find(id);
      afterChange?.(current, saved);
      return saved;
    });
  }

  router.get('/', (req, res) => res.json(list.all()));
  router.get('/:id', (req, res) => res.json(find(parseId(req.params.id))));
  router.post('/', (req, res) => {
    const row = save(req.body);
    res.location(req.baseUrl + '/' + row.id).status(201).json(row);
  });
  router.patch('/:id', (req, res) => res.json(save(req.body, parseId(req.params.id))));
  router.delete('/:id', (req, res) => {
    const id = parseId(req.params.id);
    transaction(db, () => {
      const current = find(id);
      if (inUse?.get(id)) throw new ApiError(409, 'Запись используется в сеансе');
      remove.run(new Date().toISOString(), id);
      afterChange?.(current, null);
    });
    res.status(204).end();
  });

  return router;
}
