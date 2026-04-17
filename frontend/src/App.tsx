import { useState } from 'react';
import { RegisterPage } from './components/auth/RegisterPage';
import { LoginPage } from './components/auth/LoginPage';
import { LabPage } from './components/lab/LabPage';
import { useAuthStore } from './store/authStore';

type Page = 'login' | 'register';

export default function App() {
  const token = useAuthStore((s) => s.token);
  const [page, setPage] = useState<Page>('login');

  if (token) return <LabPage />;
  if (page === 'register') return <RegisterPage onGoLogin={() => setPage('login')} />;
  return <LoginPage onGoRegister={() => setPage('register')} />;
}
