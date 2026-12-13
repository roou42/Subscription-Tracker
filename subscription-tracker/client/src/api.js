// Small fetch wrapper: adds the JWT, parses JSON, throws Error(message) on failure.
export const getToken = () => localStorage.getItem('token');

export async function api(path, { method = 'GET', body } = {}) {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Expired/invalid session: clear it and go back to the login screen
    if (res.status === 401 && token) {
      localStorage.clear();
      window.location.reload();
    }
    throw new Error(data.error || 'Request failed');
  }
  return data;
}
