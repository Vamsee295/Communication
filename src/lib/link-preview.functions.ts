import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { fetchPageHead } from "@/lib/safe-fetch";

export interface LinkMetadata {
  url: string;
  title?: string;
  description?: string;
  domain: string;
  imageUrl?: string;
  favicon?: string;
}

// In-memory cache for link metadata
const previewCache = new Map<string, { data: LinkMetadata; timestamp: number }>();
const CACHE_TTL_MS = 1000 * 60 * 60; // 1 hour

/** One capture group, so `text.split(LINK)` puts the links at odd positions. */
export const LINK = /(https?:\/\/[^\s<]+[^<.,:;"')\]\s])/gi;

export function extractUrls(text: string): string[] {
  if (!text) return [];
  const matches = text.match(LINK);
  if (!matches) return [];
  // Return unique valid URLs (max 3)
  const unique = Array.from(new Set(matches));
  return unique.filter((u) => {
    try {
      const parsed = new URL(u);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }).slice(0, 3);
}

export const getLinkPreview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      url: z.string().url().max(2000),
    })
  )
  .handler(async ({ data: { url } }): Promise<LinkMetadata | null> => {
    const cached = previewCache.get(url);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return cached.data;
    }

    try {
      const page = await fetchPageHead(url);
      if (!page) return null;
      const { html } = page;
      const domain = new URL(page.url).hostname.replace(/^www\./, "");

      // Extract OpenGraph / Meta tags
      const getMetaTag = (property: string): string | undefined => {
        const regex1 = new RegExp(`<meta[^>]*property=["'](?:og:)?${property}["'][^>]*content=["']([^"']*)["']`, "i");
        const match1 = html.match(regex1);
        if (match1?.[1]) return match1[1].trim();

        const regex2 = new RegExp(`<meta[^>]*content=["']([^"']*)["'][^>]*property=["'](?:og:)?${property}["']`, "i");
        const match2 = html.match(regex2);
        if (match2?.[1]) return match2[1].trim();

        const regex3 = new RegExp(`<meta[^>]*name=["']${property}["'][^>]*content=["']([^"']*)["']`, "i");
        const match3 = html.match(regex3);
        if (match3?.[1]) return match3[1].trim();

        return undefined;
      };

      // Extract Title
      let title = getMetaTag("title");
      if (!title) {
        const titleMatch = html.match(/<title[^>]*>([^<]*)<\/title>/i);
        if (titleMatch?.[1]) title = titleMatch[1].trim();
      }

      // Extract Description
      const description = getMetaTag("description");

      // Extract Image
      let imageUrl = getMetaTag("image");
      if (imageUrl && !imageUrl.startsWith("http")) {
        try {
          imageUrl = new URL(imageUrl, page.url).href;
        } catch {
          imageUrl = undefined;
        }
      }

      // Favicon
      let favicon = `https://www.google.com/s2/favicons?domain=${domain}&sz=64`;

      const result: LinkMetadata = {
        url,
        title: title ? title.slice(0, 120) : undefined,
        description: description ? description.slice(0, 200) : undefined,
        domain,
        imageUrl,
        favicon,
      };

      // Only cache and return if we extracted meaningful metadata
      if (result.title || result.description || result.imageUrl) {
        if (previewCache.size >= 500) previewCache.clear();
        previewCache.set(url, { data: result, timestamp: Date.now() });
        return result;
      }

      return null;
    } catch {
      return null;
    }
  });
