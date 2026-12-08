import { WeatherForecastClient } from './api-services';
import { apiBaseUrl } from './base';

export * from './api-services';

export const weatherForecastClient = new WeatherForecastClient(apiBaseUrl);
