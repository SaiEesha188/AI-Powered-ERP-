import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { AppModule, configureApp } from './app.module.js';
import { loadConfig } from './config.js';

// Run from the repo root or apps/api; the .env file lives at the repo root.
for (const path of ['.env', '../../.env']) {
  if (existsSync(path)) {
    process.loadEnvFile(path);
    break;
  }
}

const config = loadConfig();
const app = configureApp(await NestFactory.create(AppModule, { rawBody: true }));
// Keep idle connections open longer than the proxy in front of us (the web app's /api rewrite,
// a load balancer) keeps them, so it never reuses a socket we have just closed (ECONNRESET → 500).
const server = app.getHttpServer() as import('node:http').Server;
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
await app.listen(config.PORT);
console.log(`API listening on http://localhost:${config.PORT}`);
