import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { agent, issuerDid } from "./agent.js";
import { createCredential } from "./routes/credentials.js";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

// Base de datos simulada del Racó (login de mentira para la demo)
const STUDENTS = new Map([
    [
        "12345678",
        {
            password: "fib",
            nia: "12345678",
            name: "Marc Puig",
            degree: "Grau en Enginyeria Informàtica",
            speciality: "Enginyeria del Software",
            course: 4,
        },
    ],
    [
        "87654321",
        {
            password: "fib",
            nia: "87654321",
            name: "Laura Soler",
            degree: "Grau en Enginyeria Informàtica",
            speciality: "Computació",
            course: 3,
        },
    ],
]);

// Registro en memoria de credenciales emitidas (servirá luego para revocar)
const issuedCredentials = [];

app.get("/health", (req, res) => {
    res.json({
        status: "ok",
        service: "issuer",
        did: issuerDid,
    });
});

app.get("/did", (req, res) => {
    res.json({ did: issuerDid });
});

app.post("/credentials", async (req, res) => {
    const { nia, password, holderDid } = req.body;

    if (!nia || !password || !holderDid) {
        return res.status(400).json({
            error: "nia, password y holderDid son obligatorios",
        });
    }

    const student = STUDENTS.get(String(nia));
    if (!student || student.password !== password) {
        return res.status(401).json({
            error: "Credenciales del Racó incorrectas",
        });
    }

    try {
        const vc = await createCredential(agent, issuerDid, holderDid, student);

        issuedCredentials.push({
            id: issuedCredentials.length,
            nia: student.nia,
            name: student.name,
            holderDid,
            issuedAt: vc.issuanceDate,
        });

        return res.status(201).json({
            credential: vc,
            jwt: vc.proof.jwt,
        });
    } catch (err) {
        console.error("Error emitiendo credencial:", err);
        return res.status(500).json({
            error: "No se pudo firmar la credencial",
        });
    }
});

const port = process.env.PORT || 3001;
app.listen(port, () => {
    console.log(`Issuer escuchando en http://localhost:${port}`);
});