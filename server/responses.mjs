export class ApiError extends Error {
  constructor(message, status = 400, headers) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

export const send = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { 'cache-control': 'no-store', ...headers } });
