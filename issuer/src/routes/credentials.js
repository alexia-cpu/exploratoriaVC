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
 * Devuelve (es una promesa) la credencial firmada; el JWT está en .proof.jwt, y es lo que se envía a la wallet.
 * La firma cubre todo el contenido: si alguien cambia cualquier dato, el verifier lo detecta.
 */
export function createCredential(agent, issuerDid, holderDid, datos, credentialStatus) {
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
        // Sobre quién habla la credencial: id es el DID del titular y el resto, sus datos de estudiante
        credentialSubject: {
            id: holderDid,
            nia: datos.nia,
            name: datos.name,
            degree: datos.degree,
            speciality: datos.speciality,
            course: datos.course,
        },
    };

    // Campo opcional con la posición de la credencial en la lista de revocación
    if (credentialStatus) {
        credential.credentialStatus = credentialStatus;
    }

    // Firma la credencial con la clave del issuer y la devuelve en formato JWT
    return agent.createVerifiableCredential({
        credential,
        proofFormat: "jwt",
    });
}
