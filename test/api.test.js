import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/database.js';

let db, server, base;

beforeEach(async () => {
  db = openDatabase(':memory:');
  server = createApp(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port + '/api';
});

afterEach(async () => {
  await new Promise(resolve => server.close(resolve));
  db.close();
});

async function request(method, path, status, data) {
  const response = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: typeof data === 'string' ? data : JSON.stringify(data)
  });
  const raw = await response.text();
  assert.equal(response.status, status, method + ' ' + path + ' → ' + response.status + ' ' + raw);
  if (status === 204) return assert.equal(raw, '');
  assert.match(response.headers.get('content-type'), /application\/json/);
  const result = JSON.parse(raw);
  if (status >= 400) assert.ok(result.error);
  if (status === 201) assert.equal(response.headers.get('location'), '/api' + path + '/' + result.id);
  return result;
}

const get = path => request('GET', path, 200);
const post = (path, body) => request('POST', path, 201, body);
const patch = (path, body) => request('PATCH', path, 200, body);
const remove = path => request('DELETE', path, 204);

const client = { name: 'Ирина', phone: '+7 900 000-00-01' };
const computer = { number: 7, status: 'free' };
const tariff = { name: 'Дневной', price_per_hour: 120.5 };
const start = '2026-03-10T10:00:00.000Z';
const end = '2026-03-10T11:00:00.000Z';
const session = { client: 1, computer: 1, tariff: 1, start_time: start, end_time: null };

async function seed() {
  await post('/clients', client);
  await post('/computers', computer);
  await post('/tariffs', tariff);
}

const cases = [
  ['clients', client, { name: 'Мария' }, [{ name: 7 }, { phone: 123 }, { phone: 'abc' }, { name: '   ' }]],
  ['computers', computer, { number: 8 }, [{ number: 0 }, { number: 1.5 }, { number: '3' }, { status: 'offline' }]],
  ['tariffs', tariff, { price_per_hour: 190 }, [{ price_per_hour: 0 }, { price_per_hour: -1 }, { price_per_hour: '10' }, { name: null }]],
  ['sessions', session, { end_time: end }, [{ client: '1' }, { computer: -1 }, { tariff: null }, { end_time: false }]]
];

for (const [table, body, changes, invalid] of cases) {
  const path = '/' + table;
  const item = path + '/1';

  test(table + ' — создание, список, выборка по ID и частичное обновление', async () => {
    if (table === 'sessions') await seed();
    assert.deepEqual(await get(path), []);
    const row = await post(path, body);
    assert.deepEqual(row, { id: 1, ...body });
    assert.deepEqual(await get(path), [row]);
    assert.deepEqual(await get(item), row);
    const updated = await patch(item, changes);
    assert.deepEqual(updated, { ...row, ...changes });
    assert.deepEqual(await get(item), updated);
  });

  test(table + ' — мягкое удаление скрывает запись и запрещает изменение', async () => {
    if (table === 'sessions') await seed();
    await post(path, body);
    await remove(item);
    assert.deepEqual(await get(path), []);
    await request('GET', item, 404);
    await request('PATCH', item, 404, changes);
    await request('DELETE', item, 404);
    assert.ok(db.prepare('SELECT deleted_at FROM ' + table + ' WHERE id=1').get().deleted_at);
  });

  test(table + ' — пустое тело, пропущенные и лишние поля', async () => {
    if (table === 'sessions') await seed();
    const incomplete = { ...body };
    delete incomplete[Object.keys(body)[0]];
    for (const bad of [undefined, {}, [], null, incomplete, { ...body, id: 99 }]) {
      await request('POST', path, 400, bad);
    }
    assert.deepEqual(await get(path), []);
    await post(path, body);
    for (const bad of [{}, [], { deleted_at: null }, { unknown: 5 }]) {
      await request('PATCH', item, 400, bad);
    }
  });

  test(table + ' — неверные типы и значения отклоняются без изменения данных', async () => {
    if (table === 'sessions') await seed();
    const original = await post(path, body);
    for (const bad of invalid) {
      await request('POST', path, 400, { ...body, ...bad });
      await request('PATCH', item, 400, bad);
    }
    assert.deepEqual(await get(path), [original]);
  });

  test(table + ' — некорректные и отсутствующие ID', async () => {
    for (const id of ['0', '-1', '1abc', '1.2', '99999999999999999999']) {
      await request('GET', path + '/' + id, 400);
    }
    for (const method of ['GET', 'PATCH', 'DELETE']) {
      await request(method, item, 404, method === 'PATCH' ? changes : undefined);
    }
  });
}

test('Список маршрутов, неизвестный путь и повреждённый JSON', async () => {
  assert.deepEqual((await get('')).endpoints, cases.map(([table]) => '/api/' + table));
  await request('GET', '/unknown', 404);
  await request('POST', '/clients', 400, '{"name":');
  await request('POST', '/clients', 413, { name: 'a'.repeat(33000) });
});

test('Номер компьютера уникален среди неудалённых, статус по умолчанию free', async () => {
  assert.equal((await post('/computers', { number: 7 })).status, 'free');
  await request('POST', '/computers', 409, computer);
  await post('/computers', { number: 8 });
  await request('PATCH', '/computers/2', 409, { number: 7 });
  await remove('/computers/1');
  assert.equal((await post('/computers', computer)).id, 3);
});

