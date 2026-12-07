/*
 * wallet/src/identity.js: guarda en disco y lee la identidad de la wallet (su DID y su clave, incluida la privada).
 *
 * Lo usa ./agent.js (initHolderDid) al arrancar:
 *   loadWalletIdentity → para recuperar la identidad de una ejecución anterior
 *   saveWalletIdentity → la primera vez, para guardar la identidad recién creada
 *
 * El fichero contiene la clave privada: la carpeta data/ está en .gitignore para no subirla al repo.
 */
import fs from "node:fs";
import path from "node:path";

// Ruta del fichero: data/wallet-identity.json, relativa a la carpeta desde la que se arranca (wallet/)
const dir = path.resolve("data");
const file = path.join(dir, "wallet-identity.json");

// Guardar y cargar la identidad del holder (incluye la clave privada)
/*
 * Se guarda en disco para que el DID sea el mismo aunque se reinicie la wallet. Si cambiara,
 * la VC emitida tendría como titular el DID antiguo y el verifier la rechazaría (holder_no_coincide).
 */

// loadWalletIdentity(): devuelve la identidad guardada, o null si no existe o le faltan datos
// (en ese caso agent.js crea una nueva)
export function loadWalletIdentity() {
    if (!fs.existsSync(file)) return null;

    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!data.did || !data.key || !data.privateKeyHex) return null;

    return data;
}

// saveWalletIdentity(identity): escribe la identidad en disco (crea la carpeta data/ si no existe).
// mode 0o600: solo el usuario que ejecuta la wallet puede leer el fichero, porque lleva la clave privada
export function saveWalletIdentity(identity) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(identity, null, 2), { mode: 0o600 });
}
