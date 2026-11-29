import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve("data");
const file = path.join(dir, "issuer-identity.json");

export function loadOrCreateIssuerIdentity() {
    if (fs.existsSync(file)) {
        return JSON.parse(fs.readFileSync(file, "utf8"));
    }

    fs.mkdirSync(dir, { recursive: true });

    const identity = {
        privateKey: crypto.randomBytes(32).toString("hex"),
    };

    fs.writeFileSync(file, JSON.stringify(identity, null, 2), { mode: 0o600 });

    return identity;
}