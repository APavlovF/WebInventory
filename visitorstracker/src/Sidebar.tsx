import { c, alpha } from '../../inventoryui/src/theme/themes';

export type TabId = 'dashboard' | 'analytics' | 'settings';

export interface NavItem {
    id: TabId;
    label: string;
}

interface SidebarProps {
    items: NavItem[];
    activeTab: TabId;
    onSelectTab: (tab: TabId) => void;
}

export default function Sidebar({ items, activeTab, onSelectTab }: SidebarProps) {
    return (
        <aside
            style={{
                width: '240px',
                height: '100%',
                flexShrink: 0,
                backgroundColor: c.bgSurface,
                borderRight: `1px solid ${c.border}`,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                padding: '24px 16px 16px 16px',
                boxSizing: 'border-box',
                zIndex: 10,
            }}
        >
            <div>
                <nav style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {items.map((item) => {
                        const isActive = item.id === activeTab;

                        return (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => onSelectTab(item.id)}
                                style={{
                                    width: '100%',
                                    textAlign: 'left',
                                    padding: '12px 16px',
                                    borderRadius: '8px',
                                    fontSize: '14px',
                                    fontWeight: '600',
                                    border: 'none',
                                    cursor: 'pointer',
                                    color: isActive ? c.accent : c.textStrong,
                                    backgroundColor: isActive ? alpha('accent', 0.15) : 'transparent',
                                    borderLeft: isActive ? `4px solid ${c.accent}` : '4px solid transparent',
                                    transition: 'all 0.2s ease',
                                }}
                                onMouseEnter={(e) => {
                                    if (!isActive) e.currentTarget.style.backgroundColor = alpha('border', 0.5);
                                }}
                                onMouseLeave={(e) => {
                                    if (!isActive) e.currentTarget.style.backgroundColor = 'transparent';
                                }}
                            >
                                {item.label}
                            </button>
                        );
                    })}
                </nav>
            </div>

            <div
                style={{
                    paddingTop: '16px',
                    borderTop: `1px solid ${c.border}`,
                    fontSize: '11px',
                    lineHeight: '1.4',
                    color: c.textMuted,
                    textAlign: 'center',
                    opacity: 0.85,
                }}
            >
                <div>© {new Date().getFullYear()} Your App Name</div>
                <div>No cookies • Local preferences</div>
            </div>
        </aside>
    );
}