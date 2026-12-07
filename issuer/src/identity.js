/*
 * issuer/src/identity.js: guarda en disco y lee la identidad del issuer (su DID y su clave, incluida la privada).
 *
 * Lo usa ./agent.js (initIssuerDid) al arrancar:
 *   loadIssuerIdentity → para recuperar la identidad de una ejecución anterior
 *   saveIssuerIdentity → la primera vez, para guardar la identidad recién creada
 *
 * Así el issuer mantiene el mismo DID aunque se reinicie.
 * El fichero contiene la clave privada: la carpeta data/ está en .gitignore para no subirla al repo.
 */
import fs from "node:fs";
import path from "node:path";

// Ruta del fichero: data/issuer-identity.json, relativa a la carpeta desde la que se arranca (issuer/)
const dir = path.resolve("data");
const file = path.join(dir, "issuer-identity.json");

// Guardar y cargar el JSON completo de la identidad generada por Veramo

// loadIssuerIdentity(): devuelve la identidad guardada, o null si no existe o le faltan datos
// (en ese caso agent.js crea una nueva)
export function loadIssuerIdentity() {
    if (!fs.existsSync(file)) return null;

    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!data.did || !data.key || !data.privateKeyHex) return null;

    return data;
}

// saveIssuerIdentity(identity): escribe la identidad en disco (crea la carpeta data/ si no existe).
// mode 0o600: solo el usuario que ejecuta el issuer puede leer el fichero, porque lleva la clave privada
export function saveIssuerIdentity(identity) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(identity, null, 2), { mode: 0o600 });
}
