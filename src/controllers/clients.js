import { resource } from '../resource.js';
import { name, phone } from '../validation.js';

export function clientsController(db) {
  return resource(db, {
    table: 'clients',
    reference: 'client',
    fields: { name, phone }
  });
}
