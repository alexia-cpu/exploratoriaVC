const result = await agent.verifyPresentation({
    presentation: vpJwt,
    challenge: expectedChallenge,
    domain: verifierDomain,
});

if (!result.verified) {
    return res.status(401).json({ accepted: false });
}

// Después de verificar la presentación:
// 1. comprobar que el issuer está en la lista de confianza;
// 2. comprobar expiración y fechas;
// 3. consultar si la credencial está revocada;
// 4. verificar que el challenge se ha consumido correctamente.

return res.json({ accepted: true });