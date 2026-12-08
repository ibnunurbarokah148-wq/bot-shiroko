// ==========================================
// STATE GLOBAL & SESI INTERAKTIF
// Semua variabel state di sini di-share lintas modul
// via referensi objek module.exports
// ==========================================

module.exports = {
    // Mode AI per user
    userAIMode: {},
    userRole: {},
    userSystemPrompt: {},
    waifuState: {},
    groupChatCooldown: new Map(),
    userOllamaModel: {},
    userArisuModel: {},
    ownerArisuModel: null,
    ownerUnoRouterModel: null,
    ownerMood: null,

    // Status ComfyUI
    comfyUIEnabled: true,

    // Alarm & pengingat ibadah
    alarmSubuhState: { aktif: false, count: 0, timer: null },
    alarmSalatAktif: true,

    // Sesi interaktif per-user (objek = shared by reference)
    sesiKaryaIlmiah: {},
    sesiWaifu: {},
    sesiTikTok: {},
    sesiUjian: {},
    sesiMeme: {},
    sesiTopup: {},
    sesiMybini: {},
    sesiPremium: {},
    sesiRvo: {},
    sesiKepo: {},
    sesiJadibot: {},
    sesiOllamaMode: {},
    sesiArisuMode: {},
    sesiOpenRouterMode: {},
    sesiCloudflareMode: {},
    sesiAIMode: {},
    sesiCabutRole: {},
    sesiArisu: {},
    sesiImageModel: {},
    sesiImageAspect: {},
    sesiTTS: {},
    albumStikerProcessing: {},

    // Anti-replay untuk approval !acc/!tolak (invoice/laporan yang sudah diproses)
    processedApprovals: new Set(),

    // Model AI Pilihan User
    userOpenRouterModel: {},
    userCloudflareModel: {},
    userUnoRouterModel: {},

    // Cooldown anti-spam
    cooldownGacha: new Set(),
};
