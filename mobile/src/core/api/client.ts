// One axios instance for the whole app. The request interceptor adds the Bearer token and Accept-Language; the
// response interceptor turns a 401 into «session over» (flows §1). A 401 from the login itself is
// invalid_credentials and is left to the login screen.
import axios from 'axios';
import { API_BASE_URL, REQUEST_TIMEOUT_MS } from '../config';

let accessToken: string | null = null;
let language = 'es';
let onUnauthorized: () => void = () => undefined;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function setRequestLanguage(lang: string): void {
  language = lang;
}

export function setUnauthorizedHandler(handler: () => void): void {
  onUnauthorized = handler;
}

export const http = axios.create({
  baseURL: API_BASE_URL,
  timeout: REQUEST_TIMEOUT_MS,
  headers: { Accept: 'application/json' },
});

http.interceptors.request.use((config) => {
  config.headers.set('Accept-Language', language);
  if (accessToken) config.headers.set('Authorization', `Bearer ${accessToken}`);
  return config;
});

http.interceptors.response.use(undefined, (error: unknown) => {
  if (axios.isAxiosError(error) && error.response?.status === 401 && !error.config?.url?.endsWith('/auth/login')) {
    onUnauthorized();
  }
  return Promise.reject(error);
});
