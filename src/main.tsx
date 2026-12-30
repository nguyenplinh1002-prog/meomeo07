import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { initGameConfigs } from './data/gameConfigs.ts';
import './index.css';

initGameConfigs();

createRoot(document.getElementById('root')!).render(<App />);
