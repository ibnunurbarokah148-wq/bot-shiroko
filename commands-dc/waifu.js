const {
    AttachmentBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    ComponentType,
    MessageFlags
} = require('discord.js');
const animeImageService = require('../services/anime-image.service');

const cooldownDiscordWaifu = new Set();
const activeSessions = new Map();
const SESSION_TTL_MS = 5 * 60 * 1000;

function sessionKey(userId, channelId) {
    return `${userId}:${channelId}`;
}

function formatTagListDescription(gateway, tags) {
    const headerMap = {
        pixiv: '🏷️ **TAG PIXIV DITEMUKAN**',
        zerochan: '🏷️ **KARAKTER DITEMUKAN (ZEROCHAN)**',
        danbooru: '🏷️ **TAG DANBOORU DITEMUKAN**'
    };
    const lines = tags.map((t, i) => `\`[${i + 1}]\` ${t.label}`);
    return `${headerMap[gateway] || '**TAG DITEMUKAN**'}\n\n${lines.join('\n')}\n\n_Pilih lewat menu di bawah atau reply pesan ini dengan nomor urut karakter._`;
}

function buildEmbedAndFiles(resolved, session) {
    const extMatch = String(resolved.imageUrl || '').match(/\.(png|webp|gif|jpg|jpeg)(?:\?|$)/i);
    const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
    const fileName = `waifu_${resolved.gateway}_${resolved.id}.${ext}`;
    const gatewayLabel = animeImageService.GATEWAYS[resolved.gateway]?.label || resolved.gateway;

    const embed = new EmbedBuilder()
        .setTitle(String(resolved.title || session.chosenTag.label).slice(0, 256))
        .setColor(session.isNsfw ? '#ff0000' : '#00ffff')
        .setImage(`attachment://${fileName}`)
        .addFields(
            { name: 'Gateway', value: gatewayLabel, inline: true },
            { name: 'Tag', value: String(session.chosenTag.label).slice(0, 1024), inline: true },
            { name: 'Artist / Karakter', value: String(resolved.author || '-').slice(0, 1024), inline: true },
            { name: 'Mode', value: session.isNsfw ? 'NSFW 🔴' : 'SFW 🟢', inline: true },
            { name: 'Halaman', value: `${session.index + 1} / ${session.items.length}`, inline: true }
        );

    if (resolved.likes > 0) {
        embed.addFields({ name: 'Likes / Bookmark', value: `❤️ ${resolved.likes}`, inline: true });
    }
    if (resolved.sourceUrl) {
        embed.setURL(resolved.sourceUrl);
        embed.setDescription(`[Lihat Sumber Asli](${resolved.sourceUrl})\n_Klik tombol **Next** atau ketik \`!next\` untuk gambar selanjutnya._`);
    } else {
        embed.setDescription('_Klik tombol **Next** atau ketik `!next` untuk gambar selanjutnya._');
    }

    const nextRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId('waifu_next')
            .setLabel('Next ⏭️')
            .setStyle(ButtonStyle.Primary)
            .setDisabled(session.items.length <= 1 && !session.hasMore)
    );

    return { fileName, embed, components: [nextRow] };
}

async function advanceSessionItem(session) {
    session.index += 1;
    if (session.index >= session.items.length && session.hasMore) {
        session.page += 1;
        const nextPage = await animeImageService.fetchPosts(session.gateway, session.chosenTag.tag, {
            isNsfw: session.isNsfw,
            page: session.page,
            activeQuery: session.activeQuery
        });
        if (nextPage.items.length > 0) {
            session.items.push(...nextPage.items);
            session.hasMore = nextPage.hasMore;
        } else {
            session.hasMore = false;
        }
    }

    if (session.index >= session.items.length) {
        if (session.items.length > 0) {
            session.items = session.items.sort(() => Math.random() - 0.5);
            session.index = 0;
        } else {
            throw new Error('Tidak ada gambar tersisa.');
        }
    }

    const target = session.items[session.index];
    const { buffer, item: resolved } = await animeImageService.downloadGatewayImage(target);
    session.items[session.index] = resolved;
    session.updatedAt = Date.now();
    return { buffer, resolved };
}

