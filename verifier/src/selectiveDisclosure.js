/*
 * verifier/src/selectiveDisclosure.js: comprueba los datos que la wallet ha decidido enseñar
 * (divulgación selectiva al estilo SD-JWT; la idea completa está explicada en issuer/src/routes/selectiveDisclosure.js).
 *
 * La credencial firmada por el issuer no lleva los datos del estudiante en claro, solo sus hashes
 * (credentialSubject._sd). Los datos llegan aparte, dentro de la presentación, como "disclosures":
 *     disclosure = base64url( JSON [salt, nombre, valor] )
 * Un dato es auténtico si el hash SHA-256 de su disclosure está en la lista _sd que firmó el issuer.
 *
 * La única función, comprobarDisclosures, la llama POST /presentations de verifier/src/index.js
 * después de verificar la firma de la credencial (así se sabe que la lista _sd es la del issuer).
 */
import { createHash } from "node:crypto";

/*
 * comprobarDisclosures(vc, disclosures)
 *   - vc: la credencial ya verificada (firma correcta e issuer de confianza)
 *   - disclosures: lista de disclosures que venía en la presentación (puede estar vacía)
 *
 * Devuelve { datos } con los datos enseñados (p. ej. { name: "Gabriel Calvo", degree: "..." }),
 * o { motivo } con el código del motivo si hay que denegar el acceso.
 */
export function comprobarDisclosures(vc, disclosures = []) {
    const hashesFirmados = vc.credentialSubject?._sd;
    if (!Array.isArray(hashesFirmados) || !Array.isArray(disclosures)) {
        return { motivo: "divulgacion_invalida" };
    }

    const datos = {};
    for (const disclosure of disclosures) {
        // 1. El hash de la disclosure tiene que ser uno de los que firmó el issuer.
        //    Si alguien cambia el valor (o el salt), el hash cambia y ya no está en la lista
        const hash = createHash("sha256").update(String(disclosure)).digest("base64url");
        if (!hashesFirmados.includes(hash)) {
            return { motivo: "divulgacion_invalida" };
        }

        // 2. Decodifica la disclosure: [salt, nombre, valor]
        let partes;
        try {
            partes = JSON.parse(Buffer.from(disclosure, "base64url").toString("utf8"));
        } catch {
            return { motivo: "divulgacion_invalida" };
        }
        if (!Array.isArray(partes) || partes.length !== 3 || typeof partes[1] !== "string") {
            return { motivo: "divulgacion_invalida" };
        }
        const [, nombre, valor] = partes;

        // 3. Una disclosure no puede pisar el titular (id) ni la lista de hashes, ni repetir un dato
        if (nombre === "id" || nombre === "_sd" || nombre in datos) {
            return { motivo: "divulgacion_invalida" };
        }
        datos[nombre] = valor;
    }

    return { datos };
}
