FROM node:22-alpine
WORKDIR /simulator
COPY simulator.js fixtures.js profiles.json ./
COPY public ./public
USER node
ENV SIM_HOST=0.0.0.0
EXPOSE 8081 8080
CMD ["node", "simulator.js"]
