FROM node:22-slim
WORKDIR /app
COPY backend/package*.json ./
RUN npm install
COPY backend/src ./src
EXPOSE 10000
CMD ["npm", "start"]
