import express from 'express';
import { ApiError } from './validation.js';
import { clientsController } from './controllers/clients.js';
import { computersController } from './controllers/computers.js';
import { tariffsController } from './controllers/tariffs.js';
import { sessionsController } from './controllers/sessions.js';

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  const controllers = {
    clients: clientsController,
    computers: computersController,
    tariffs: tariffsController,
    sessions: sessionsController
  };
  const endpoints = Object.keys(controllers).map(name => '/api/' + name);
  app.get(['/', '/api'], (req, res) => res.json({ name: 'Cyberclub API', endpoints }));
  for (const [name, controller] of Object.entries(controllers)) {
    app.use('/api/' + name, controller(db));
  }

  app.use((req, res) => res.status(404).json({ error: 'Маршрут не найден' }));
  app.use((err, req, res, next) => {
    if (err instanceof ApiError) return res.status(err.status).json({ error: err.message });
    if (err.status >= 400 && err.status < 500) {
      return res.status(err.status).json({ error: 'Некорректный запрос или формат JSON' });
    }
    console.error(err);
    res.status(500).json({ error: 'Внутренняя ошибка сервера' });
  });
  return app;
}
