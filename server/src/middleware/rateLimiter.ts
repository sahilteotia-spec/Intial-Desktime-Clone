import rateLimit from 'express-rate-limit';

/**
 * Extract true client IP by traversing X-Forwarded-For and picking the first non-private IP
 */
export function getRealClientIp(req: any): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    const rawList = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    const ips = rawList.split(',').map((ip: string) => ip.trim());
    for (const ip of ips) {
      if (
        ip &&
        !ip.startsWith('10.') &&
        !ip.startsWith('192.168.') &&
        !ip.startsWith('127.') &&
        !/^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(ip)
      ) {
        return ip;
      }
    }
    if (ips.length > 0 && ips[0]) {
      return ips[0];
    }
  }
  return req.headers['x-real-ip'] || req.ip || req.socket?.remoteAddress || '127.0.0.1';
}

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 300, // Limit each IP to 300 requests per 15 minutes
  message: {
    status: 'fail',
    message: 'Too many requests from this IP. Please try again after 15 minutes.',
  },
  keyGenerator: (req) => getRealClientIp(req),
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
});

export const apiRateLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 2500, // Limit each IP to 2,500 requests per minute
  skip: (req) => {
    // Exclude continuous background presence, activity logging, and live dashboard polling
    const p = req.path || '';
    if (
      p.includes('/log-activities') ||
      p.includes('/heartbeat') ||
      p.includes('/online-users') ||
      p.includes('/status') ||
      p.includes('/screenshots')
    ) {
      return true;
    }
    return false;
  },
  keyGenerator: (req) => getRealClientIp(req),
  message: {
    status: 'fail',
    message: 'Rate limit exceeded. Please slow down.',
  },
  standardHeaders: true,
  legacyHeaders: false,
  validate: { xForwardedForHeader: false },
});

