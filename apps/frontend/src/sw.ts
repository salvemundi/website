/// <reference lib="webworker" />

import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry } from "@serwist/precaching";
import { 
  Serwist, 
  CacheFirst,
  NetworkOnly,
  ExpirationPlugin, 
  CacheableResponsePlugin 
} from "serwist";

declare const self: ServiceWorkerGlobalScope & {
  __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
};

const manifest = self.__SW_MANIFEST;

const serwist = new Serwist({
  precacheEntries: manifest,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  disableDevLogs: true,
  runtimeCaching: [
    {
      matcher: ({ url }) => url.pathname.startsWith("/api/assets/"),
      handler: new CacheFirst({
        cacheName: "directus-assets",
        plugins: [
          new CacheableResponsePlugin({
            statuses: [0, 200]
          }),
          new ExpirationPlugin({
            maxEntries: 200,
            maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
          }),
        ]
      })
    },
    {
      matcher: ({ url }) => url.pathname === "/_next/image",
      handler: new CacheFirst({
        cacheName: "next-image-cache",
        plugins: [
          new CacheableResponsePlugin({
            statuses: [0, 200]
          }),
          new ExpirationPlugin({
            maxEntries: 200,
            maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
          }),
        ]
      })
    },
    {
      matcher: ({ url }) => {
        return url.pathname.startsWith("/img/");
      },
      handler: new CacheFirst({
        cacheName: "local-images",
        plugins: [
          new CacheableResponsePlugin({
            statuses: [0, 200] }),
          new ExpirationPlugin({
            maxEntries: 50,
            maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
          }),
        ] }) },
    {
      matcher: ({ request, url }) => {
        return request.mode === 'navigate' ||
               request.headers.get('RSC') === '1' ||
               url.searchParams.has('_rsc') ||
               (url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/assets/'));
      },
      handler: new NetworkOnly()
    },
    {
      method: 'POST',
      matcher: ({ request }) => request.method === 'POST',
      handler: new NetworkOnly()
    },
    ...defaultCache,
  ] });

serwist.addEventListeners();