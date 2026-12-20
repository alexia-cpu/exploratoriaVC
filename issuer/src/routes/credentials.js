/*
 * issuer/src/routes/credentials.js: crea y firma la credencial de estudiante (FIBStudentCredential).
 *
 * createCredential la llama POST /credentials de issuer/src/index.js cuando un estudiante hace login.
 *
 * Parámetros:
 *   - agent: agente de Veramo del issuer (./agent.js), firma con la clave del issuer
 *   - issuerDid: DID del issuer, queda como emisor de la credencial
 *   - holderDid: DID de la wallet del estudiante, queda como titular (solo esa wallet podrá presentarla)
 *   - datos: datos del estudiante sacados del login simulado (STUDENTS en index.js)
 *   - credentialStatus: dónde mirar si la credencial está revocada (lo crea createStatusEntry en ./statusList.js)
 *
 * Devuelve (es una promesa) { vc, disclosures }:
 *   - vc: la credencial firmada; el JWT está en vc.proof.jwt
 *   - disclosures: los datos del estudiante, uno por disclosure (ver ./selectiveDisclosure.js)
 * Los datos del estudiante NO van en claro dentro de la credencial: solo sus hashes (credentialSubject._sd).
 * La firma cubre todo el contenido (también los hashes): si alguien cambia cualquier cosa, el verifier lo detecta.
 */
import { crearDisclosures } from "./selectiveDisclosure.js";

export async function createCredential(agent, issuerDid, holderDid, datos, credentialStatus) {
    // Una disclosure por dato: la wallet podrá elegir cuáles enseña al verifier
    const { disclosures, digests } = crearDisclosures({
        nia: datos.nia,
        name: datos.name,
        degree: datos.degree,
        speciality: datos.speciality,
        course: datos.course,
    });

    // Estructura de credencial del modelo W3C (Verifiable Credentials 1.1)
    const credential = {
        // Vocabulario del estándar que usa la credencial
        "@context": [
            "https://www.w3.org/2018/credentials/v1",
        ],
        // Tipo de credencial: el verifier solo acepta FIBStudentCredential
        type: ["VerifiableCredential", "FIBStudentCredential"],
        // Quién la emite (el verifier comprueba que sea el issuer de confianza)
        issuer: { id: issuerDid },
        issuanceDate: new Date().toISOString(),
        // Caduca dentro de un año
        expirationDate: new Date(
            Date.now() + 365 * 24 * 60 * 60 * 1000
        ).toISOString(),
        // Sobre quién habla la credencial: id es el DID del titular (va en claro porque el verifier
        // lo necesita para comprobar que quien presenta es el titular) y _sd, los hashes de sus datos
        credentialSubject: {
            id: holderDid,
            _sd: digests,
        },
    };

    // Campo opcional con la posición de la credencial en la lista de revocación
    if (credentialStatus) {
        credential.credentialStatus = credentialStatus;
    }

    // Firma la credencial con la clave del issuer en formato JWT
    const vc = await agent.createVerifiableCredential({
        credential,
        proofFormat: "jwt",
    });
    return { vc, disclosures };
}
