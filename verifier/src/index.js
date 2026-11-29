// verifier/src/index.js: genera challenges y verifica presentaciones.

import express from "express";
import cors from "cors";
// Genera challenges aleatorios.
import { randomBytes } from "node:crypto";
const app = express();

// Permite peticiones desde otros orígenes.
app.use(cors());
// Permite leer cuerpos JSON de las peticiones.
app.use(express.json());

const port = process.env.PORT || 3002;

/*
 * Guarda temporalmente los challenges en memoria.
 * Al reiniciar el servidor, se borran;
 */
const challenges = new Map();

// Endpoint para comprobar que el verifier está funcionando.
app.get("/health", (req, res) => {
    res.json({ status: "ok", service: "verifier" });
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

// Inicia el servidor del verifier.
app.listen(port, () => {
    console.log(`Verifier escuchando en http://localhost:${port}`);
});

app.post("/presentations", (req, res) => {
    const { challenge } = req.body;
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

    // Marca el challenge como consumido antes de continuar.
    stored.used = true;

    return res.json({
        accepted: true,
        challenge,
    });
});