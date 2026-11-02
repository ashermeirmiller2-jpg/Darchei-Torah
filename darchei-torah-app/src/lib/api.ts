const productionApiUrl = 'https://darchei-torah.onrender.com';

export const apiBaseUrl = (process.env.EXPO_PUBLIC_API_URL || productionApiUrl).replace(/\/$/, '');
export const apiUrl = (path: string) => /^https?:\/\//i.test(path) ? path : `${apiBaseUrl}${path}`;