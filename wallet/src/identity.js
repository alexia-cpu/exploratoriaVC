import fs from "node:fs";
import path from "node:path";

const dir = path.resolve("data");
const file = path.join(dir, "wallet-identity.json");

// Guardar y cargar la identidad del holder (incluye la clave privada)
/*
 * Se guarda en disco para que el DID sea el mismo aunque se reinicie la wallet. Si cambiara,
 * la VC emitida tendría como titular el DID antiguo y el verifier la rechazaría (holder_no_coincide).
 */
export function loadWalletIdentity() {
    if (!fs.existsSync(file)) return null;

    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!data.did || !data.key || !data.privateKeyHex) return null;

    return data;
}

export function saveWalletIdentity(identity) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(identity, null, 2), { mode: 0o600 });
}
