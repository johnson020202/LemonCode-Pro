export type DetectedImageMediaType = "image/png" | "image/jpeg" | "image/gif" | "image/webp";
export interface ParsedImageDataUrl { base64: string; data: Uint8Array; dataUrl: string; mediaType: string; }
export interface ParseImageDataUrlOptions { allowWhitespace?: boolean; }
export function detectImageMediaType(buffer: Uint8Array): DetectedImageMediaType | undefined {
    if (buffer.length >= 4 &&
        buffer[0] === 137 &&
        buffer[1] === 80 &&
        buffer[2] === 78 &&
        buffer[3] === 71) {
        return "image/png";
    }
    if (buffer.length >= 3 && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) {
        return "image/jpeg";
    }
    if (buffer.length >= 3 && buffer[0] === 71 && buffer[1] === 73 && buffer[2] === 70) {
        return "image/gif";
    }
    if (buffer.length >= 12 &&
        buffer[0] === 82 &&
        buffer[1] === 73 &&
        buffer[2] === 70 &&
        buffer[3] === 70 &&
        buffer[8] === 87 &&
        buffer[9] === 69 &&
        buffer[10] === 66 &&
        buffer[11] === 80) {
        return "image/webp";
    }
    return undefined;
}
export function parseImageDataUrl(value: string, options: ParseImageDataUrlOptions = {}): ParsedImageDataUrl | undefined {
    const dataUrl = value.trim();
    const match = /^data:(image\/[a-z0-9.+_-]+);base64,([\s\S]+)$/i.exec(dataUrl);
    if (!match?.[1] || !match[2])
        return undefined;
    const rawBase64 = match[2];
    if (!options.allowWhitespace && /\s/.test(rawBase64))
        return undefined;
    const base64 = options.allowWhitespace ? rawBase64.replace(/\s/g, "") : rawBase64;
    if (!isValidBase64Payload(base64))
        return undefined;
    const data = Buffer.from(base64, "base64");
    if (data.byteLength === 0)
        return undefined;
    const mediaType = normalizeImageMediaType(match[1]);
    return { base64, data, dataUrl: `data:${mediaType};base64,${base64}`, mediaType, };
}
export function normalizeImageMediaType(value: string): string {
    const lower = value.toLowerCase();
    return lower === "image/jpg" ? "image/jpeg" : lower;
}
function isValidBase64Payload(value: string): boolean {
    return value.length % 4 !== 1 && /^[A-Za-z0-9+/]+={0,2}$/.test(value);
}
