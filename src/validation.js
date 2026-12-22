export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseId(value) {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new ApiError(400, 'Идентификатор должен быть положительным целым числом');
  }
  return Number(value);
}

export const positiveInt = value => Number.isSafeInteger(value) && value > 0;
export const name = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 150;

export function phone(value) {
  if (typeof value !== 'string' || !/^\+?[\d ()-]+$/.test(value)) return false;
  const digits = value.replace(/\D/g, '');
  return digits.length >= 5 && digits.length <= 15;
}

export function timestamp(value) {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!match || !Number.isFinite(Date.parse(value))) return false;
  // Date.parse сам переносит, например, 30 февраля на март.
  const day = new Date(value.slice(0, 10) + 'T00:00:00Z');
  return day.toISOString().slice(0, 10) === value.slice(0, 10)
    && new Date(value).toISOString().length === 24;
}

export function validateBody(body, fields, defaults, partial) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length) {
    throw new ApiError(400, 'Ожидается непустой JSON-объект');
  }
  const result = partial ? {} : { ...defaults };
  for (const [key, raw] of Object.entries(body)) {
    if (!Object.hasOwn(fields, key)) throw new ApiError(400, 'Неизвестное поле ' + key);
    const value = typeof raw === 'string' ? raw.trim() : raw;
    if (!fields[key](value)) throw new ApiError(400, 'Недопустимое значение поля ' + key);
    result[key] = value;
  }
  if (!partial) {
    for (const key of Object.keys(fields)) {
      if (!Object.hasOwn(result, key)) throw new ApiError(400, 'Отсутствует поле ' + key);
    }
  }
  return result;
}
