import request, { Response, Test } from 'supertest';
import { ENV, getBaseUrl, ServiceModule } from '../config/env';

/**
 * Real API Client powered by Supertest connecting directly to the live Dr.Mayday v1 server.
 * Zero Mocking: every call sends a real HTTP request and logs [API TRACE] for jest-html-reporters.
 */
export class RealApiClient {
  private readonly baseUrl: string;
  private readonly serviceName: ServiceModule;

  constructor(service: ServiceModule = 'DEFAULT') {
    this.serviceName = service;
    this.baseUrl = getBaseUrl(service);
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public resolveEndpoint(endpoint: string): string {
    if (this.baseUrl.endsWith('/api/v1')) {
      if (endpoint.startsWith('/api/v1/')) {
        return endpoint.slice('/api/v1'.length);
      }
      if (endpoint === '/api/v1') {
        return '';
      }
      if (endpoint.startsWith('/api/')) {
        return endpoint.slice('/api'.length);
      }
    }
    return endpoint;
  }

  private applyCommonHeaders(req: Test, token?: string, customHeaders?: Record<string, string>): Test {
    req.set('Accept', 'application/json');
    if (token !== undefined) {
      const authHeader = token.startsWith('Bearer ') || token === '' ? token : `Bearer ${token}`;
      if (authHeader !== '') {
        req.set('Authorization', authHeader);
      }
    }
    if (customHeaders) {
      for (const [key, value] of Object.entries(customHeaders)) {
        req.set(key, value);
      }
    }
    req.timeout({ response: ENV.API_TIMEOUT_MS, deadline: ENV.API_TIMEOUT_MS + 5000 });
    return req;
  }

  private logExchange(method: string, endpoint: string, payload: unknown, res: Response): void {
    if (!ENV.ENABLE_HTTP_TRACE) return;
    const summary = {
      service: this.serviceName,
      request: `${method.toUpperCase()} ${this.baseUrl}${endpoint}`,
      requestPayload: payload ?? null,
      httpStatus: res.status,
      responseBody: res.body,
    };
    console.info(`[API TRACE] ${JSON.stringify(summary)}`);
  }

  public async get(
    endpoint: string,
    options?: { token?: string; query?: Record<string, any>; headers?: Record<string, string> }
  ): Promise<Response> {
    const resolved = this.resolveEndpoint(endpoint);
    const req = request(this.baseUrl).get(resolved);
    this.applyCommonHeaders(req, options?.token, options?.headers);
    if (options?.query) {
      req.query(options.query);
    }
    const res = await req;
    this.logExchange('GET', resolved, options?.query, res);
    return res;
  }

  public async post(
    endpoint: string,
    body?: string | Record<string, any> | any[],
    options?: { token?: string; query?: Record<string, any>; headers?: Record<string, string> }
  ): Promise<Response> {
    const resolved = this.resolveEndpoint(endpoint);
    const req = request(this.baseUrl).post(resolved);
    if (typeof body === 'string') {
      req.set('Content-Type', 'application/json');
    }
    this.applyCommonHeaders(req, options?.token, options?.headers);
    if (options?.query) {
      req.query(options.query);
    }
    const res = body !== undefined ? await req.send(body) : await req.send({});
    this.logExchange('POST', resolved, body, res);
    return res;
  }

  public async put(
    endpoint: string,
    body?: string | Record<string, any> | any[],
    options?: { token?: string; query?: Record<string, any>; headers?: Record<string, string> }
  ): Promise<Response> {
    const resolved = this.resolveEndpoint(endpoint);
    const req = request(this.baseUrl).put(resolved);
    if (typeof body === 'string') {
      req.set('Content-Type', 'application/json');
    }
    this.applyCommonHeaders(req, options?.token, options?.headers);
    if (options?.query) {
      req.query(options.query);
    }
    const res = body !== undefined ? await req.send(body) : await req.send({});
    this.logExchange('PUT', resolved, body, res);
    return res;
  }

  public async patch(
    endpoint: string,
    body?: string | Record<string, any> | any[],
    options?: { token?: string; query?: Record<string, any>; headers?: Record<string, string> }
  ): Promise<Response> {
    const resolved = this.resolveEndpoint(endpoint);
    const req = request(this.baseUrl).patch(resolved);
    if (typeof body === 'string') {
      req.set('Content-Type', 'application/json');
    }
    this.applyCommonHeaders(req, options?.token, options?.headers);
    if (options?.query) {
      req.query(options.query);
    }
    const res = body !== undefined ? await req.send(body) : await req.send({});
    this.logExchange('PATCH', resolved, body, res);
    return res;
  }

  public async delete(
    endpoint: string,
    options?: { token?: string; query?: Record<string, any>; body?: Record<string, any>; headers?: Record<string, string> }
  ): Promise<Response> {
    const resolved = this.resolveEndpoint(endpoint);
    const req = request(this.baseUrl).delete(resolved);
    this.applyCommonHeaders(req, options?.token, options?.headers);
    if (options?.query) {
      req.query(options.query);
    }
    const res = options?.body ? await req.send(options.body) : await req;
    this.logExchange('DELETE', resolved, options?.body ?? options?.query, res);
    return res;
  }

  public async uploadFile(
    endpoint: string,
    fieldName: string,
    fileBuffer: Buffer,
    filename: string,
    fields?: Record<string, any>,
    options?: {
      method?: 'POST' | 'PUT';
      contentType?: string;
      token?: string;
      query?: Record<string, any>;
      headers?: Record<string, string>;
    }
  ): Promise<Response> {
    const resolved = this.resolveEndpoint(endpoint);
    const method = options?.method || 'POST';
    const agent = request(this.baseUrl);
    const req = method === 'PUT' ? agent.put(resolved) : agent.post(resolved);
    this.applyCommonHeaders(req, options?.token, options?.headers);
    if (options?.query) {
      req.query(options.query);
    }
    if (fields) {
      for (const [key, val] of Object.entries(fields)) {
        if (val !== undefined && val !== null) {
          req.field(key, String(val));
        }
      }
    }
    req.attach(fieldName, fileBuffer, {
      filename,
      contentType: options?.contentType || 'image/png',
    });
    const res = await req;
    this.logExchange(`${method} [MULTIPART]`, resolved, { filename, fieldName, fields }, res);
    return res;
  }

  public raw() {
    return request(this.baseUrl);
  }
}

export const apiClients = {
  auth: new RealApiClient('AUTH'),
  profile: new RealApiClient('PROFILE'),
  admin: new RealApiClient('ADMIN'),
  rbac: new RealApiClient('RBAC'),
  org: new RealApiClient('ORG'),
  triage: new RealApiClient('TRIAGE'),
  template: new RealApiClient('TEMPLATE'),
  medrec: new RealApiClient('MEDREC'),
  exam: new RealApiClient('EXAM'),
  lesion: new RealApiClient('LESION'),
  diary: new RealApiClient('DIARY'),
  clinical: new RealApiClient('CLINICAL'),
  prescriptionMedia: new RealApiClient('PRESCRIPTION_MEDIA'),
  catalog: new RealApiClient('CATALOG'),
};
