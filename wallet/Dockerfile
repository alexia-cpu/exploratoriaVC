# Imagen del servicio: Node 22 (versión del proyecto) en su variante ligera
FROM node:22-slim

WORKDIR /app

# Primero solo las dependencias, para que Docker reaproveche esta capa si no cambian
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Después el código (src/ y, si existe, public/)
COPY . .

# Sin nodemon: en el contenedor se arranca con npm start
CMD ["npm", "start"]
