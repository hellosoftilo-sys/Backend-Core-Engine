import type { CookieOptions, Response } from 'express';
import type { AppConfig } from '../../config/app.config.js';

export const ACCESS_TOKEN_COOKIE = 'accessToken';
export const REFRESH_TOKEN_COOKIE = 'refreshToken';

function buildBaseCookieOptions(cookies: AppConfig['cookies']): CookieOptions {
  return {
    httpOnly: cookies.httpOnly,
    secure: cookies.secure,
    sameSite: cookies.sameSite,
    path: cookies.path,
    ...(cookies.domain ? { domain: cookies.domain } : {}),
  };
}

export function setAuthCookies(
  res: Response,
  tokens: { accessToken: string; refreshToken: string },
  cookies: AppConfig['cookies'],
): void {
  const baseOptions = buildBaseCookieOptions(cookies);

  res.cookie(ACCESS_TOKEN_COOKIE, tokens.accessToken, {
    ...baseOptions,
    maxAge: cookies.accessMaxAgeMs,
  });

  res.cookie(REFRESH_TOKEN_COOKIE, tokens.refreshToken, {
    ...baseOptions,
    maxAge: cookies.refreshMaxAgeMs,
  });
}

export function clearAuthCookies(
  res: Response,
  cookies: AppConfig['cookies'],
): void {
  const baseOptions = buildBaseCookieOptions(cookies);
  res.clearCookie(ACCESS_TOKEN_COOKIE, baseOptions);
  res.clearCookie(REFRESH_TOKEN_COOKIE, baseOptions);
}