async function handleNext(message) {
    const key = sessionKey(message.author.id, message.channel.id);
    const session = activeSessions.get(key);
    if (!session || Date.now() - session.updatedAt > SESSION_TTL_MS) {
        activeSessions.delete(key);
        return message.reply('Nn... Tidak ada sesi `!waifu` aktif. Mulai dengan `!waifu <nama karakter>`.');
    }

    try {
        const { buffer, resolved } = await advanceSessionItem(session);
        const { fileName, embed, components } = buildEmbedAndFiles(resolved, session);
        const attachment = new AttachmentBuilder(buffer, { name: fileName });
        const sent = await message.reply({ embeds: [embed], files: [attachment], components });

        const collectorNext = sent.createMessageComponentCollector({ componentType: ComponentType.Button, time: 120000 });
        collectorNext.on('collect', async btnInteraction => {
            if (btnInteraction.user.id !== message.author.id) {
                return btnInteraction.reply({ content: 'Nn... Cari targetmu sendiri.', flags: MessageFlags.Ephemeral });
            }
            await btnInteraction.deferUpdate().catch(() => {});
            try {
                const nextRes = await advanceSessionItem(session);
                const nextUi = buildEmbedAndFiles(nextRes.resolved, session);
                const nextAtt = new AttachmentBuilder(nextRes.buffer, { name: nextUi.fileName });
                await sent.edit({ embeds: [nextUi.embed], files: [nextAtt], components: nextUi.components }).catch(() => {});
                collectorNext.resetTimer();
            } catch {}
        });
        collectorNext.on('end', () => sent.edit({ components: [] }).catch(() => {}));
        return sent;
    } catch (err) {
        return message.reply('Nn... Gagal memuat gambar selanjutnya. Coba `!next` lagi.');
    }
}

