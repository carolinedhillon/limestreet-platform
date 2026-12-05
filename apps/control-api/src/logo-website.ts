import { BadGatewayException, BadRequestException, NotFoundException } from '@nestjs/common';
import { Parser } from 'htmlparser2';
import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { isIP } from 'node:net';
import * as ipaddr from 'ipaddr.js';
import sharp from 'sharp';
import ICO from 'icojs';

const imageLimit = 1_000_000;

export function imageType(bytes: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  throw new BadRequestException('Choose a PNG, JPEG or WebP image.');
}

function websiteUrl(value: unknown): URL {
  const url = typeof value === 'string' && value.length <= 2048 ? URL.parse(value) : null;
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port || isIP(url.hostname) ||
      url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) {
    throw new BadRequestException('Enter a public HTTPS website URL.');
  }
  url.hash = '';
  return url;
}

async function download(url: URL, limit: number, redirects = 0): Promise<{ bytes: Buffer; url: URL; type: string }> {
  let addresses: Awaited<ReturnType<typeof lookup>>;
  try {
    const results = await lookup(url.hostname, { family: 4, all: true });
    if (!results.length || results.some(result => {
      const address = ipaddr.IPv4.parse(result.address);
      return address.range() !== 'unicast' || address.match(ipaddr.IPv4.parse('198.18.0.0'), 15);
    })) throw new BadRequestException('The website must resolve to a public address.');
    addresses = results[0];
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw new BadGatewayException('The website address could not be resolved.');
  }

  const result = await new Promise<{ status: number; location?: string; type: string; bytes: Buffer }>((resolve, reject) => {
    const req = request({
      hostname: addresses.address, servername: url.hostname, path: url.pathname + url.search,
      headers: { Host: url.host, Accept: 'text/html,image/*,*/*;q=0.8', 'User-Agent': 'Mozilla/5.0 (Limestreet logo finder)', 'Accept-Encoding': 'identity' },
      timeout: 10_000, signal: AbortSignal.timeout(10_000),
    }, response => {
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > limit) response.destroy(new Error('Response too large'));
        else chunks.push(chunk);
      });
      response.on('error', () => reject(new BadGatewayException('The website response was interrupted or too large.')));
      response.on('end', () => resolve({
        status: response.statusCode ?? 0, location: response.headers.location,
        type: response.headers['content-type'] ?? '', bytes: Buffer.concat(chunks),
      }));
    });
    req.on('timeout', () => req.destroy(new Error('Timeout')));
    req.on('error', () => reject(new BadGatewayException('The website could not be reached.')));
    req.end();
  });
  if (result.status >= 300 && result.status < 400 && result.location && redirects < 3) {
    const redirect = URL.parse(result.location, url);
    if (!redirect) throw new BadGatewayException('The website returned an invalid redirect.');
    return download(websiteUrl(redirect.href), limit, redirects + 1);
  }
  if (result.status < 200 || result.status >= 300) throw new BadGatewayException('The website returned an error.');
  return { bytes: result.bytes, url, type: result.type };
}

