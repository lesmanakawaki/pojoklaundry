export interface D1Meta {
  changes?: number;
  last_row_id?: number;
}

export interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: D1Meta;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<{ success: boolean; meta: D1Meta }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<Array<D1Result<T>>>;
  exec(query: string): Promise<{ count: number; duration: number }>;
}

export interface Env {
  DB?: D1Database;
  BUCKET?: {
    put(key: string, value: ArrayBuffer | ArrayBufferView | ReadableStream | string, options?: {
      httpMetadata?: { contentType?: string; cacheControl?: string };
      customMetadata?: Record<string, string>;
    }): Promise<unknown>;
    get(key: string): Promise<{
      body: ReadableStream;
      httpEtag: string;
      writeHttpMetadata(headers: Headers): void;
    } | null>;
    delete(key: string): Promise<void>;
  };
  SESSION_SECRET?: string;
  ASSETS?: {
    fetch(input: Request | string): Promise<Response>;
  };
}

export interface PagesContext {
  request: Request;
  env: Env;
  params: {
    path?: string[] | string;
  };
}

export interface AuthUser {
  id: number;
  username: string;
  full_name: string;
  role: 'admin' | 'kasir';
  is_active: number;
}

export function jsonResponse(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...(extraHeaders || {}),
  });
  return new Response(JSON.stringify(data), { status, headers });
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
