// src/App.tsx
import { useEffect, useState } from 'react';
import MainFrame from './MainFrame';
import { applyTheme, c, type ThemeName } from '../../inventoryui/src/theme/themes';

const INITIAL_THEME = (localStorage.getItem('app_theme') as ThemeName) || 'dark';
applyTheme(INITIAL_THEME);

export default function App() {
    const [theme, setTheme] = useState<ThemeName>(INITIAL_THEME);

    useEffect(() => {
        applyTheme(theme);
        localStorage.setItem('app_theme', theme);
    }, [theme]);

    return (
        <div
            style={{
                width: '100vw',
                height: '100vh',
                maxWidth: '100vw',
                maxHeight: '100vh',
                margin: 0,
                padding: 0,
                overflow: 'hidden',
                backgroundColor: c.bgMain,
                boxSizing: 'border-box',
            }}
        >
            <MainFrame theme={theme} setTheme={setTheme} />
        </div>
    );
}