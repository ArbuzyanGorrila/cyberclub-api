import { resource } from '../resource.js';
import { name } from '../validation.js';

export function tariffsController(db) {
  return resource(db, {
    table: 'tariffs',
    reference: 'tariff',
    fields: { name, price_per_hour: value => Number.isFinite(value) && value > 0 }
  });
}
