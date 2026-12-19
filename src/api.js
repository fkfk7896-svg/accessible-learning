const RAW_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';
export const API_BASE_URL = RAW_BASE_URL.replace(/\/+$/, '');
export const API_URL = `${API_BASE_URL}/api`;

const TOKEN_KEY = 'auth_token';
const USER_KEY = 'auth_user';
const ROLE_KEY = 'auth_role';

export function getStoredAuth() {
  try {
    const token = localStorage.getItem(TOKEN_KEY) || '';
    const rawUser = localStorage.getItem(USER_KEY);
    const role = localStorage.getItem(ROLE_KEY) || '';
    const user = rawUser ? JSON.parse(rawUser) : null;

    if (!token || !user) {
      return { token: '', user: null };
    }

    return {
      token,
      user: {
        ...user,
        role:
          (typeof user.role === 'string' && user.role) ||
          (typeof role === 'string' && role) ||
          'student'
      }
    };
  } catch {
    return { token: '', user: null };
  }
}

export function saveStoredAuth(token, user) {
  try {
    const safeRole =
      typeof user?.role === 'string' && user.role ? user.role : 'student';
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify({ ...user, role: safeRole }));
    localStorage.setItem(ROLE_KEY, safeRole);
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
}

export function clearStoredAuth() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(ROLE_KEY);
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
}

export function buildAuthHeaders(token, extraHeaders = {}) {
  const headers = { ...extraHeaders };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function fetchWithTimeout(url, options = {}, timeoutMs = 45000) {
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error(
        'Server took too long to respond (Render free tier may be waking up). Please try again.',
        { cause: err }
      );
    }
    throw new Error(
      `Cannot reach backend at ${API_BASE_URL}. Make sure the server is running and try again.`,
      { cause: err }
    );
  } finally {
    clearTimeout(timerId);
  }
}
