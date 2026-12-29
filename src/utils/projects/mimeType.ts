const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];

const startsWithBytes = (data: Uint8Array, signature: number[]): boolean =>
    data.length >= signature.length &&
    signature.every((byte, index) => data[index] === byte);

const asciiAt = (data: Uint8Array, offset: number, text: string): boolean => {
    if (data.length < offset + text.length) {
        return false;
    }
    for (let index = 0; index < text.length; index += 1) {
        if (data[offset + index] !== text.charCodeAt(index)) {
            return false;
        }
    }
    return true;
};

export const detectMimeType = (data: Uint8Array): string | undefined => {
    if (startsWithBytes(data, PNG_SIGNATURE)) {
        return "image/png";
    }
    if (startsWithBytes(data, JPEG_SIGNATURE)) {
        return "image/jpeg";
    }
    if (asciiAt(data, 0, "GIF87a") || asciiAt(data, 0, "GIF89a")) {
        return "image/gif";
    }
    if (asciiAt(data, 0, "RIFF") && asciiAt(data, 8, "WEBP")) {
        return "image/webp";
    }
    return undefined;
};
