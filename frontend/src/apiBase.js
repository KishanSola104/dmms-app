import axios from 'axios';

const apiUrl = import.meta.env.VITE_API_URL || '';

// Only when the backend is on another address (e.g. Render)
if (/^https?:\/\//.test(apiUrl)) {
  const origin = new URL(apiUrl).origin;
  const toBackend = (url) =>
    typeof url === 'string' && /^\/(api|uploads)\//.test(url) ? origin + url : url;

  const originalFetch = window.fetch.bind(window);
  window.fetch = (input, init) => originalFetch(toBackend(input), init);

  axios.interceptors.request.use((config) => {
    config.url = toBackend(config.url);
    return config;
  });
}