module.exports = {
    handleNext,
    handle: async (message) => {
        if (cooldownDiscordWaifu.has(message.author.id)) {
            return message.reply('Nn... Mesin pencari sedang mendinginkan diri. Tunggu 7 detik.');
        }

        const query = message.content.trim().split(/\s+/).slice(1).join(' ').trim();
        if (!query) {
            return message.reply('Nn... Masukkan nama karakter yang ingin dicari.\nContoh: `!waifu shiroko`');
        }

        cooldownDiscordWaifu.add(message.author.id);
        setTimeout(() => cooldownDiscordWaifu.delete(message.author.id), 7000);

        const gwRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('waifu_gw_pixiv').setLabel('Pixiv 🎨').setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId('waifu_gw_zerochan').setLabel('Zerochan 🌸').setStyle(ButtonStyle.Success),
            new ButtonBuilder().setCustomId('waifu_gw_danbooru').setLabel('Danbooru 🏷️').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId('waifu_cancel').setLabel('Batal ❌').setStyle(ButtonStyle.Danger)
        );

        const promptMsg = await message.reply({
            content: `🖼️ **Pencarian Gambar Anime:** \`${query}\`\nPilih sumber pencarian (gateway):`,
            components: [gwRow]
        });

        let gateway;
        try {
            const gwInteraction = await promptMsg.awaitMessageComponent({
                filter: i => i.user.id === message.author.id && (i.customId.startsWith('waifu_gw_') || i.customId === 'waifu_cancel'),
                time: 30000
            });
            if (gwInteraction.customId === 'waifu_cancel') {
                return gwInteraction.update({ content: 'Nn... Pencarian dibatalkan.', components: [] }).catch(() => {});
            }
            gateway = gwInteraction.customId.replace('waifu_gw_', '');
            await gwInteraction.update({
                content: `⏳ Nn... Mencari daftar karakter/tag **${query}** di **${animeImageService.GATEWAYS[gateway].label}**...`,
                components: []
            }).catch(() => {});
        } catch {
            return promptMsg.edit({ content: 'Nn... Waktu memilih habis. Operasi dibatalkan.', components: [] }).catch(() => {});
        }

        let tags = [];
        try {
            tags = await animeImageService.searchTags(gateway, query);
        } catch (err) {
            return promptMsg.edit({ content: `Nn... Gagal mencari tag di ${gateway}: ${err.message}`, components: [] }).catch(() => {});
        }

        if (!tags.length) {
            return promptMsg.edit({ content: `Nn... Tidak ditemukan tag untuk **${query}**.`, components: [] }).catch(() => {});
        }

        const selectOptions = tags.slice(0, 25).map((t, index) =>
            new StringSelectMenuOptionBuilder()
                .setLabel(`[${index + 1}] ${String(t.label).slice(0, 90)}`)
                .setValue(String(index))
        );

        const selectRow = new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder()
                .setCustomId('waifu_pick_tag')
                .setPlaceholder('Pilih karakter/tag atau reply dengan angka...')
                .addOptions(selectOptions)
        );

        await promptMsg.edit({
            content: formatTagListDescription(gateway, tags),
            components: [selectRow]
        }).catch(() => {});

        // Terima pilihan baik lewat StringSelectMenu maupun reply angka ("1", "2", ...)
        const chosenTag = await new Promise((resolve) => {
            let settled = false;
            const finish = (val) => {
                if (settled) return;
                settled = true;
                compCollector.stop();
                msgCollector.stop();
                resolve(val);
            };

            const compCollector = promptMsg.createMessageComponentCollector({
                componentType: ComponentType.StringSelect,
                time: 45000
            });
            compCollector.on('collect', async i => {
                if (i.user.id !== message.author.id) {
                    return i.reply({ content: 'Nn... Ini bukan sesimu.', flags: MessageFlags.Ephemeral });
                }
                const idx = parseInt(i.values[0], 10);
                await i.deferUpdate().catch(() => {});
                finish(tags[idx] || null);
            });

            const msgCollector = message.channel.createMessageCollector({
                filter: m => m.author.id === message.author.id && /^\d+$/.test(m.content.trim()),
                time: 45000
            });
            msgCollector.on('collect', m => {
                const idx = parseInt(m.content.trim(), 10) - 1;
                if (idx >= 0 && idx < tags.length) {
                    finish(tags[idx]);
                }
            });

            compCollector.on('end', () => finish(null));
        });

        if (!chosenTag) {
            return promptMsg.edit({ content: 'Nn... Waktu memilih tag habis. Dibatalkan.', components: [] }).catch(() => {});
        }

        let isNsfw = false;
        if (animeImageService.GATEWAYS[gateway].supportsNsfw) {
            const modeRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('waifu_sfw').setLabel('SFW 🟢').setStyle(ButtonStyle.Success),
                new ButtonBuilder().setCustomId('waifu_nsfw').setLabel('NSFW 🔴').setStyle(ButtonStyle.Danger)
            );
            await promptMsg.edit({
                content: `Tag terpilih: **${chosenTag.label}**\nPilih mode:`,
                components: [modeRow]
            }).catch(() => {});

            try {
                while (true) {
                    const modeInt = await promptMsg.awaitMessageComponent({
                        filter: i => i.user.id === message.author.id && (i.customId === 'waifu_sfw' || i.customId === 'waifu_nsfw'),
                        time: 25000
                    });
                    if (modeInt.customId === 'waifu_nsfw' && !message.channel.nsfw) {
                        await modeInt.reply({ content: 'Nn... Mode NSFW hanya bisa diaktifkan di channel ber-tag NSFW.', flags: MessageFlags.Ephemeral });
                        continue;
                    }
                    isNsfw = modeInt.customId === 'waifu_nsfw';
                    await modeInt.update({
                        content: `⏳ Nn... Mengambil gambar **${chosenTag.label}** dari **${animeImageService.GATEWAYS[gateway].label}**...`,
                        components: []
                    }).catch(() => {});
                    break;
                }
            } catch {
                return promptMsg.edit({ content: 'Nn... Waktu memilih mode habis. Dibatalkan.', components: [] }).catch(() => {});
            }
        } else {
            await promptMsg.edit({
                content: `⏳ Nn... Mengambil gambar **${chosenTag.label}** dari **Zerochan**...`,
                components: []
            }).catch(() => {});
        }

        try {
            const result = await animeImageService.fetchPosts(gateway, chosenTag.tag, { isNsfw, page: 1 });
            if (!result.items.length) {
                return promptMsg.edit({ content: `Nn... Gambar tidak ditemukan untuk **${chosenTag.label}**.`, components: [] }).catch(() => {});
            }

            const session = {
                gateway,
                chosenTag,
                isNsfw,
                page: 1,
                activeQuery: result.usedQuery,
                hasMore: result.hasMore,
                items: result.items,
                index: -1,
                updatedAt: Date.now()
            };

            const { buffer, resolved } = await advanceSessionItem(session);
            activeSessions.set(sessionKey(message.author.id, message.channel.id), session);

            const { fileName, embed, components } = buildEmbedAndFiles(resolved, session);
            const attachment = new AttachmentBuilder(buffer, { name: fileName });

            await promptMsg.delete().catch(() => {});
            const sentMessage = await message.channel.send({ embeds: [embed], files: [attachment], components });

            const collectorNext = sentMessage.createMessageComponentCollector({ componentType: ComponentType.Button, time: 120000 });
            collectorNext.on('collect', async btnInteraction => {
                if (btnInteraction.user.id !== message.author.id) {
                    return btnInteraction.reply({ content: 'Nn... Cari targetmu sendiri.', flags: MessageFlags.Ephemeral });
                }
                await btnInteraction.deferUpdate().catch(() => {});
                try {
                    const nextRes = await advanceSessionItem(session);
                    const nextUi = buildEmbedAndFiles(nextRes.resolved, session);
                    const nextAtt = new AttachmentBuilder(nextRes.buffer, { name: nextUi.fileName });
                    await sentMessage.edit({ embeds: [nextUi.embed], files: [nextAtt], components: nextUi.components }).catch(() => {});
                    collectorNext.resetTimer();
                } catch {}
            });

            collectorNext.on('end', () => sentMessage.edit({ components: [] }).catch(() => {}));
        } catch (error) {
            console.error('[DISCORD WAIFU] Error:', error.message);
            return promptMsg.edit({ content: `Nn... Gagal mengambil gambar dari ${gateway}.`, components: [] }).catch(() => {});
        }
    }
};
