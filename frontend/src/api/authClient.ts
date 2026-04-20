import axios from 'axios';

const base = axios.create({ baseURL: `${import.meta.env.VITE_API_URL}/api/auth` });

export async function login(email: string, password: string) {
  const res = await base.post<{ access_token: string }>('/login', { email, password });
  return res.data;
}

export async function register(name: string, email: string, password: string) {
  const res = await base.post<{ id: number; name: string; email: string }>(
    '/register',
    { name, email, password }
  );
  return res.data;
}
