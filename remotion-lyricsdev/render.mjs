import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.join(__dirname, 'src');
const BUNDLE_DIR = path.join(__dirname, '.remotion-bundle');
const ENTRY_POINT = path.join(SRC_DIR, 'index.ts');

function getNewestMtime(dir) {
    let newest = 0;
    if (!fs.existsSync(dir)) return newest;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            newest = Math.max(newest, getNewestMtime(full));
        } else {
            newest = Math.max(newest, fs.statSync(full).mtimeMs);
        }
    }
    return newest;
}

async function ensureBundle() {
    const indexHtml = path.join(BUNDLE_DIR, 'index.html');
    if (fs.existsSync(indexHtml)) {
        const bundleMtime = fs.statSync(indexHtml).mtimeMs;
        const srcMtime = getNewestMtime(SRC_DIR);
        if (bundleMtime >= srcMtime) {
            return BUNDLE_DIR;
        }
    }
    await bundle({
        entryPoint: ENTRY_POINT,
        outDir: BUNDLE_DIR,
    });
    return BUNDLE_DIR;
}

async function main() {
    const [, , propsJsonPath, outSilentMp4Path] = process.argv;
    if (!propsJsonPath || !outSilentMp4Path) {
        console.error('Usage: node render.mjs <propsJsonPath> <outSilentMp4Path>');
        process.exit(1);
    }

    const inputProps = JSON.parse(fs.readFileSync(propsJsonPath, 'utf8'));
    const serveUrl = await ensureBundle();

    const composition = await selectComposition({
        serveUrl,
        id: 'LyricsDev',
        inputProps,
    });

    await renderMedia({
        composition,
        serveUrl,
        codec: 'h264',
        outputLocation: outSilentMp4Path,
        inputProps,
        muted: true,
        concurrency: 2,
        crf: 21,
    });
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
