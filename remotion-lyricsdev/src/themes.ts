export type ThemeKey = 'dark' | 'ide' | 'cyber' | 'pastel';

export interface BadgePalette {
    bg: string;
    border: string;
    text: string;
}

export interface LyricsTheme {
    key: ThemeKey;
    label: string;
    bgTop: string;
    bgBottom: string;
    glowA: string;
    glowB: string;
    windowBg: string;
    windowBorder: string;
    windowShadow: string;
    titleBarBg: string;
    tabActiveBg: string;
    tabText: string;
    tabActiveText: string;
    gutterText: string;
    activeLineBg: string;
    caret: string;
    selectionBg: string;
    selectionBorder: string;
    popupBg: string;
    popupBorder: string;
    popupActiveBg: string;
    popupText: string;
    popupMuted: string;
    squiggle: string;
    sidebar: boolean;
    terminal: boolean;
    particleShape: 'spark' | 'heart';
    particleColors: string[];
    camera: {
        rotateX: number;
        rotateY: number;
        rotateZ: number;
    };
    tokens: {
        keyword: string;
        string: string;
        comment: string;
        method: string;
        number: string;
        operator: string;
        ident: string;
        punct: string;
    };
    badges: {
        error: BadgePalette;
        warn: BadgePalette;
        info: BadgePalette;
        ok: BadgePalette;
    };
}