export async function toPng(buffer: Buffer): Promise<Buffer> {
  try {
    let source: Buffer = buffer;
    if (buffer.length >= 4 && buffer.readUInt16LE(0) === 0 && buffer.readUInt16LE(2) === 1) {
      const images = await ICO.decodeIco(buffer, 'image/png');
      const largest = images.sort((a, b) => (b.width * b.height) - (a.width * a.height))[0];
      if (!largest) throw new Error();
      source = Buffer.from(largest.buffer);
    }
    const png = await sharp(source, { density: 300 }).resize(512, 512, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
    if (!png.length || png.length > imageLimit) throw new Error();
    return png;
  } catch {
    throw new BadRequestException('This image could not be converted to PNG. Upload a PNG instead.');
  }
}

function domainFrom(value: unknown): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  let hostname: string;
  if (!raw) throw new BadRequestException('Enter a website or domain.');
  try {
    hostname = raw.includes('://') ? new URL(raw).hostname : raw.replace(/[/?#].*$/, '').toLowerCase();
  } catch {
    throw new BadRequestException('Enter a domain such as hsbc.com.');
  }
  hostname = hostname.replace(/^www\./, '').toLowerCase();
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(hostname) || isIP(hostname) || hostname === 'localhost') {
    throw new BadRequestException('Enter a public HTTPS website domain.');
  }
  return hostname;
}

async function pageLogos(pageUrl: URL): Promise<string[]> {
  const result = await download(pageUrl, 1_000_000).catch(() => null);
  if (!result?.type.toLowerCase().includes('text/html')) return [];
  const found = new Set<string>();
  const parser = new Parser({
    onopentag(name, attrs) {
      const values = [attrs.src, attrs.dataSrc, attrs.content, attrs.alt, attrs.class, attrs.id].join(' ');
      if (name === 'meta' && /^(og:image|twitter:image)$/i.test(attrs.property ?? attrs.name ?? '') && attrs.content) {
        try { found.add(new URL(attrs.content, result.url).href); } catch {}
      }
      if (name === 'img' && /logo|brand/i.test(values) && attrs.src) {
        try { found.add(new URL(attrs.src, result.url).href); } catch {}
      }
    },
  });
  parser.end(result.bytes.toString('utf8'));
  return [...found].filter(url => !/favicon|\.ico(?:\?|$)/i.test(url)).slice(0, 12);
}

async function siteIcons(pageUrl: URL): Promise<string[]> {
  const result = await download(pageUrl, 1_000_000).catch(() => null);
  if (!result?.type.toLowerCase().includes('text/html')) return [];
  const html = result.bytes.toString('utf8');
  const links = html.match(/<link\b[^>]*>/gi) ?? [];
  return links
    .filter(link => /rel=["'][^"']*(icon|apple-touch-icon)[^"']*["']/i.test(link))
    .map(link => ({
      href: link.match(/href=["']([^"']+)["']/i)?.[1],
      size: Number(link.match(/sizes=["'](\d+)/i)?.[1] ?? (/apple-touch/i.test(link) ? 180 : /svg/i.test(link) ? 512 : 0)),
    }))
    .filter((link): link is { href: string; size: number } => !!link.href)
    .sort((a, b) => b.size - a.size)
    .map(link => { try { return new URL(link.href, result.url).href; } catch { return ''; } })
    .filter(url => !!url);
}

export async function findLogoCandidates(value: unknown): Promise<string[]> {
  const bare = domainFrom(value);
  const clean = bare.includes('.') ? bare : '';
  const candidates = [
    ...(await pageLogos(new URL('https://' + clean + '/'))),
    ...(await pageLogos(new URL('https://www.' + clean + '/'))),
    ...(await siteIcons(new URL('https://' + clean + '/'))),
    ...(await siteIcons(new URL('https://www.' + clean + '/'))),
    `https://${clean}/favicon.ico`,
    `https://${clean}/apple-touch-icon.png`,
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(clean)}&sz=256`,
  ];
  const found: Array<{ url: string; size: number; favicon: boolean }> = [];
  for (const candidate of [...new Set(candidates)]) {
    try {
      const url = websiteUrl(candidate);
      const image = await download(url, imageLimit);
      const png = await toPng(image.bytes);
      const metadata = await sharp(png).metadata();
      const size = Math.min(metadata.width ?? 0, metadata.height ?? 0);
      const favicon = /(?:favicon|google\.com\/s2\/favicons)/i.test(candidate) || /\.ico(?:\?|$)/i.test(candidate);
      found.push({ url: candidate, size, favicon });
      if (found.filter(item => item.favicon).length >= 1 && found.filter(item => !item.favicon).length >= 1) break;
    } catch (error) {
      if (error instanceof BadRequestException && /public|private/i.test(error.message)) throw error;
    }
  }
  if (!found.length) throw new NotFoundException(`No usable logo was found for ${clean}. Upload a PNG, JPEG or WebP instead.`);
  const logo = found.filter(item => !item.favicon).sort((a, b) => b.size - a.size)[0];
  const favicon = found.filter(item => item.favicon).sort((a, b) => b.size - a.size)[0];
  return [...new Set([logo?.url, favicon?.url].filter((url): url is string => !!url))];
}

export async function downloadLogo(value: unknown) {
  const candidate = typeof value === 'string' && value.length <= 2048 ? URL.parse(value) : null;
  if (!candidate) throw new BadRequestException('Choose a valid logo image.');
  const result = await download(websiteUrl(candidate.href), imageLimit);
  const bytes = await toPng(result.bytes);
  return { bytes, mimeType: 'image/png' as const };
}
