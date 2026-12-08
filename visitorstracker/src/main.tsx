import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ThemeProvider } from '../../inventoryui/src/theme/ThemeContext.tsx'; 
import { I18nProvider as I18nProvider } from '../../inventoryui/src/i18n/I18nContext.tsx';

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <ThemeProvider>
            <I18nProvider>                
                    <App />               
            </I18nProvider>
        </ThemeProvider>
    </StrictMode>
);
