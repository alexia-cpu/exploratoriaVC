/*
 * issuer/src/routes/selectiveDisclosure.js: divulgación selectiva al estilo SD-JWT.
 *
 * Problema: con una credencial JWT normal, el estudiante tiene que enseñar TODOS sus datos (nombre, NIA,
 * curso...) aunque al laboratorio solo le haga falta saber que es estudiante de la FIB. Si borrase datos
 * del JWT, la firma del issuer dejaría de cuadrar.
 *
 * Solución (la de SD-JWT): cada dato se saca de la credencial y se guarda aparte en una "disclosure":
 *     disclosure = base64url( JSON [salt, nombre, valor] )      p. ej. ["Xk9...", "course", 4]
 * Dentro de la credencial firmada solo va el hash SHA-256 de cada disclosure, en la lista "_sd".
 * El issuer entrega a la wallet la credencial + todas las disclosures; al presentar, la wallet
 * manda solo las que quiere enseñar. El verifier calcula el hash de cada una y comprueba que está
 * en "_sd": así sabe que el dato lo firmó el issuer, sin ver los datos que no se han enseñado.
 * El salt (aleatorio) impide adivinar un dato oculto probando valores y comparando hashes.
 *
 * Lo usa ./credentials.js (createCredential) al emitir cada credencial.
 */
import { createHash, randomBytes } from "node:crypto";

/*
 * crearDisclosure(nombre, valor): crea la disclosure de un dato y su hash.
 * Devuelve { disclosure, digest }: la disclosure se entrega a la wallet y el digest va dentro de la credencial.
 */
function crearDisclosure(nombre, valor) {
    // 16 bytes aleatorios (128 bits), lo que recomienda la especificación
    const salt = randomBytes(16).toString("base64url");
    const disclosure = Buffer.from(JSON.stringify([salt, nombre, valor])).toString("base64url");
    // El hash se calcula sobre el texto de la disclosure tal cual (ya en base64url)
    const digest = createHash("sha256").update(disclosure).digest("base64url");
    return { disclosure, digest };
}

/*
 * crearDisclosures(datos): crea una disclosure por cada dato del objeto.
 * Devuelve { disclosures, digests }. Los digests se ordenan para que su posición
 * no revele a qué dato corresponde cada uno.
 */
export function crearDisclosures(datos) {
    const creadas = Object.entries(datos).map(([nombre, valor]) => crearDisclosure(nombre, valor));
    return {
        disclosures: creadas.map((c) => c.disclosure),
        digests: creadas.map((c) => c.digest).sort(),
    };
}
