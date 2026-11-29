import fs from "node:fs";
import path from "node:path";

const dir = path.resolve("data");
const file = path.join(dir, "issuer-identity.json");

// Guardar y cargar el JSON completo de la identidad generada por Veramo
export function loadIssuerIdentity() {
    if (!fs.existsSync(file)) return null;

    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!data.did || !data.key || !data.privateKeyHex) return null;

    return data;
}

export function saveIssuerIdentity(identity) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(identity, null, 2), { mode: 0o600 });
}