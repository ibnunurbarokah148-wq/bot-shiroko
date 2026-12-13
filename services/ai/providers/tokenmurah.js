// ==========================================
// PROVIDER: TOKENMURAH — OpenAI-compatible gateway (Fallback Chat & Tools)
// ==========================================
const axios = require('axios');
const memory = require('../memory');
const { cleanThinkingLogs, extractGatewayError, extractOpenRouterText } = require('../utils');
const { prepareAudioForChatApi, validateTranscript } = require('../media.service');
const { getShirokoSystemPrompt } = require('../prompts');

const BASE_URL = String(process.env.TOKENMURAH_BASE_URL || 'https://tokenmurah.net/v1').replace(/\/$/, '');
const PROVIDER_NAME = 'tokenmurah';

function getApiKeys() {
    return String(process.env.TOKENMURAH_CHEAP_API_KEY || '')
        .split(',')
        .map(key => key.trim())
        .filter(Boolean);
}

function hasApiKey() {
    return getApiKeys().length > 0;
}

function getRandomKey() {
    const keys = getApiKeys();
    if (!keys.length) throw new Error('TOKENMURAH_CHEAP_API_KEY belum dikonfigurasi di .env.');
    return keys[Math.floor(Math.random() * keys.length)];
}

function getDefaultModel() {
    return String(process.env.TOKENMURAH_CHAT_MODEL || '').trim() || 'c/gemini-4-hydrogen';
}

function resolveModel(model) {
    return model || getDefaultModel();
}

async function generate({
    prompt,
    senderId,
    isOwner,
    model,
    systemPrompt = null,
    imageBuffer = null,
    imageMimeType = 'image/jpeg',
    useMemory = true,
    memoryProvider = null
}) {
    const modelName = resolveModel(model);
    const memName = memoryProvider || PROVIDER_NAME;
    const keepMemory = useMemory !== false;

    if (keepMemory && !memory.get(senderId, memName)) memory.init(senderId, memName);
    if (keepMemory) memory.push(senderId, memName, 'user', prompt || '[Gambar]');

    const history = keepMemory ? memory.getMessages(senderId, memName) : [];
    const messages = [{ role: 'system', content: systemPrompt || getShirokoSystemPrompt(isOwner) }];

    if (keepMemory) {
        messages.push(...history);
        if (imageBuffer) {
            const lastUser = messages.length - 1;
            messages[lastUser] = {
                ...messages[lastUser],
                content: [
                    { type: 'text', text: prompt || 'Analisis gambar ini.' },
                    { type: 'image_url', image_url: { url: `data:${imageMimeType || 'image/jpeg'};base64,${imageBuffer.toString('base64')}` } }
                ]
            };
        }
    } else {
        messages.push({
            role: 'user',
            content: imageBuffer
                ? [
                    { type: 'text', text: prompt || 'Analisis gambar ini.' },
                    { type: 'image_url', image_url: { url: `data:${imageMimeType || 'image/jpeg'};base64,${imageBuffer.toString('base64')}` } }
                ]
                : (prompt || '')
        });
    }

    try {
        const response = await axios.post(
            `${BASE_URL}/chat/completions`,
            {
                model: modelName,
                max_tokens: Number(process.env.TOKENMURAH_MAX_TOKENS || 4096),
                messages
            },
            {
                headers: { Authorization: `Bearer ${getRandomKey()}`, 'Content-Type': 'application/json' },
                timeout: Number(process.env.TOKENMURAH_TIMEOUT || 120000)
            }
        );
        const gatewayError = extractGatewayError(response.data);
        if (gatewayError) throw new Error(gatewayError);
        const text = cleanThinkingLogs(extractOpenRouterText(response.data));
        if (!text) throw new Error('Respons TokenMurah kosong.');
        if (keepMemory) memory.push(senderId, memName, 'assistant', text);
        return text;
    } catch (error) {
        if (keepMemory) memory.popLast(senderId, memName);
        throw new Error(`TokenMurah Error (${modelName}): ${error.response?.data?.error?.message || error.response?.data?.message || error.message}`);
    }
}

