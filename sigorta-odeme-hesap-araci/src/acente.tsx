import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import AcenteApp from './AcenteApp.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AcenteApp />
  </StrictMode>,
);
