import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import App from './App.jsx';
import { demo } from './data/api.demo.js';

function Demo() {
  const [role, setRole] = useState('owner');
  const [n, setN] = useState(0);
  const pick = (r) => { demo.setRole(r); setRole(r); setN((x) => x + 1); };
  return (<>
    <div className="demobar" role="group" aria-label="Preview controls">
      <span>Preview</span><button className="btn sm yellow" onClick={() => { demo.reset(); setRole('owner'); setN((x) => x + 1); }}>First open on a new phone</button>
      <div className="seg">{[['owner', 'Owner'], ['employee', 'Employee']].map(([k, l]) => <button key={k} aria-pressed={role === k} onClick={() => pick(k)}>{l}</button>)}</div>
    </div>
    <App key={n} />
  </>);
}
createRoot(document.getElementById('root')).render(<Demo />);