async function generateWithTools({
    prompt,
    senderId,
    isOwner,
    model,
    systemPrompt,
    tools,
    executeTool,
    maxToolRounds = 3,
    imageBuffer = null,
    imageMimeType = 'image/jpeg',
    useMemory = false,
    memoryProvider = null
}) {
    if (!Array.isArray(tools) || typeof executeTool !== 'function') {
        throw new Error('Tool TokenMurah belum dikonfigurasi dengan benar.');
    }
    const modelName = resolveModel(model);
    const memName = memoryProvider || PROVIDER_NAME;
    const userContent = imageBuffer
        ? [
            { type: 'text', text: prompt || 'Analisis gambar.' },
            { type: 'image_url', image_url: { url: `data:${imageMimeType};base64,${imageBuffer.toString('base64')}` } }
        ]
        : (prompt || '');

    const history = useMemory ? memory.getMessages(senderId, memName) : [];
    if (useMemory && !memory.get(senderId, memName)) memory.init(senderId, memName);
    if (useMemory) memory.push(senderId, memName, 'user', prompt || '[Gambar]');

    const messages = [
        { role: 'system', content: systemPrompt || getShirokoSystemPrompt(isOwner) },
        ...(useMemory ? history : []),
        { role: 'user', content: userContent }
    ];

    try {
        for (let round = 0; round <= maxToolRounds; round++) {
            const response = await axios.post(
                `${BASE_URL}/chat/completions`,
                {
                    model: modelName,
                    max_tokens: Number(process.env.TOKENMURAH_MAX_TOKENS || 4096),
                    messages,
                    tools,
                    tool_choice: 'auto'
                },
                {
                    headers: { Authorization: `Bearer ${getRandomKey()}`, 'Content-Type': 'application/json' },
                    timeout: Number(process.env.TOKENMURAH_TIMEOUT || 120000)
                }
            );
            const gatewayError = extractGatewayError(response.data);
            if (gatewayError) throw new Error(`TokenMurah Error (${modelName}): ${gatewayError}`);
            const message = response.data?.choices?.[0]?.message;
            const calls = Array.isArray(message?.tool_calls) ? message.tool_calls : [];
            if (!calls.length) {
                const text = cleanThinkingLogs(extractOpenRouterText(response.data));
                if (!text) throw new Error('TokenMurah mengembalikan respons kosong.');
                if (useMemory) memory.push(senderId, memName, 'assistant', text);
                return text;
            }
            if (round === maxToolRounds) throw new Error('TokenMurah melewati batas tool call.');
            messages.push({ role: 'assistant', content: message.content ?? null, tool_calls: calls });
            for (const call of calls) {
                let args = {};
                try { args = JSON.parse(call.function?.arguments || '{}'); } catch (_) { args = { _parseError: 'invalid JSON' }; }
                let result;
                try {
                    result = await executeTool(call.function?.name, args, { senderId, isOwner, model: modelName });
                } catch (error) {
                    result = { ok: false, error: error.message };
                }
                messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result || { ok: true }) });
            }
        }
        throw new Error('TokenMurah tool execution gagal.');
    } catch (error) {
        if (useMemory) memory.popLast(senderId, memName);
        throw error;
    }
}

async function transcribe({ audioBuffer, mimeType = 'audio/ogg', prompt }) {
    const { buffer, format } = prepareAudioForChatApi(audioBuffer, mimeType);
    const modelName = String(process.env.TOKENMURAH_STT_MODEL || '').trim() || getDefaultModel();
    const instruction = prompt || 'Transkripsikan audio ini secara akurat. Keluarkan hanya transkripnya.';
    const response = await axios.post(
        `${BASE_URL}/chat/completions`,
        {
            model: modelName,
            messages: [{
                role: 'user',
                content: [
                    { type: 'text', text: instruction },
                    { type: 'input_audio', input_audio: { data: buffer.toString('base64'), format } }
                ]
            }]
        },
        {
            headers: { Authorization: `Bearer ${getRandomKey()}`, 'Content-Type': 'application/json' },
            timeout: Number(process.env.TOKENMURAH_TIMEOUT || 120000),
            maxContentLength: Infinity,
            maxBodyLength: Infinity
        }
    );
    const gatewayError = extractGatewayError(response.data);
    if (gatewayError) throw new Error(`TokenMurah Error (${modelName}): ${gatewayError}`);
    return validateTranscript(cleanThinkingLogs(extractOpenRouterText(response.data)), 'TokenMurah', modelName);
}

module.exports = {
    generate,
    generateWithTools,
    transcribe,
    hasApiKey,
    getDefaultModel,
    BASE_URL
};
