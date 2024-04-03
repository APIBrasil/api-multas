# Use the official Node.js image as the base image
FROM node:16.14.0-alpine 
# If you're using M1, M2 Mac, try this: 
# FROM  --platform=linux/amd64 node:16.14.0-alpine

# Set the working directory
WORKDIR /usr/src/app

# Copy package.json and package-lock.json
COPY package*.json ./

# Install dependencies
RUN npm install

# Copy the application files
COPY ./dist/* .
RUN cp .env-exemplo .env

# Expose the port
EXPOSE 2222

# Start the application
CMD [ "node", "index.js" ]
