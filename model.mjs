import "dotenv/config";
import fs from "fs";
import path from "path";

const API_KEY = process.env.UNOROUTER_API_KEY;

const API_URL = "https://api.unorouter.com/v1/models";
const CONFIG_FILE = "./opencode.json";

if (!API_KEY) {
    console.error("❌ UNOROUTER_API_KEY belum ditemukan di .env");
    process.exit(1);
}

async function main() {
    console.log("🔄 Mengambil daftar model UnoRouter...");

    const response = await fetch(API_URL, {
        headers: {
            Authorization: `Bearer ${API_KEY}`,
            Accept: "application/json",
        },
    });

    if (!response.ok) {
        const text = await response.text();

        console.error(`❌ UnoRouter HTTP ${response.status}`);
        console.error(text);
        process.exit(1);
    }

    const data = await response.json();

    if (!Array.isArray(data.data)) {
        console.error("❌ Format response /v1/models tidak dikenali.");
        process.exit(1);
    }

    const models = data.data.filter(model => model.id);

    console.log(`📦 Model UnoRouter ditemukan: ${models.length}`);

    // ==========================================
    // BACA OPENCODE.JSON
    // ==========================================

    if (!fs.existsSync(CONFIG_FILE)) {
        console.error(`❌ ${CONFIG_FILE} tidak ditemukan.`);
        console.error("Pastikan script berada di folder yang sama dengan opencode.json.");
        process.exit(1);
    }

    const rawConfig = fs.readFileSync(CONFIG_FILE, "utf8");

    let config;

    try {
        config = JSON.parse(rawConfig);
    } catch (error) {
        console.error("❌ opencode.json bukan JSON yang valid.");
        console.error(error.message);
        process.exit(1);
    }

    // ==========================================
    // BACKUP
    // ==========================================

    const backupFile = "./opencode.json.bak";

    fs.copyFileSync(CONFIG_FILE, backupFile);

    console.log(`💾 Backup dibuat: ${backupFile}`);

    // ==========================================
    // PROVIDER UNOROUTER
    // ==========================================

    if (!config.provider) {
        config.provider = {};
    }

    const unorouterModels = {};

    for (const model of models) {
        unorouterModels[model.id] = {
            name: model.name || model.id
        };
    }

    config.provider.unorouter = {
        npm: "@ai-sdk/openai-compatible",
        name: "UnoRouter",
        options: {
            baseURL: "https://api.unorouter.com/v1",
            apiKey: "{env:UNOROUTER_API_KEY}"
        },
        models: unorouterModels
    };

    // ==========================================
    // SIMPAN
    // ==========================================

    fs.writeFileSync(
        CONFIG_FILE,
        JSON.stringify(config, null, 2) + "\n",
        "utf8"
    );

    console.log("");
    console.log("✅ OPENCODE BERHASIL DIUPDATE!");
    console.log(`📦 ${models.length} model UnoRouter dimasukkan.`);
    console.log("");
    console.log("Provider:");
    console.log("  unorouter");
    console.log("");
    console.log("Contoh model:");

    models.slice(0, 15).forEach((model, index) => {
        console.log(
            `  ${index + 1}. ${model.id}`
        );
    });

    if (models.length > 15) {
        console.log(`  ... dan ${models.length - 15} model lainnya.`);
    }

    console.log("");
    console.log("🚀 Sekarang buka/restart OpenCode.");
}

main().catch(error => {
    console.error("");
    console.error("❌ ERROR:");
    console.error(error);
    process.exit(1);
});