//issuer/src/index.js: recibe una solicitud y emite credenciales.

// framework que crea el servidor HTTP.
import express from "express";
// permite hacer peticiones a este servidor desde otro puerto o dominio.
import cors from "cors";
// dotenv carga las variables escritas en el archivo .env dentro de process.env.
import dotenv from "dotenv";

// Carga las variables de entorno al iniciar el servidor.
dotenv.config();
const app = express();
// Para que la wallet pueda comunicarse con este servicio.
app.use(cors());

// Convierte el cuerpo JSON de las peticiones en un objeto JavaScript accesible mediante req.body.
app.use(express.json());

/*
 * Endpoint básico de comprobación.
 *
 * Se puede usar para saber si el issuer está encendido:
 * curl http://localhost:3001/health
 */
app.get("/health", (req, res) => {
    res.json({
        status: "ok",
        service: "issuer",
    });
});

//Endpoint que recibirá los datos del estudiante y devolverá una credencial firmada.
app.post("/credentials", (req, res) => {
    // Extrae los datos enviados por la wallet en el cuerpo JSON.
    const { dni, name, grado, especialidad, curso } = req.body;

    /*
     * Comprueba que los datos esenciales están presentes.
     * No debería aceptar una credencial sin DNI o nombre.
     */
    if (!dni || !name || !grado) {
        return res.status(400).json({
            error: "dni, name y grado son obligatorios",
        });
    }

    /*
     * Respuesta temporal.
     *
     * Más adelante, este endpoint:
     * 1. comprobará la autenticación del estudiante;
     * 2. consultará sus datos reales;
     * 3. creará una credencial Verifiable Credential;
     * 4. la firmará con el DID del issuer;
     * 5. almacenará su identificador para permitir revocarla.
     */
    res.json({
        message: "Endpoint listo",
        received: {
            dni,
            name,
            grado,
            especialidad,
            curso,
        },
    });
});

//Obtiene el puerto del archivo .env.
const port = process.env.PORT || 3001;

// Inicia el servidor y deja escuchando peticiones HTTP en el puerto indicado.
app.listen(port, () => {
    console.log(`Issuer escuchando en http://localhost:${port}`);
});