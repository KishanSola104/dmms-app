import axios from 'axios';

const UNAVAILABLE_MESSAGE = 'DMMS is temporarily unavailable. Please wait while the system reconnects.';

const api = axios.create({
 baseURL: import.meta.env.VITE_API_URL || '/api',
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Request interceptor to attach school and user auth tokens
api.interceptors.request.use(
  (config) => {
    const userToken = localStorage.getItem('dmms_user_token');
    const schoolToken = localStorage.getItem('dmms_school_token');

    if (userToken) {
      config.headers['Authorization'] = `Bearer ${userToken}`;
    }
    if (schoolToken) {
      config.headers['x-school-token'] = schoolToken;
    }

    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor to format errors safely and signal connection failures
api.interceptors.response.use(
  (response) => {
    window.dispatchEvent(new Event('dmms:backend-online'));
    return response.data;
  },
  (error) => {
    const status = error.response?.status || null;
    const isNetworkError = !error.response;
    const rawServerMessage = error.response?.data?.message;
    const isGatewayUnavailable = status === 502 || status === 503 || status === 504;
    const isBackendUnavailable = isNetworkError || (isGatewayUnavailable && !rawServerMessage);

    if (isBackendUnavailable) {
      window.dispatchEvent(
        new CustomEvent('dmms:backend-unavailable', {
          detail: { message: UNAVAILABLE_MESSAGE, status }
        })
      );
    }

    const message = isBackendUnavailable
      ? UNAVAILABLE_MESSAGE
      : rawServerMessage || 'Unable to complete the request. Please try again.';

    const formattedError = new Error(message);
    formattedError.status = status;
    formattedError.code = error.response?.data?.code || null;
    formattedError.field = error.response?.data?.field || null;
    formattedError.fieldErrors = error.response?.data?.fieldErrors || null;
    formattedError.retryAfterSeconds = error.response?.data?.retryAfterSeconds || null;
    formattedError.suggestion = error.response?.data?.suggestion || null;
    formattedError.suggestedDomain = error.response?.data?.suggestedDomain || null;
    formattedError.isTypo = Boolean(error.response?.data?.isTypo);
    formattedError.isNetworkError = isNetworkError;
    formattedError.isBackendUnavailable = isBackendUnavailable;
    formattedError.isProxyOrGatewayError = Boolean(
      error.response &&
        error.response.status >= 500 &&
        (!error.response.data || typeof error.response.data !== 'object')
    );
    return Promise.reject(formattedError);
  }
);

export { UNAVAILABLE_MESSAGE };
export default api;