test('SQLite обеспечивает все три внешних ключа и запрещает физическое удаление', async () => {
  await seed();
  await post('/sessions', session);
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  for (const table of ['clients', 'computers', 'tariffs']) {
    assert.throws(() => db.exec('DELETE FROM ' + table + ' WHERE id=1'), /FOREIGN KEY/);
  }
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('Неизвестные и мягко удалённые ссылки отклоняются', async () => {
  await seed();
  await post('/sessions', session);
  for (const field of ['client', 'computer', 'tariff']) {
    await request('POST', '/sessions', 400, { ...session, [field]: 99 });
    await request('PATCH', '/sessions/1', 400, { [field]: 99 });
  }
  await remove('/sessions/1');
  for (const [path, body, field] of [
    ['/clients', client, 'client'], ['/computers', { number: 9 }, 'computer'], ['/tariffs', tariff, 'tariff']
  ]) {
    const row = await post(path, body);
    await remove(path + '/' + row.id);
    await request('POST', '/sessions', 400, { ...session, [field]: row.id });
  }
});

test('Связанные записи защищены до мягкого удаления завершённого сеанса', async () => {
  await seed();
  await post('/sessions', { ...session, end_time: end });
  const paths = ['/clients/1', '/computers/1', '/tariffs/1'];
  for (const path of paths) await request('DELETE', path, 409);
  await remove('/sessions/1');
  for (const path of paths) await remove(path);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('Открытие, перенос, завершение, повторное открытие и удаление меняют статус', async () => {
  await seed();
  await post('/computers', { number: 8 });
  const { end_time, ...open } = session;
  await post('/sessions', open);
  const statuses = async () => (await get('/computers')).map(pc => pc.status);
  assert.deepEqual(await statuses(), ['занят', 'free']);
  await request('PATCH', '/computers/1', 409, { status: 'free' });
  await patch('/sessions/1', { computer: 2 });
  assert.deepEqual(await statuses(), ['free', 'занят']);
  await patch('/sessions/1', { end_time: end });
  assert.deepEqual(await statuses(), ['free', 'free']);
  await patch('/sessions/1', { end_time: null });
  assert.deepEqual(await statuses(), ['free', 'занят']);
  await remove('/sessions/1');
  assert.deepEqual(await statuses(), ['free', 'free']);
});

test('Неудачный перенос на занятое место сохраняет исходный сеанс и статусы', async () => {
  await seed();
  await post('/computers', { number: 8, status: 'занят' });
  const row = await post('/sessions', session);
  await request('PATCH', '/sessions/1', 409, { computer: 2 });
  assert.deepEqual(await get('/sessions/1'), row);
  assert.deepEqual((await get('/computers')).map(pc => pc.status), ['занят', 'занят']);
});

test('Два одновременных запроса на одно место создают только один сеанс', async () => {
  await seed();
  const send = () => fetch(base + '/sessions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(session)
  });
  const responses = await Promise.all([send(), send()]);
  assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
  await Promise.all(responses.map(r => r.json()));
  assert.equal((await get('/sessions')).length, 1);
});

test('Невозможные даты и обратный порядок времени отклоняются, часовые пояса учитываются', async () => {
  await seed();
  for (const bad of ['2026-02-30T12:00Z', 'сегодня', '10:00', '2026-03-10T25:00Z', 123]) {
    await request('POST', '/sessions', 400, { ...session, start_time: bad });
  }
  const row = await post('/sessions', { ...session, start_time: '2026-03-10T13:00:00+03:00' });
  assert.equal(row.start_time, start);
  for (const time of [start, '2026-03-10T09:00:00Z']) {
    await request('PATCH', '/sessions/1', 400, { end_time: time });
  }
  assert.equal((await get('/computers/1')).status, 'занят');
});

test('Соседние сеансы допустимы, пересечения запрещены при создании и изменении', async () => {
  await seed();
  await post('/sessions', { ...session, end_time: end });
  await request('POST', '/sessions', 409, { ...session, start_time: '2026-03-10T10:30Z' });
  await post('/sessions', { ...session, start_time: end });
  await request('PATCH', '/sessions/1', 409, { end_time: '2026-03-10T11:30Z' });
  await remove('/sessions/1');
  assert.equal((await get('/computers/1')).status, 'занят');
});

test('После повторного открытия файла SQLite данные и метка удаления сохраняются', t => {
  const dir = mkdtempSync(join(tmpdir(), 'cyberclub-test-'));
  const filename = join(dir, 'test.sqlite');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const first = openDatabase(filename);
  try {
    first.prepare('INSERT INTO clients (name, phone) VALUES (?, ?)').run(client.name, client.phone);
    first.prepare('UPDATE clients SET deleted_at = ? WHERE id = 1').run(start);
  } finally {
    first.close();
  }
  const second = openDatabase(filename);
  try {
    const row = second.prepare('SELECT * FROM clients WHERE id = 1').get();
    assert.deepEqual({ ...row }, { id: 1, ...client, deleted_at: start });
    assert.equal(second.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  } finally {
    second.close();
  }
});
