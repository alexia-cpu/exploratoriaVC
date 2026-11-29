const credential = {
    issuer : issuerDid,
    issuanceDate: new Date().toISOString(),
    credentialSubject: {
        id: holderDid,
        dni,
        name,
        grado,
        especialidad,
        curso,
    },
};

const signed = await agent.createVerifiableCredential({
    credential,
    proofFormat: 'jwt',
});