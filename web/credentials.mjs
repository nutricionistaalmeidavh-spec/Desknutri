const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");

export function randomId(size = 16) {
    return hex(crypto.getRandomValues(new Uint8Array(size)));
}

export async function deriveCredential(password, salt) {
    if (!/^[a-f0-9]{64}$/.test(salt)) throw new Error("O servidor retornou uma credencial inválida.");
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
    const saltBytes = Uint8Array.from(salt.match(/../g), byte => Number.parseInt(byte, 16));
    return hex(await crypto.subtle.deriveBits({
        name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations: 600000,
    }, key, 256));
}
