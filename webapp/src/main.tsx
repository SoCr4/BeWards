import { render } from 'preact';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { initI18n } from './lib/i18n';
import { registerBeWardsServiceWorker } from './lib/pwa';
import './tailwind.css';

// One-time migration of pre-rename storage keys.
try {
  const legacyKeys: string[] = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (key && (key.startsWith('nodewarden.') || key.startsWith('nodewarden:'))) legacyKeys.push(key);
  }
  for (const key of legacyKeys) {
    const nextKey = `bewards${key.slice('nodewarden'.length)}`;
    if (localStorage.getItem(nextKey) === null) {
      const value = localStorage.getItem(key);
      if (value !== null) localStorage.setItem(nextKey, value);
    }
    localStorage.removeItem(key);
  }
} catch {
  // Storage unavailable; app falls back to defaults.
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
});

const root = document.getElementById('root')!;
root.setAttribute('translate', 'no');

function renderApp(): void {
  render(
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>,
    root
  );
}

void initI18n().finally(() => {
  renderApp();
  registerBeWardsServiceWorker();
});
