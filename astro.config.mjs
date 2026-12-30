import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import tailwind from '@astrojs/tailwind';
import mdx from '@astrojs/mdx';
import htmx from 'astro-htmx';
import vercel from '@astrojs/vercel';
import partytown from '@astrojs/partytown';
import icon from 'astro-icon';
import tasks from './src/utils/tasks';
import { readingTimeRemarkPlugin, responsiveTablesRehypePlugin } from './src/utils/frontmatter.mjs';
import { ANALYTICS, SITE } from './src/utils/config.ts';
import react from "@astrojs/react";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const whenExternalScripts = (items = []) => ANALYTICS.vendors.googleAnalytics.id && ANALYTICS.vendors.googleAnalytics.partytown ? Array.isArray(items) ? items.map(item => item()) : [items()] : [];

// https://astro.build/config
export default defineConfig({
  prefetch: true,
  site: SITE.site,
  base: SITE.base,
  trailingSlash: SITE.trailingSlash ? 'always' : 'never',
  output: 'server',
  redirects: {
    '/sitemap.xml': '/sitemap-index.xml',
    // Any non-empty segment. The destination does not use the id.
    '/channel/[id]': {
      status: 301,
      destination: 'https://www.youtube.com/@liwucodes',
    },
  },
  image: {
    // Only the large covers we resize. Other remote images stay on their host.
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'minio-api.dartsmw.com',
        pathname: '/chienda.com/irembo-agents.png',
      },
      {
        protocol: 'https',
        hostname: 'minio-api.dartsmw.com',
        pathname: '/chienda.com/ai-engineering-irembo.png',
      },
      {
        protocol: 'https',
        hostname: 'minio-api.dartsmw.com',
        pathname: '/chienda.com/political-rag.png',
      },
      {
        protocol: 'https',
        hostname: 'pub-a0f6f56fff3c42b9bb30bd2143c99754.r2.dev',
        pathname: '/Gemini_Generated_Image_cgaca7cgaca7cgac.png',
      },
    ],
  },
  adapter: vercel({
    edgeMiddleware: true,
    webAnalytics: {
      enabled: true
    }
  }),
  integrations: [tailwind({
    applyBaseStyles: false
  }), htmx(), sitemap({
    // Pages come from the built routes. Drop noindex archives: tag pages, and
    // blog list pages after the first (/blog/2, /blog/3, ...).
    filter: (page) => {
      try {
        const { pathname } = new URL(page);
        if (pathname === '/tag' || pathname.startsWith('/tag/')) return false;
        if (/^\/blog\/\d+\/?$/.test(pathname)) return false;
        return true;
      } catch {
        return false;
      }
    },
  }), mdx(), icon({
    include: {
      tabler: ['*'],
      'flat-color-icons': ['template', 'gallery', 'approval', 'document', 'advertising', 'currency-exchange', 'voice-presentation', 'business-contact', 'database']
    }
  }), ...whenExternalScripts(() => partytown({
    config: {
      forward: ['dataLayer.push']
    }
  })), tasks(), react()],
  markdown: {
    remarkPlugins: [readingTimeRemarkPlugin],
    rehypePlugins: [responsiveTablesRehypePlugin],
    shikiConfig: {
      themes: {
        light: 'github-light',
        dark: 'github-dark',
      },
    },
  },
  vite: {
    resolve: {
      alias: {
        '~': path.resolve(__dirname, './src')
      }
    }
  }
});
