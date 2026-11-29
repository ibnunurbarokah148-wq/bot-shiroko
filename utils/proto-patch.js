const { proto } = require('@whiskeysockets/baileys');
const { Reader, util } = require('protobufjs/minimal');

const hasOwn = Object.prototype.hasOwnProperty;

function defineVirtualOneOf(protoObj, propName, fieldNames) {
    if (!Object.getOwnPropertyDescriptor(protoObj, propName)) {
        Object.defineProperty(protoObj, propName, {
            get: util.oneOfGetter(fieldNames),
            set: util.oneOfSetter(fieldNames),
            configurable: true
        });
    }
}

/**
 * Menambal WAProto pada runtime agar StickerMessage mendukung field
 * audioMessage (tag 26), emojis (tag 25), premium (tag 24), dan
 * Message mendukung audioStickerMessage (tag 134) tanpa mengubah node_modules.
 */
function patchSoundStickerProto() {
    const StickerMessage = proto?.Message?.StickerMessage;
    const AudioMessage = proto?.Message?.AudioMessage;
    const Message = proto?.Message;
    const FutureProofMessage = proto?.Message?.FutureProofMessage;

    let stickerPatched = false;
    let messagePatched = false;

    if (
        StickerMessage &&
        AudioMessage &&
        !StickerMessage.__soundStickerPatched &&
        !('audioMessage' in StickerMessage.prototype)
    ) {
        StickerMessage.prototype.premium = null;
        StickerMessage.prototype.emojis = null;
        StickerMessage.prototype.audioMessage = null;

        defineVirtualOneOf(StickerMessage.prototype, '_premium', ['premium']);
        defineVirtualOneOf(StickerMessage.prototype, '_emojis', ['emojis']);
        defineVirtualOneOf(StickerMessage.prototype, 'audio', ['audioMessage']);

        const origEncode = StickerMessage.encode;
        const origDecode = StickerMessage.decode;
        const origFromObject = StickerMessage.fromObject;
        const origToObject = StickerMessage.toObject;

        StickerMessage.encode = function encode(m, w) {
            w = origEncode(m, w);
            if (m && m.premium != null && hasOwn.call(m, 'premium')) {
                w.uint32(192).int32(m.premium);
            }
            if (m && m.emojis != null && hasOwn.call(m, 'emojis')) {
                w.uint32(202).string(m.emojis);
            }
            if (m && m.audioMessage != null && hasOwn.call(m, 'audioMessage')) {
                AudioMessage.encode(m.audioMessage, w.uint32(210).fork()).ldelim();
            }
            return w;
        };

        StickerMessage.decode = function decode(r, l, e) {
            if (!(r instanceof Reader)) {
                r = Reader.create(r);
            }
            const startPos = r.pos;
            const msg = origDecode(r, l, e);
            const finalPos = r.pos;

            r.pos = startPos;
            while (r.pos < finalPos) {
                const t = r.uint32();
                if (t === e) break;
                switch (t >>> 3) {
                case 24:
                    msg.premium = r.int32();
                    break;
                case 25:
                    msg.emojis = r.string();
                    break;
                case 26:
                    msg.audioMessage = AudioMessage.decode(r, r.uint32());
                    break;
                default:
                    r.skipType(t & 7);
                    break;
                }
            }
            r.pos = finalPos;
            return msg;
        };

        StickerMessage.fromObject = function fromObject(d) {
            if (d instanceof StickerMessage) return d;
            const msg = origFromObject(d);
            if (d && d.premium != null) {
                msg.premium = d.premium | 0;
            }
            if (d && d.emojis != null) {
                msg.emojis = String(d.emojis);
            }
            if (d && d.audioMessage != null) {
                if (typeof d.audioMessage !== 'object') {
                    throw TypeError('.proto.Message.StickerMessage.audioMessage: object expected');
                }
                msg.audioMessage = AudioMessage.fromObject(d.audioMessage);
            }
            return msg;
        };

        StickerMessage.toObject = function toObject(m, o) {
            if (!o) o = {};
            const obj = origToObject(m, o);
            if (m && m.premium != null && hasOwn.call(m, 'premium')) {
                obj.premium = m.premium;
                if (o.oneofs) obj._premium = 'premium';
            }
            if (m && m.emojis != null && hasOwn.call(m, 'emojis')) {
                obj.emojis = m.emojis;
                if (o.oneofs) obj._emojis = 'emojis';
            }
            if (m && m.audioMessage != null && hasOwn.call(m, 'audioMessage')) {
                obj.audioMessage = AudioMessage.toObject(m.audioMessage, o);
                if (o.oneofs) obj.audio = 'audioMessage';
            }
            return obj;
        };

        StickerMessage.__soundStickerPatched = true;
        stickerPatched = true;
    }

    if (
        Message &&
        FutureProofMessage &&
        !Message.__audioStickerPatched &&
        !('audioStickerMessage' in Message.prototype)
    ) {
        Message.prototype.audioStickerMessage = null;
        defineVirtualOneOf(Message.prototype, '_audioStickerMessage', ['audioStickerMessage']);

        const origMsgEncode = Message.encode;
        const origMsgDecode = Message.decode;
        const origMsgFromObject = Message.fromObject;
        const origMsgToObject = Message.toObject;

        Message.encode = function encode(m, w) {
            w = origMsgEncode(m, w);
            if (m && m.audioStickerMessage != null && hasOwn.call(m, 'audioStickerMessage')) {
                FutureProofMessage.encode(m.audioStickerMessage, w.uint32(1074).fork()).ldelim();
            }
            return w;
        };

        Message.decode = function decode(r, l, e) {
            if (!(r instanceof Reader)) {
                r = Reader.create(r);
            }
            const startPos = r.pos;
            const msg = origMsgDecode(r, l, e);
            const finalPos = r.pos;

            r.pos = startPos;
            while (r.pos < finalPos) {
                const t = r.uint32();
                if (t === e) break;
                switch (t >>> 3) {
                case 134:
                    msg.audioStickerMessage = FutureProofMessage.decode(r, r.uint32());
                    break;
                default:
                    r.skipType(t & 7);
                    break;
                }
            }
            r.pos = finalPos;
            return msg;
        };

        Message.fromObject = function fromObject(d) {
            if (d instanceof Message) return d;
            const msg = origMsgFromObject(d);
            if (d && d.audioStickerMessage != null) {
                if (typeof d.audioStickerMessage !== 'object') {
                    throw TypeError('.proto.Message.audioStickerMessage: object expected');
                }
                msg.audioStickerMessage = FutureProofMessage.fromObject(d.audioStickerMessage);
            }
            return msg;
        };

        Message.toObject = function toObject(m, o) {
            if (!o) o = {};
            const obj = origMsgToObject(m, o);
            if (m && m.audioStickerMessage != null && hasOwn.call(m, 'audioStickerMessage')) {
                obj.audioStickerMessage = FutureProofMessage.toObject(m.audioStickerMessage, o);
                if (o.oneofs) obj._audioStickerMessage = 'audioStickerMessage';
            }
            return obj;
        };

        Message.__audioStickerPatched = true;
        messagePatched = true;
    }

    return { stickerPatched, messagePatched };
}

module.exports = { patchSoundStickerProto };