export const THEMES: Record<ThemeKey, LyricsTheme> = {
    dark: {
        key: 'dark',
        label: 'Dark Neon',
        bgTop: '#070913',
        bgBottom: '#11162B',
        glowA: 'rgba(56, 189, 248, 0.22)',
        glowB: 'rgba(236, 72, 153, 0.18)',
        windowBg: 'rgba(13, 17, 29, 0.94)',
        windowBorder: 'rgba(148, 163, 184, 0.24)',
        windowShadow: '0 28px 70px rgba(0, 0, 0, 0.65)',
        titleBarBg: '#0B0F1C',
        tabActiveBg: '#141B2E',
        tabText: '#94A3B8',
        tabActiveText: '#F8FAFC',
        gutterText: '#475569',
        activeLineBg: 'rgba(56, 189, 248, 0.11)',
        caret: '#38BDF8',
        selectionBg: 'rgba(56, 189, 248, 0.24)',
        selectionBorder: 'rgba(56, 189, 248, 0.65)',
        popupBg: '#161E33',
        popupBorder: 'rgba(148, 163, 184, 0.30)',
        popupActiveBg: 'rgba(56, 189, 248, 0.22)',
        popupText: '#E2E8F0',
        popupMuted: '#94A3B8',
        squiggle: '#F43F5E',
        sidebar: false,
        terminal: false,
        particleShape: 'spark',
        particleColors: ['#38BDF8', '#F472B6', '#A78BFA', '#34D399', '#FBBF24'],
        camera: { rotateX: 8, rotateY: -7, rotateZ: -4.8 },
        tokens: {
            keyword: '#F472B6',
            string: '#FCD34D',
            comment: '#64748B',
            method: '#38BDF8',
            number: '#C084FC',
            operator: '#94A3B8',
            ident: '#E2E8F0',
            punct: '#94A3B8',
        },
        badges: {
            error: { bg: 'rgba(244, 63, 94, 0.22)', border: 'rgba(244, 63, 94, 0.65)', text: '#FDA4AF' },
            warn: { bg: 'rgba(245, 158, 11, 0.22)', border: 'rgba(245, 158, 11, 0.60)', text: '#FDE68A' },
            info: { bg: 'rgba(56, 189, 248, 0.20)', border: 'rgba(56, 189, 248, 0.55)', text: '#BAE6FD' },
            ok: { bg: 'rgba(16, 185, 129, 0.20)', border: 'rgba(16, 185, 129, 0.55)', text: '#A7F3D0' },
        },
    },
    ide: {
        key: 'ide',
        label: 'VS Code IDE',
        bgTop: '#080B10',
        bgBottom: '#0F172A',
        glowA: 'rgba(59, 130, 246, 0.16)',
        glowB: 'rgba(99, 102, 241, 0.14)',
        windowBg: 'rgba(13, 17, 23, 0.97)',
        windowBorder: 'rgba(148, 163, 184, 0.22)',
        windowShadow: '0 26px 65px rgba(0, 0, 0, 0.62)',
        titleBarBg: '#161B22',
        tabActiveBg: '#0D1117',
        tabText: '#8B949E',
        tabActiveText: '#F0F6FC',
        gutterText: '#484F58',
        activeLineBg: 'rgba(56, 139, 253, 0.12)',
        caret: '#58A6FF',
        selectionBg: 'rgba(56, 139, 253, 0.22)',
        selectionBorder: 'rgba(88, 166, 255, 0.60)',
        popupBg: '#1C2128',
        popupBorder: '#30363D',
        popupActiveBg: 'rgba(56, 139, 253, 0.24)',
        popupText: '#C9D1D9',
        popupMuted: '#8B949E',
        squiggle: '#F85149',
        sidebar: true,
        terminal: true,
        particleShape: 'spark',
        particleColors: ['#58A6FF', '#79C0FF', '#D2A8FF', '#7EE787'],
        camera: { rotateX: 6, rotateY: -4, rotateZ: -2.8 },
        tokens: {
            keyword: '#FF7B72',
            string: '#A5D6FF',
            comment: '#8B949E',
            method: '#D2A8FF',
            number: '#79C0FF',
            operator: '#FF7B72',
            ident: '#E6EDF3',
            punct: '#8B949E',
        },
        badges: {
            error: { bg: 'rgba(248, 81, 73, 0.20)', border: 'rgba(248, 81, 73, 0.60)', text: '#FFA198' },
            warn: { bg: 'rgba(210, 153, 34, 0.20)', border: 'rgba(210, 153, 34, 0.55)', text: '#E3B341' },
            info: { bg: 'rgba(88, 166, 255, 0.18)', border: 'rgba(88, 166, 255, 0.55)', text: '#79C0FF' },
            ok: { bg: 'rgba(63, 185, 80, 0.20)', border: 'rgba(63, 185, 80, 0.55)', text: '#7EE787' },
        },
    },
    cyber: {
        key: 'cyber',
        label: 'Cyber Remix',
        bgTop: '#090614',
        bgBottom: '#180E2E',
        glowA: 'rgba(168, 85, 247, 0.24)',
        glowB: 'rgba(236, 72, 153, 0.20)',
        windowBg: 'rgba(15, 11, 29, 0.94)',
        windowBorder: 'rgba(192, 132, 252, 0.28)',
        windowShadow: '0 28px 70px rgba(10, 4, 24, 0.72)',
        titleBarBg: '#120C24',
        tabActiveBg: '#1B1336',
        tabText: '#9E8FB2',
        tabActiveText: '#FAF5FF',
        gutterText: '#5B4B75',
        activeLineBg: 'rgba(168, 85, 247, 0.15)',
        caret: '#F472B6',
        selectionBg: 'rgba(244, 114, 182, 0.24)',
        selectionBorder: 'rgba(244, 114, 182, 0.70)',
        popupBg: '#1E1538',
        popupBorder: 'rgba(192, 132, 252, 0.35)',
        popupActiveBg: 'rgba(244, 114, 182, 0.26)',
        popupText: '#F3E8FF',
        popupMuted: '#B79CED',
        squiggle: '#FB7185',
        sidebar: false,
        terminal: true,
        particleShape: 'spark',
        particleColors: ['#F472B6', '#C084FC', '#22D3EE', '#FACC15'],
        camera: { rotateX: 7, rotateY: -6, rotateZ: -3.8 },
        tokens: {
            keyword: '#F472B6',
            string: '#FDE047',
            comment: '#7C6C99',
            method: '#22D3EE',
            number: '#C084FC',
            operator: '#E879F9',
            ident: '#F8FAFC',
            punct: '#A78BFA',
        },
        badges: {
            error: { bg: 'rgba(251, 113, 133, 0.22)', border: 'rgba(251, 113, 133, 0.65)', text: '#FECDD3' },
            warn: { bg: 'rgba(250, 204, 21, 0.20)', border: 'rgba(250, 204, 21, 0.60)', text: '#FEF08A' },
            info: { bg: 'rgba(34, 211, 238, 0.20)', border: 'rgba(34, 211, 238, 0.60)', text: '#A5F3FC' },
            ok: { bg: 'rgba(52, 211, 153, 0.20)', border: 'rgba(52, 211, 153, 0.60)', text: '#A7F3D0' },
        },
    },
    pastel: {
        key: 'pastel',
        label: 'Light Pastel',
        bgTop: '#EFF4FF',
        bgBottom: '#FCEEF8',
        glowA: 'rgba(147, 197, 253, 0.38)',
        glowB: 'rgba(249, 168, 212, 0.34)',
        windowBg: 'rgba(255, 255, 255, 0.96)',
        windowBorder: 'rgba(148, 163, 184, 0.30)',
        windowShadow: '0 24px 60px rgba(100, 116, 139, 0.18)',
        titleBarBg: '#F4F7FC',
        tabActiveBg: '#FFFFFF',
        tabText: '#94A3B8',
        tabActiveText: '#1E293B',
        gutterText: '#94A3B8',
        activeLineBg: 'rgba(59, 130, 246, 0.08)',
        caret: '#3B82F6',
        selectionBg: 'rgba(59, 130, 246, 0.16)',
        selectionBorder: 'rgba(59, 130, 246, 0.55)',
        popupBg: '#FFFFFF',
        popupBorder: 'rgba(148, 163, 184, 0.36)',
        popupActiveBg: 'rgba(59, 130, 246, 0.14)',
        popupText: '#1E293B',
        popupMuted: '#64748B',
        squiggle: '#EF4444',
        sidebar: false,
        terminal: false,
        particleShape: 'heart',
        particleColors: ['#F472B6', '#60A5FA', '#A78BFA', '#FB7185', '#34D399'],
        camera: { rotateX: 7, rotateY: -6, rotateZ: -4.2 },
        tokens: {
            keyword: '#7C3AED',
            string: '#DB2777',
            comment: '#94A3B8',
            method: '#2563EB',
            number: '#D97706',
            operator: '#64748B',
            ident: '#0F172A',
            punct: '#64748B',
        },
        badges: {
            error: { bg: 'rgba(254, 226, 226, 0.95)', border: 'rgba(248, 113, 113, 0.65)', text: '#DC2626' },
            warn: { bg: 'rgba(254, 243, 199, 0.95)', border: 'rgba(251, 191, 36, 0.65)', text: '#B45309' },
            info: { bg: 'rgba(219, 234, 254, 0.95)', border: 'rgba(96, 165, 250, 0.65)', text: '#1D4ED8' },
            ok: { bg: 'rgba(209, 250, 229, 0.95)', border: 'rgba(52, 211, 153, 0.65)', text: '#047857' },
        },
    },
};

const ALIASES: Record<string, ThemeKey> = {
    dark: 'dark',
    neon: 'dark',
    ide: 'ide',
    vscode: 'ide',
    antigravity: 'ide',
    cyber: 'cyber',
    remix: 'cyber',
    jj: 'cyber',
    pastel: 'pastel',
    light: 'pastel',
};

export function resolveTheme(name?: string): LyricsTheme {
    const key = ALIASES[String(name || '').trim().toLowerCase()] || 'dark';
    return THEMES[key] || THEMES.dark;
}
