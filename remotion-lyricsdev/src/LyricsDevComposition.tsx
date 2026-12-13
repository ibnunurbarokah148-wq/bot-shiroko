import React from 'react';
import {
    AbsoluteFill,
    Easing,
    interpolate,
    spring,
    useCurrentFrame,
    useVideoConfig,
} from 'remotion';
import { makeSlug, toIdentifier, tokenizeJsLine } from './syntax';
import { LyricsTheme, resolveTheme } from './themes';

export interface CodedLineBadge {
    type: 'error' | 'warn' | 'info' | 'ok';
    label: string;
}

export interface CodedLine {
    start: number;
    end: number;
    lyric?: string;
    code: string;
    indent?: number;
    highlightWord?: string;
    autocomplete?: string[];
    badge?: CodedLineBadge | null;
    tooltip?: string | null;
    terminalLog?: string;
}

export interface LyricsDevProps {
    title: string;
    artist?: string;
    themeKey?: string;
    duration: number;
    fps?: number;
    codedLines: CodedLine[];
    energies?: number[];
    isBeat?: number[];
}

interface DisplayLine extends CodedLine {
    isHeader: boolean;
    fullCode: string;
    typeEndSec: number;
}

function clamp(v: number, min = 0, max = 1): number {
    return Math.max(min, Math.min(max, v));
}

