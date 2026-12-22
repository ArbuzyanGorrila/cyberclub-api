import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createApp } from './app.js';
import { openDatabase } from './database.js';

const filename = resolve(process.env.DB_FILE || 'data/cyberclub.sqlite');
mkdirSync(dirname(filename), { recursive: true });
const db = openDatabase(filename);
const port = Number(process.env.PORT || 3000);
const server = createApp(db).listen(port, '127.0.0.1', () => {
  console.log('Cyberclub API  http://127.0.0.1:' + server.address().port + '/api');
});

function shutdown() {
  server.close(() => db.close());
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
