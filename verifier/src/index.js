// verifier/src/index.js: genera challenges y verifica presentaciones.

// Genera challenges aleatorios.
import { randomBytes } from "node:crypto";
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { agent } from "./agent.js";

dotenv.config();
const app = express();
// Permite peticiones desde otros orígenes.
app.use(cors());
// Permite leer cuerpos JSON de las peticiones.
app.use(express.json());

const port = process.env.PORT || 3002;
const trustedIssuerDid = process.env.TRUSTED_ISSUER_DID;

if (!trustedIssuerDid) {
    console.warn("AVISO: TRUSTED_ISSUER_DID no está definido en .env");
}

/*
 * Guarda temporalmente los challenges en memoria.
 * Al reiniciar el servidor, se borran;
 */
const challenges = new Map();

// Extrae el nonce del JWT para comprobar que el challenge existe, no caducó y no se usó antes
function extractNonceFromJwt(jwt) {
    const parts = jwt.split(".");
    if (parts.length !== 3) return null;

    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return payload.nonce ?? null;
}

// Endpoint para comprobar que el verifier está funcionando.
app.get("/health", (req, res) => {
    res.json({
        status: "ok",
        service: "verifier",
        trustedIssuerDid: trustedIssuerDid || null,
    });
});

/*
 * Crea un challenge aleatorio para que la wallet lo incluya al firmar una presentación.
 */
app.post("/challenges", (req, res) => {
    const challenge = randomBytes(32).toString("hex");
    // Caduca en cinco minutos.
    const expiresAt = Date.now() + 5 * 60 * 1000;

    // Guarda el challenge para poder comprobarlo después.
    challenges.set(challenge, { expiresAt, used: false });
    // Devuelve el challenge a la wallet.
    res.json({ challenge, expiresAt });
});

app.post("/presentations", async (req, res) => {
    const { presentation } = req.body;

    if (!presentation || typeof presentation !== "string") {
        return res.status(400).json({
            accepted: false,
            reason: "presentacion_requerida",
        });
    }

    let challenge;
    try {
        challenge = extractNonceFromJwt(presentation);
    } catch {
        return res.status(400).json({
            accepted: false,
            reason: "jwt_malformado",
        });
    }

    if (!challenge) {
        return res.status(401).json({
            accepted: false,
            reason: "challenge_ausente",
        });
    }

    const stored = challenges.get(challenge);
    if (!stored) {
        return res.status(401).json({
            accepted: false,
            reason: "challenge_desconocido",
        });
    }

    if (Date.now() > stored.expiresAt) {
        challenges.delete(challenge);
        return res.status(401).json({
            accepted: false,
            reason: "challenge_caducado",
        });
    }

    if (stored.used) {
        return res.status(401).json({
            accepted: false,
            reason: "challenge_ya_usado",
        });
    }

    // Marca el challenge como consumido antes de verificar para evitar reenvíos
    stored.used = true;

    try {
        const result = await agent.verifyPresentation({
            presentation,
            challenge,
        });

        if (!result.verified || !result.verifiablePresentation) {
            return res.status(401).json({
                accepted: false,
                reason: "firma_o_presentacion_invalida",
                detail: result.error?.message,
            });
        }

        // Veramo devuelve el resultado de did-jwt-vc: el VP normalizado va un nivel más dentro
        const vp = result.verifiablePresentation.verifiablePresentation;
        const vc = vp?.verifiableCredential?.[0];

        if (!vc) {
            return res.status(401).json({
                accepted: false,
                reason: "sin_credencial",
            });
        }

        // verifyPresentation solo comprueba la firma del VP: la firma del issuer en la VC hay que verificarla aparte
        const vcResult = await agent.verifyCredential({ credential: vc.proof?.jwt ?? vc });
        if (!vcResult.verified) {
            return res.status(401).json({
                accepted: false,
                reason: "firma_credencial_invalida",
                detail: vcResult.error?.message,
            });
        }

        const vcIssuer = typeof vc.issuer === "string" ? vc.issuer : vc.issuer?.id;
        if (!trustedIssuerDid || vcIssuer !== trustedIssuerDid) {
            return res.status(401).json({
                accepted: false,
                reason: "issuer_no_confiable",
            });
        }

        const types = Array.isArray(vc.type) ? vc.type : [vc.type];
        if (!types.includes("FIBStudentCredential")) {
            return res.status(401).json({
                accepted: false,
                reason: "tipo_credencial_invalido",
            });
        }

        if (vc.credentialSubject?.id !== vp.holder) {
            return res.status(401).json({
                accepted: false,
                reason: "holder_no_coincide",
            });
        }

        return res.json({
            accepted: true,
            student: vc.credentialSubject,
        });
    } catch (err) {
        console.error("Error verificando presentación:", err);
        return res.status(401).json({
            accepted: false,
            reason: "error_verificacion",
            detail: err.message,
        });
    }
});

// Inicia el servidor del verifier.
app.listen(port, () => {
    console.log(`Verifier escuchando en http://localhost:${port}`);
});