function mix(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

const HeartSvg: React.FC<{ size: number; color: string }> = ({ size, color }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
        <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
    </svg>
);

const CodeTokensView: React.FC<{
    visibleText: string;
    fullCode: string;
    highlightWord?: string;
    isErrorBadge: boolean;
    isActive: boolean;
    theme: LyricsTheme;
}> = ({ visibleText, fullCode, highlightWord, isErrorBadge, isActive, theme }) => {
    const hw = highlightWord || '';
    const hwStart = hw ? fullCode.indexOf(hw) : -1;
    const hwEnd = hwStart >= 0 ? hwStart + hw.length : -1;

    // Split visibleText around highlightWord so we can style the highlighted segment cleanly
    const segments: Array<{ text: string; highlighted: boolean }> = [];
    if (hwStart >= 0 && visibleText.length > hwStart) {
        if (hwStart > 0) {
            segments.push({ text: visibleText.slice(0, hwStart), highlighted: false });
        }
        const sliceEnd = Math.min(hwEnd, visibleText.length);
        segments.push({ text: visibleText.slice(hwStart, sliceEnd), highlighted: true });
        if (visibleText.length > sliceEnd) {
            segments.push({ text: visibleText.slice(sliceEnd), highlighted: false });
        }
    } else {
        segments.push({ text: visibleText, highlighted: false });
    }

    return (
        <>
            {segments.map((seg, sIdx) => {
                const tokens = tokenizeJsLine(seg.text);
                const renderedTokens = tokens.map((tok, tIdx) => (
                    <span
                        key={`${sIdx}-${tIdx}`}
                        style={{
                            color: tok.type === 'ws' ? undefined : theme.tokens[tok.type] || theme.tokens.ident,
                        }}
                    >
                        {tok.text}
                    </span>
                ));

                if (!seg.highlighted) {
                    return <React.Fragment key={sIdx}>{renderedTokens}</React.Fragment>;
                }

                return (
                    <span
                        key={sIdx}
                        style={{
                            backgroundColor: isActive ? theme.selectionBg : 'transparent',
                            border: isActive ? `1px solid ${theme.selectionBorder}` : '1px solid transparent',
                            borderRadius: 6,
                            padding: isActive ? '1px 4px' : 0,
                            margin: isActive ? '0 1px' : 0,
                            textDecoration: isErrorBadge ? `underline wavy ${theme.squiggle}` : 'none',
                            textUnderlineOffset: 5,
                        }}
                    >
                        {renderedTokens}
                    </span>
                );
            })}
        </>
    );
};

export const LyricsDevComposition: React.FC<LyricsDevProps> = ({
    title = 'Track',
    artist = '',
    themeKey = 'dark',
    duration = 15,
    codedLines = [],
    energies = [],
    isBeat = [],
}) => {
    const frame = useCurrentFrame();
    const { fps, width, height } = useVideoConfig();
    const theme = resolveTheme(themeKey);
    const tSec = frame / fps;

    const energy = energies[frame] ?? 0.25 + 0.12 * Math.abs(Math.sin(tSec * 2.4));

    // Smooth decaying pulse from recent beat hits
    let beatPulse = 0;
    for (let lookback = 0; lookback < 10; lookback++) {
        const idx = frame - lookback;
        if (idx >= 0 && isBeat[idx] === 1) {
            beatPulse = Math.max(beatPulse, Math.exp(-lookback * 0.35));
        }
    }

    const slug = makeSlug(title);
    const fnName = toIdentifier(slug);

    const displayLines: DisplayLine[] = [
        {
            isHeader: true,
            start: 0,
            end: 0,
            typeEndSec: 0,
            code: `// ${title}${artist ? ` - ${artist}` : ''}`,
            fullCode: `// ${title}${artist ? ` - ${artist}` : ''}`,
            terminalLog: `compiled /studio/${slug}.ts`,
        },
        {
            isHeader: true,
            start: 0,
            end: 0,
            typeEndSec: 0,
            code: `import { beatSync } from "@/studio/${slug}";`,
            fullCode: `import { beatSync } from "@/studio/${slug}";`,
            terminalLog: '',
        },
        {
            isHeader: true,
            start: 0,
            end: 0,
            typeEndSec: 0,
            code: `async function ${fnName}() {`,
            fullCode: `async function ${fnName}() {`,
            terminalLog: '',
        },
        ...codedLines.map((line) => {
            const indentStr = '  '.repeat(clamp(line.indent ?? 1, 0, 2));
            const fullCode = `${indentStr}${line.code}`;
            const span = Math.max(0.35, (line.end || line.start + 1) - line.start);
            return {
                ...line,
                isHeader: false,
                fullCode,
                typeEndSec: line.start + Math.max(0.28, span * 0.85),
            };
        }),
        {
            isHeader: true,
            start: Math.max(0, duration - 1.4),
            end: Math.max(0, duration - 0.6),
            typeEndSec: Math.max(0, duration - 0.9),
            code: `} // exit 0 · ${slug}`,
            fullCode: `} // exit 0 · ${slug}`,
            terminalLog: `✓ finished (${codedLines.length} lines synced)`,
        },
    ];

    // Active line selection
    let activeIdx = 3;
    for (let idx = 3; idx < displayLines.length; idx++) {
        const ln = displayLines[idx];
        if (tSec >= ln.start) activeIdx = idx;
        if (tSec >= ln.start && tSec <= ln.end) {
            activeIdx = idx;
            break;
        }
    }

    // Smooth camera focal point derived deterministically from timeline keyframes
    const camAnchorIdx = displayLines.reduce((acc, ln, idx) => {
        if (idx < 3) return acc;
        const stepProgress = interpolate(
            tSec,
            [Math.max(0, ln.start - 0.25), ln.start + 0.18],
            [0, 1],
            {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
                easing: Easing.inOut(Easing.cubic),
            }
        );
        return acc + stepProgress;
    }, 3);

    const outroMix = duration > 4
        ? interpolate(tSec, [duration - 2.3, duration - 0.5], [0, 1], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
            easing: Easing.inOut(Easing.cubic),
        })
        : 0;

    const estimatedRowH = 50;
    const totalRows = displayLines.length;
    const centerRow = totalRows * 0.48;
    const activeOffsetY = (centerRow - camAnchorIdx) * estimatedRowH;

    const zoom = mix(1.06 + energy * 0.03 + beatPulse * 0.035, 0.84, outroMix);
    const camX = mix(12 * Math.sin(tSec * 0.65), 0, outroMix);
    const camY = mix(activeOffsetY + 25, 0, outroMix);
    const rx = mix(theme.camera.rotateX + Math.sin(tSec * 0.8) * 1.1, 1.5, outroMix);
    const ry = mix(theme.camera.rotateY + Math.cos(tSec * 0.7) * 1.2, -1.5, outroMix);
    const rz = mix(theme.camera.rotateZ + Math.sin(tSec * 0.5) * 0.5, -0.8, outroMix);

    // Deterministic ambient floating particles
    const ambientParticles = Array.from({ length: 24 }, (_, i) => {
        const startX = (i * 197) % width;
        const startY = (i * 313) % height;
        const vx = ((i % 5) - 2) * 14;
        const vy = -26 - (i % 4) * 12;
        const px = ((startX + vx * tSec) % width + width) % width;
        const py = ((startY + vy * tSec) % height + height) % height;
        const size = 8 + (i % 5) * 2.4;
        const alpha = (0.25 + (i % 4) * 0.1) * (0.75 + energy * 0.5);
        return {
            key: `amb-${i}`,
            x: px,
            y: py,
            size,
            alpha,
            color: theme.particleColors[i % theme.particleColors.length],
        };
    });

    // Deterministic burst particles spawned at each lyric line completion
    const activeBursts: Array<{
        key: string;
        x: number;
        y: number;
        age: number;
        color: string;
        size: number;
    }> = [];
    const activeRings: Array<{ key: string; y: number; age: number }> = [];

    displayLines.forEach((ln, idx) => {
        if (ln.isHeader) return;
        const age = tSec - ln.typeEndSec;
        if (age < 0 || age > 0.75) return;
        const anchorY = 180 + idx * estimatedRowH;
        const anchorX = 430;
        activeRings.push({ key: `ring-${idx}`, y: anchorY, age });
        for (let p = 0; p < 12; p++) {
            const ang = (Math.PI * 2 * p) / 12 + idx * 0.4;
            const spd = 85 + (p % 4) * 35;
            activeBursts.push({
                key: `b-${idx}-${p}`,
                x: anchorX + Math.cos(ang) * spd * age,
                y: anchorY + Math.sin(ang) * spd * age + 42 * age * age,
                age,
                color: theme.particleColors[p % theme.particleColors.length],
                size: 7 + (p % 3) * 2,
            });
        }
    });

    const visibleTerminalLogs = displayLines
        .slice(0, activeIdx + 1)
        .map((l) => l.terminalLog)
        .filter((s): s is string => Boolean(s))
        .slice(-4);

    return (
        <AbsoluteFill
            style={{
                background: `linear-gradient(180deg, ${theme.bgTop} 0%, ${theme.bgBottom} 100%)`,
                perspective: 1350,
                overflow: 'hidden',
                fontFamily: '"Segoe UI", system-ui, -apple-system, sans-serif',
            }}
        >
            {/* Ambient radial glow layers */}
            <div
                style={{
                    position: 'absolute',
                    inset: -120,
                    background: `radial-gradient(circle at 24% 28%, ${theme.glowA} 0%, transparent 52%), radial-gradient(circle at 78% 74%, ${theme.glowB} 0%, transparent 50%)`,
                    scale: `${1 + energy * 0.08}`,
                    pointerEvents: 'none',
                }}
            />

            {/* Floating ambient particles */}
            {ambientParticles.map((pt) => (
                <div
                    key={pt.key}
                    style={{
                        position: 'absolute',
                        left: pt.x,
                        top: pt.y,
                        opacity: pt.alpha,
                        pointerEvents: 'none',
                    }}
                >
                    {theme.particleShape === 'heart' ? (
                        <HeartSvg size={pt.size} color={pt.color} />
                    ) : (
                        <div
                            style={{
                                width: pt.size * 0.55,
                                height: pt.size * 0.55,
                                borderRadius: '50%',
                                backgroundColor: pt.color,
                                boxShadow: `0 0 10px ${pt.color}`,
                            }}
                        />
                    )}
                </div>
            ))}

            {/* 3D Camera Stage */}
            <div
                style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transformStyle: 'preserve-3d',
                    transform: `translate3d(${camX}px, ${camY}px, 0px) scale(${zoom}) rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg)`,
                }}
            >
                {/* IDE Window Card */}
                <div
                    style={{
                        width: 676,
                        backgroundColor: theme.windowBg,
                        border: `1.5px solid ${theme.windowBorder}`,
                        borderRadius: 18,
                        boxShadow: theme.windowShadow,
                        overflow: 'hidden',
                        position: 'relative',
                    }}
                >
                    {/* Title Bar */}
                    <div
                        style={{
                            height: 44,
                            backgroundColor: theme.titleBarBg,
                            display: 'flex',
                            alignItems: 'center',
                            padding: '0 16px',
                            gap: 18,
                            borderBottom: `1px solid ${theme.windowBorder}`,
                        }}
                    >
                        <div style={{ display: 'flex', gap: 8 }}>
                            <span style={{ width: 11, height: 11, borderRadius: '50%', backgroundColor: '#FF5F56' }} />
                            <span style={{ width: 11, height: 11, borderRadius: '50%', backgroundColor: '#FFBD2E' }} />
                            <span style={{ width: 11, height: 11, borderRadius: '50%', backgroundColor: '#27C93F' }} />
                        </div>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', height: '100%', paddingTop: 6 }}>
                            <div
                                style={{
                                    backgroundColor: theme.tabActiveBg,
                                    color: theme.tabActiveText,
                                    fontSize: 12.5,
                                    fontWeight: 600,
                                    padding: '7px 14px',
                                    borderRadius: '8px 8px 0 0',
                                }}
                            >
                                TS &nbsp;{slug}.ts
                            </div>
                            <div style={{ color: theme.tabText, fontSize: 12.5, padding: '7px 10px' }}>
                                audioSync.ts
                            </div>
                        </div>
                    </div>

                    {/* Breadcrumb */}
                    <div
                        style={{
                            height: 28,
                            display: 'flex',
                            alignItems: 'center',
                            padding: theme.sidebar ? '0 16px 0 134px' : '0 18px',
                            fontSize: 11.5,
                            color: theme.gutterText,
                            borderBottom: `1px solid ${theme.windowBorder}`,
                        }}
                    >
                        src &nbsp;›&nbsp; studio &nbsp;›&nbsp; {slug}.ts &nbsp;›&nbsp; {fnName}()
                    </div>

                    {/* Main Body: Optional Explorer + Code Area */}
                    <div style={{ display: 'flex', position: 'relative' }}>
                        {theme.sidebar && (
                            <div
                                style={{
                                    width: 118,
                                    flexShrink: 0,
                                    backgroundColor: theme.titleBarBg,
                                    borderRight: `1px solid ${theme.windowBorder}`,
                                    padding: '12px 10px',
                                    fontFamily: 'Consolas, "Cascadia Code", monospace',
                                    fontSize: 11.5,
                                    lineHeight: 1.75,
                                }}
                            >
                                <div
                                    style={{
                                        fontFamily: '"Segoe UI", sans-serif',
                                        fontSize: 10.5,
                                        fontWeight: 700,
                                        letterSpacing: 0.6,
                                        color: theme.tabText,
                                        marginBottom: 6,
                                    }}
                                >
                                    EXPLORER
                                </div>
                                <div style={{ color: theme.gutterText }}>▾ src</div>
                                <div style={{ color: theme.gutterText }}>&nbsp;▾ studio</div>
                                <div style={{ color: theme.tabActiveText }}>&nbsp;&nbsp;● {slug}.ts</div>
                                <div style={{ color: theme.gutterText }}>&nbsp;&nbsp;○ beat.ts</div>
                                <div style={{ color: theme.gutterText }}>&nbsp;○ index.ts</div>
                            </div>
                        )}

                        {/* Code Lines Container */}
                        <div
                            style={{
                                flex: 1,
                                minWidth: 0,
                                padding: '18px 14px 28px 10px',
                                fontFamily: 'Consolas, "Cascadia Code", "Courier New", monospace',
                                position: 'relative',
                            }}
                        >
                            {displayLines.map((ln, idx) => {
                                const isActive = idx === activeIdx;
                                const isDone = idx < activeIdx;
                                const isFuture = !ln.isHeader && !isActive && !isDone && tSec < ln.start;
                                if (isFuture) return null;

                                const lineSpan = Math.max(0.35, (ln.end || ln.start + 1) - ln.start);
                                const rawProgress = ln.isHeader
                                    ? tSec >= ln.start ? 1 : 0
                                    : interpolate(
                                        tSec,
                                        [ln.start, ln.start + Math.max(0.28, lineSpan * 0.85)],
                                        [0, 1],
                                        { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
                                    );
                                const typedChars = ln.isHeader
                                    ? (tSec >= ln.start ? ln.fullCode.length : 0)
                                    : Math.floor(rawProgress * ln.fullCode.length);

                                const visibleText = (isDone || ln.isHeader)
                                    ? ln.fullCode
                                    : ln.fullCode.slice(0, typedChars);

                                const lineAgeFromActive = activeIdx - idx;
                                const depthBlur = isDone && !ln.isHeader && lineAgeFromActive > 2 && outroMix < 0.5
                                    ? 1.1
                                    : 0;
                                const rowOpacity = isDone && !ln.isHeader && lineAgeFromActive > 2 && outroMix < 0.5
                                    ? 0.52
                                    : 1;

                                const showBadge = Boolean(!ln.isHeader && ln.badge && (isDone || rawProgress > 0.82));
                                const badgeScale = showBadge
                                    ? isDone
                                        ? 1
                                        : spring({
                                            frame: Math.max(0, Math.round((rawProgress - 0.82) * 30)),
                                            fps,
                                            config: { damping: 14, stiffness: 240 },
                                        })
                                    : 0;

                                const showAutocomplete = Boolean(
                                    isActive && !ln.isHeader && ln.autocomplete?.length && rawProgress > 0.16 && rawProgress < 0.86
                                );
                                const acScale = showAutocomplete
                                    ? spring({
                                        frame: Math.max(0, Math.round((rawProgress - 0.16) * 26)),
                                        fps,
                                        config: { damping: 16, stiffness: 220 },
                                    })
                                    : 0;

                                const showTooltip = Boolean(
                                    !ln.isHeader && ln.tooltip && (isDone || rawProgress > 0.84) && lineAgeFromActive <= 1
                                );
                                const tipScale = showTooltip
                                    ? isDone
                                        ? 1
                                        : spring({
                                            frame: Math.max(0, Math.round((rawProgress - 0.84) * 30)),
                                            fps,
                                            config: { damping: 15, stiffness: 220 },
                                        })
                                    : 0;

                                const badgeStyle = ln.badge ? theme.badges[ln.badge.type] || theme.badges.info : null;
                                const caretAlpha = 0.55 + 0.45 * Math.sin(tSec * 12);

                                return (
                                    <div
                                        key={`line-${idx}`}
                                        style={{
                                            display: 'flex',
                                            alignItems: 'flex-start',
                                            gap: 10,
                                            padding: '7px 10px',
                                            borderRadius: 8,
                                            backgroundColor: isActive ? theme.activeLineBg : 'transparent',
                                            opacity: rowOpacity,
                                            filter: depthBlur > 0 ? `blur(${depthBlur}px)` : undefined,
                                            position: 'relative',
                                        }}
                                    >
                                        {/* Line number */}
                                        <div
                                            style={{
                                                width: 28,
                                                flexShrink: 0,
                                                fontSize: 14,
                                                lineHeight: '28px',
                                                color: isActive ? theme.tabActiveText : theme.gutterText,
                                                textAlign: 'right',
                                                userSelect: 'none',
                                            }}
                                        >
                                            {String(idx + 1).padStart(2, '0')}
                                        </div>

                                        {/* Code + Badge + Popover column */}
                                        <div style={{ flex: 1, minWidth: 0, position: 'relative' }}>
                                            <div
                                                style={{
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    flexWrap: 'wrap',
                                                    columnGap: 10,
                                                    rowGap: 6,
                                                }}
                                            >
                                                <span
                                                    style={{
                                                        fontSize: theme.sidebar ? 18.5 : 20,
                                                        fontWeight: 600,
                                                        lineHeight: 1.4,
                                                        whiteSpace: 'pre-wrap',
                                                        overflowWrap: 'anywhere',
                                                    }}
                                                >
                                                    <CodeTokensView
                                                        visibleText={visibleText}
                                                        fullCode={ln.fullCode}
                                                        highlightWord={ln.highlightWord}
                                                        isErrorBadge={ln.badge?.type === 'error'}
                                                        isActive={isActive}
                                                        theme={theme}
                                                    />
                                                    {isActive && (
                                                        <span
                                                            style={{
                                                                display: 'inline-block',
                                                                width: 2.5,
                                                                height: 22,
                                                                marginLeft: 2,
                                                                verticalAlign: 'text-bottom',
                                                                backgroundColor: theme.caret,
                                                                boxShadow: `0 0 10px ${theme.caret}`,
                                                                opacity: caretAlpha,
                                                            }}
                                                        />
                                                    )}
                                                </span>

                                                {showBadge && badgeStyle && ln.badge && (
                                                    <span
                                                        style={{
                                                            display: 'inline-flex',
                                                            alignItems: 'center',
                                                            fontFamily: '"Segoe UI", sans-serif',
                                                            fontSize: 12,
                                                            fontWeight: 600,
                                                            padding: '3px 10px',
                                                            borderRadius: 999,
                                                            backgroundColor: badgeStyle.bg,
                                                            border: `1px solid ${badgeStyle.border}`,
                                                            color: badgeStyle.text,
                                                            scale: `${badgeScale}`,
                                                            flexShrink: 0,
                                                        }}
                                                    >
                                                        {ln.badge.label}
                                                    </span>
                                                )}
                                            </div>

                                            {/* Dedicated non-overlapping tooltip slot */}
                                            {showTooltip && ln.tooltip && (
                                                <div
                                                    style={{
                                                        display: 'inline-block',
                                                        marginTop: 6,
                                                        padding: '4px 10px',
                                                        borderRadius: 8,
                                                        backgroundColor: theme.popupBg,
                                                        border: `1px solid ${theme.popupBorder}`,
                                                        color: theme.popupText,
                                                        fontFamily: '"Segoe UI", sans-serif',
                                                        fontSize: 12,
                                                        fontWeight: 600,
                                                        scale: `${tipScale}`,
                                                        transformOrigin: 'left top',
                                                    }}
                                                >
                                                    {ln.tooltip}
                                                </div>
                                            )}

                                            {/* IntelliSense Autocomplete Popup */}
                                            {showAutocomplete && ln.autocomplete && (
                                                <div
                                                    style={{
                                                        position: 'absolute',
                                                        top: '100%',
                                                        left: 16,
                                                        marginTop: 6,
                                                        width: 210,
                                                        backgroundColor: theme.popupBg,
                                                        border: `1px solid ${theme.popupBorder}`,
                                                        borderRadius: 10,
                                                        padding: 5,
                                                        boxShadow: '0 14px 32px rgba(0,0,0,0.35)',
                                                        zIndex: 40,
                                                        scale: `${acScale}`,
                                                        transformOrigin: 'left top',
                                                    }}
                                                >
                                                    {ln.autocomplete.map((cand, cIdx) => (
                                                        <div
                                                            key={`${cand}-${cIdx}`}
                                                            style={{
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                gap: 8,
                                                                padding: '4px 8px',
                                                                borderRadius: 6,
                                                                backgroundColor: cIdx === 0 ? theme.popupActiveBg : 'transparent',
                                                                color: cIdx === 0 ? theme.popupText : theme.popupMuted,
                                                                fontSize: 13.5,
                                                                fontWeight: 600,
                                                            }}
                                                        >
                                                            <span style={{ color: cIdx === 0 ? theme.caret : theme.popupMuted }}>
                                                                {cIdx === 0 ? '▸' : '◆'}
                                                            </span>
                                                            <span>{String(cand).slice(0, 20)}</span>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Burst Rings & Particles */}
                    {activeRings.map((rg) => {
                        const prog = rg.age / 0.75;
                        const radius = 14 + Easing.out(Easing.cubic)(prog) * 70;
                        return (
                            <div
                                key={rg.key}
                                style={{
                                    position: 'absolute',
                                    left: 430 - radius,
                                    top: rg.y - radius,
                                    width: radius * 2,
                                    height: radius * 2,
                                    borderRadius: '50%',
                                    border: `2px solid ${theme.caret}`,
                                    opacity: (1 - prog) * 0.65,
                                    pointerEvents: 'none',
                                }}
                            />
                        );
                    })}

                    {activeBursts.map((b) => {
                        const prog = b.age / 0.75;
                        return (
                            <div
                                key={b.key}
                                style={{
                                    position: 'absolute',
                                    left: b.x,
                                    top: b.y,
                                    opacity: 1 - prog,
                                    pointerEvents: 'none',
                                }}
                            >
                                {theme.particleShape === 'heart' ? (
                                    <HeartSvg size={b.size} color={b.color} />
                                ) : (
                                    <div
                                        style={{
                                            width: b.size,
                                            height: 3,
                                            borderRadius: 2,
                                            backgroundColor: b.color,
                                            rotate: `${prog * 220}deg`,
                                        }}
                                    />
                                )}
                            </div>
                        );
                    })}

                    {/* Optional Terminal Panel */}
                    {theme.terminal && (
                        <div
                            style={{
                                backgroundColor: theme.titleBarBg,
                                borderTop: `1px solid ${theme.windowBorder}`,
                                padding: '12px 18px 16px',
                            }}
                        >
                            <div style={{ display: 'flex', gap: 16, fontSize: 11, fontWeight: 700, marginBottom: 8 }}>
                                <span style={{ color: theme.tabActiveText }}>TERMINAL</span>
                                <span style={{ color: theme.gutterText }}>PROBLEMS &nbsp; OUTPUT &nbsp; LIVE SYNC</span>
                            </div>
                            <div
                                style={{
                                    fontFamily: 'Consolas, "Cascadia Code", monospace',
                                    fontSize: 13,
                                    lineHeight: 1.65,
                                }}
                            >
                                {visibleTerminalLogs.map((logLine, idx) => (
                                    <div
                                        key={`${idx}-${logLine}`}
                                        style={{
                                            color: idx === visibleTerminalLogs.length - 1 ? theme.caret : theme.tabText,
                                        }}
                                    >
                                        › {logLine}
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Subtle Edge Vignette */}
            <div
                style={{
                    position: 'absolute',
                    inset: 0,
                    background: `radial-gradient(circle at 50% 50%, transparent 52%, ${theme.key === 'pastel' ? 'rgba(148,163,184,0.16)' : 'rgba(0,0,0,0.45)'} 100%)`,
                    pointerEvents: 'none',
                }}
            />
        </AbsoluteFill>
    );
};
