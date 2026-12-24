import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import App from './App.jsx';
import { registerSW } from './push.js';

createRoot(document.getElementById('root')).render(<App />);
if (import.meta.env.PROD) registerSW();
