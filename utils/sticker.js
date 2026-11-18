const webpmux = require('node-webpmux');
const sharp = require('sharp');

async function tambahMetadataStiker(bufferWebp, packName, authorName) {
    const img = new webpmux.Image();
    await img.load(bufferWebp);

    // Format JSON wajib standar WhatsApp
    const jsonMeta = {
        "sticker-pack-id": "ShirokoSystem",
        "sticker-pack-name": packName,
        "sticker-pack-publisher": authorName,
        "emojis": ["🐺", "✨"]
    };

    // Header byte khusus untuk format EXIF WEBP
    const exifAttr = Buffer.from([0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
    const jsonBuff = Buffer.from(JSON.stringify(jsonMeta), "utf-8");
    const exif = Buffer.concat([exifAttr, jsonBuff]);
    exif.writeUIntLE(jsonBuff.length, 14, 4);

    img.exif = exif;
    return await img.save(null); // Kembalikan sebagai buffer yang sudah disuntik
}

async function imageToStickerBuffer(inputBuffer, options = {}) {
    const packName = options.packName || 'Dibuat oleh';
    const authorName = options.authorName || 'Bot Shiroko';
    const animated = options.animated === true;
    const quality = Number(options.quality || 82);

    const sharpOpts = animated ? { animated: true, pages: -1 } : undefined;
    const webpBuffer = await sharp(inputBuffer, sharpOpts)
        .resize(512, 512, {
            fit: 'contain',
            background: options.background || { r: 0, g: 0, b: 0, alpha: 0 }
        })
        .webp({ quality })
        .toBuffer();

    return tambahMetadataStiker(webpBuffer, packName, authorName);
}

async function stickerWebpToPngBuffer(webpBuffer) {
    return sharp(webpBuffer).png({ quality: 100 }).toBuffer();
}

module.exports = {
    tambahMetadataStiker,
    imageToStickerBuffer,
    stickerWebpToPngBuffer
};
