import { useCallback, useEffect, useState } from 'react';
import { weatherForecastClient, type WeatherForecast } from './api';
import './App.css';

function App() {
  const [forecasts, setForecasts] = useState<WeatherForecast[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadForecasts = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const data = await weatherForecastClient.get(signal);
      setForecasts(data);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setError(err instanceof Error ? err.message : '加载天气数据失败');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadForecasts(controller.signal);
    return () => controller.abort();
  }, [loadForecasts]);

  return (
    <main style={{ maxWidth: 720, margin: '2rem auto', padding: '0 1rem', fontFamily: 'system-ui, sans-serif' }}>
      <h1>FullStack Docker VM Template</h1>
      <p>.NET 10 WebAPI + React (Vite + pnpm + NSwag) + Nginx 同源部署示例</p>

      <button type="button" onClick={() => void loadForecasts()} disabled={loading}>
        {loading ? '加载中...' : '刷新天气预报'}
      </button>

      {error && <p style={{ color: 'crimson' }}>请求失败：{error}</p>}

      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '1rem' }}>
        <thead>
          <tr>
            <th style={{ textAlign: 'left', borderBottom: '1px solid #ddd', padding: '0.5rem' }}>日期</th>
            <th style={{ textAlign: 'left', borderBottom: '1px solid #ddd', padding: '0.5rem' }}>摄氏度 (°C)</th>
            <th style={{ textAlign: 'left', borderBottom: '1px solid #ddd', padding: '0.5rem' }}>华氏度 (°F)</th>
            <th style={{ textAlign: 'left', borderBottom: '1px solid #ddd', padding: '0.5rem' }}>天气概况</th>
          </tr>
        </thead>
        <tbody>
          {forecasts.map((item) => (
            <tr key={item.date}>
              <td style={{ borderBottom: '1px solid #eee', padding: '0.5rem' }}>{item.date}</td>
              <td style={{ borderBottom: '1px solid #eee', padding: '0.5rem' }}>{item.temperatureC}</td>
              <td style={{ borderBottom: '1px solid #eee', padding: '0.5rem' }}>{item.temperatureF}</td>
              <td style={{ borderBottom: '1px solid #eee', padding: '0.5rem' }}>{item.summary}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}

export default App;
