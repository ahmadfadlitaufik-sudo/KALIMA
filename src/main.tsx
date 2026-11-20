import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { DialogHost } from './components/DialogHost.tsx';
import { ModalA11y } from './components/ModalA11y.tsx';
import { FormA11y } from './components/FormA11y.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
      <DialogHost />
      <ModalA11y />
      <FormA11y />
    </ErrorBoundary>
  </StrictMode>,
);
