import React from 'react';
import { Composition } from 'remotion';
import { LyricsDevComposition, LyricsDevProps } from './LyricsDevComposition';

const defaultProps: LyricsDevProps = {
    title: 'Sample Track',
    artist: 'Bot Shiroko',
    themeKey: 'dark',
    duration: 5,
    fps: 30,
    codedLines: [
        {
            start: 0.4,
            end: 2.3,
            code: 'await beat.sync("sample");',
            indent: 1,
            highlightWord: 'sync',
            autocomplete: ['sync', 'beat', 'sound'],
            badge: { type: 'info', label: '⚡ beat synced' },
            tooltip: null,
            terminalLog: 'sync[1] sample',
        },
        {
            start: 2.5,
            end: 4.4,
            code: 'throw new Rindu("sample");',
            indent: 1,
            highlightWord: 'Rindu',
            autocomplete: ['Rindu', 'Error', 'Memory'],
            badge: { type: 'error', label: '✗ error: telat' },
            tooltip: 'handle with care',
            terminalLog: 'sync[2] sample',
        },
    ],
    energies: [],
    isBeat: [],
};

export const RemotionRoot: React.FC = () => {
    return (
        <Composition<LyricsDevProps>
            id="LyricsDev"
            component={LyricsDevComposition}
            width={720}
            height={1280}
            fps={30}
            durationInFrames={150}
            defaultProps={defaultProps}
            calculateMetadata={({ props }) => {
                const fps = props.fps || 30;
                const duration = Math.max(1, props.duration || 5);
                return {
                    fps,
                    durationInFrames: Math.max(30, Math.round(duration * fps)),
                };
            }}
        />
    );
};
