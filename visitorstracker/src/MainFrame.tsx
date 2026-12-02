import { useState } from 'react';
import Sidebar, { type NavItem, type TabId } from './Sidebar';
import PreferencesBar from './PreferencesBar';
import { c, alpha, type ThemeName } from '../../inventoryui/src/theme/themes';

const SUPPORT_EMAIL = 'pavlovfontanka@gmail.com';
const DEFAULT_LOGO = './logo.png';

const NAV_ITEMS: NavItem[] = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'analytics', label: 'Analytics' },
    { id: 'settings', label: 'Settings' },
];

interface MainFrameProps {
    theme: ThemeName;
    setTheme: (theme: ThemeName) => void;
}

export default function MainFrame({ theme, setTheme }: MainFrameProps) {
    const [activeTab, setActiveTab] = useState<TabId>('dashboard');

    const currentTitle =
        NAV_ITEMS.find((item) => item.id === activeTab)?.label ?? 'Dashboard';

    const footerLinkStyle: React.CSSProperties = {
        background: 'none',
        border: 'none',
        padding: 0,
        color: c.textMuted,
        textDecoration: 'underline',
        cursor: 'pointer',
        fontSize: '11px',
        fontFamily: 'inherit',
    };

    const renderViewport = () => {
        switch (activeTab) {
            case 'dashboard':
                return <div style={{ padding: '24px' }}>Dashboard Canvas</div>;
            case 'analytics':
                return <div style={{ padding: '24px' }}>Analytics Canvas</div>;
            case 'settings':
                return <div style={{ padding: '24px' }}>Settings Canvas</div>;
        }
    };

    return (
        <div
            style={{
                display: 'flex',
                width: '100%',
                height: '100%',
                overflow: 'hidden',
                backgroundColor: c.bgApp,
                color: c.text,
                fontFamily: 'sans-serif',
                margin: 0,
                padding: 0,
                boxSizing: 'border-box',
            }}
        >
            <Sidebar
                items={NAV_ITEMS}
                activeTab={activeTab}
                onSelectTab={setActiveTab}
            />

            <main
                style={{
                    position: 'relative',
                    width: 'calc(100vw - 240px)',
                    height: '100%',
                    backgroundColor: c.bgMain,
                    padding: '20px 24px 12px 24px',
                    display: 'flex',
                    flexDirection: 'column',
                    boxSizing: 'border-box',
                    overflow: 'hidden',
                }}
            >
                {/* 3-column grid keeps the title truly centered horizontally above the canvas */}
                <header
                    style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr auto 1fr',
                        alignItems: 'center',
                        gap: '16px',
                        marginBottom: '16px',
                        borderBottom: `1px solid ${c.borderSubtle}`,
                        paddingBottom: '12px',
                    }}
                >
                    {/* Upper-left corner: Logo + Status badge + App Name */}
                    <div
                        style={{
                            justifySelf: 'start',
                            display: 'flex',
                            flexDirection: 'row',
                            alignItems: 'center',
                            flexWrap: 'nowrap',
                            gap: '10px',
                            minWidth: 0,
                        }}
                    >
                        <div
                            style={{
                                width: '36px',
                                height: '36px',
                                flexShrink: 0,
                                overflow: 'hidden',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                            }}
                        >
                            <img
                                src={DEFAULT_LOGO}
                                alt="Logo"
                                style={{
                                    width: '100%',
                                    height: '100%',
                                    objectFit: 'contain',
                                }}
                            />
                        </div>

                        <span
                            style={{
                                fontSize: '12px',
                                fontFamily: 'monospace',
                                padding: '4px 10px',
                                borderRadius: '9999px',
                                border: `1px solid ${alpha('accent', 0.4)}`,
                                color: c.accent,
                                backgroundColor: alpha('accent', 0.05),
                                whiteSpace: 'nowrap',
                            }}
                        >
                            READY
                        </span>

                        <span
                            style={{
                                fontSize: '14px',
                                fontWeight: 700,
                                color: c.textStrong,
                                whiteSpace: 'nowrap',
                                letterSpacing: '-0.01em',
                            }}
                        >
                            New App Name
                        </span>
                    </div>

                    {/* Horizontal center: Active Tab Title */}
                    <h1
                        style={{
                            fontSize: '20px',
                            fontWeight: 600,
                            color: c.textStrong,
                            margin: 0,
                            textAlign: 'center',
                            whiteSpace: 'nowrap',
                        }}
                    >
                        {currentTitle}
                    </h1>

                    {/* Upper-right corner: Theme switcher + Action button */}
                    <div
                        style={{
                            justifySelf: 'end',
                            display: 'flex',
                            flexDirection: 'row',
                            alignItems: 'center',
                            flexWrap: 'nowrap',
                            gap: '12px',
                        }}
                    >
                        <PreferencesBar theme={theme} setTheme={setTheme} />

                        <span style={{ width: '1px', height: '16px', backgroundColor: c.borderSubtle }} />

                        <button
                            type="button"
                            style={{
                                padding: '6px 14px',
                                backgroundColor: c.accent,
                                color: c.onAccent,
                                border: 'none',
                                borderRadius: '6px',
                                fontSize: '12px',
                                fontWeight: 'bold',
                                fontFamily: 'monospace',
                                cursor: 'pointer',
                                whiteSpace: 'nowrap',
                                boxShadow: `0 2px 8px ${alpha('accent', 0.2)}`,
                            }}
                        >
                            Sign In
                        </button>
                    </div>
                </header>

                {/* Main Canvas */}
                <div
                    style={{
                        position: 'relative',
                        flex: 1,
                        width: '100%',
                        borderRadius: '12px',
                        overflow: 'hidden',
                        border: `1px solid ${c.borderSubtle}`,
                        backgroundColor: alpha('bgSurface', 0.2),
                    }}
                >
                    {renderViewport()}
                </div>

                {/* Footer */}
                <footer
                    style={{
                        marginTop: '10px',
                        paddingTop: '8px',
                        borderTop: `1px solid ${c.borderSubtle}`,
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '12px',
                        fontSize: '11px',
                        color: c.textMuted,
                    }}
                >
                    <div>Your App Tagline</div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <button type="button" onClick={() => { }} style={footerLinkStyle}>
                            Terms of Service
                        </button>
                        <span>•</span>
                        <button type="button" onClick={() => { }} style={footerLinkStyle}>
                            Privacy Policy
                        </button>
                        <span>•</span>
                        <button type="button" onClick={() => { }} style={footerLinkStyle}>
                            Refund Policy
                        </button>
                        <span>•</span>
                        <a href={`mailto:${SUPPORT_EMAIL}`} style={{ color: c.accent, textDecoration: 'none' }}>
                            {SUPPORT_EMAIL}
                        </a>
                    </div>
                </footer>
            </main>
        </div>
    );
}