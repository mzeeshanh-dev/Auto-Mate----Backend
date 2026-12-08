import { changePasswordInput, deleteAccountInput, loginInput, passwordResetConfirm, passwordResetRequest, preferencesUpdate, profileUpdate, refreshInput, registerInput, type AuthSession } from '@/contracts/auth';
import { forbidden, unauthorized } from '@/server/core/errors';
import { HttpReply, route, type AnyRoute } from '@/server/core/http';
import { ACCESS_COOKIE, ACCESS_TTL_SECONDS, buildCookie, readCookie, REFRESH_COOKIE } from '@/server/core/tokens';
import { accountService } from '@/server/modules/users/account.service';
import { userService } from '@/server/modules/users/user.service';
import { authService } from './auth.service';
import { passwordResetService } from './password-reset.service';
import { REFRESH_TTL_SECONDS } from './session.service';

const STRICT = { max: 10, windowSeconds: 600 };
const WEB_REFRESH_PATH = '/api/v1/auth/web';

/** Browser sessions keep both tokens in HttpOnly cookies; the page never sees them. */
function webReply(session: AuthSession): HttpReply {
  return new HttpReply({ user: session.user }, [
    buildCookie(ACCESS_COOKIE, session.accessToken, ACCESS_TTL_SECONDS),
    buildCookie(REFRESH_COOKIE, session.refreshToken, REFRESH_TTL_SECONDS, WEB_REFRESH_PATH),
  ]);
}

const clearedCookies = () => [buildCookie(ACCESS_COOKIE, '', 0), buildCookie(REFRESH_COOKIE, '', 0, WEB_REFRESH_PATH)];

function requireRefreshCookie(request: Request): string {
  const token = readCookie(request, REFRESH_COOKIE);
  if (!token) throw unauthorized();
  return token;
}

export const authRoutes: AnyRoute[] = [
  route({ method: 'POST', path: '/auth/register', access: 'public', body: registerInput, limit: STRICT, status: 201, handler: ({ body }) => authService.register(body) }),
  route({ method: 'POST', path: '/auth/login', access: 'public', body: loginInput, limit: STRICT, handler: ({ body }) => authService.login(body) }),
  route({ method: 'POST', path: '/auth/refresh', access: 'public', body: refreshInput, limit: { max: 60, windowSeconds: 600 }, handler: ({ body }) => authService.refresh(body.refreshToken) }),
  route({ method: 'POST', path: '/auth/logout', access: 'public', body: refreshInput, handler: ({ body }) => authService.logout(body.refreshToken) }),

  route({
    method: 'POST', path: '/auth/password-reset/request', access: 'public', body: passwordResetRequest, limit: STRICT,
    handler: async ({ body }) => {
      await passwordResetService.request(body.email);
      return { message: 'If that email belongs to an account, a code has been sent.' };
    },
  }),
  route({
    method: 'POST', path: '/auth/password-reset/confirm', access: 'public', body: passwordResetConfirm, limit: STRICT,
    handler: async ({ body }) => {
      await passwordResetService.confirm(body.email, body.code, body.newPassword);
      return { message: 'Password changed. Sign in with the new password.' };
    },
  }),

  route({
    method: 'POST', path: '/auth/web/login', access: 'public', body: loginInput, limit: STRICT,
    handler: async ({ body }) => {
      const session = await authService.login(body);
      if (session.user.role === 'user') {
        await authService.logout(session.refreshToken);
        throw forbidden('This account has no admin access');
      }
      return webReply(session);
    },
  }),
  route({ method: 'POST', path: '/auth/web/refresh', access: 'public', handler: async ({ request }) => webReply(await authService.refresh(requireRefreshCookie(request))) }),
  route({
    method: 'POST', path: '/auth/web/logout', access: 'public',
    handler: async ({ request }) => {
      const token = readCookie(request, REFRESH_COOKIE);
      if (token) await authService.logout(token);
      return new HttpReply(null, clearedCookies());
    },
  }),

  route({ method: 'GET', path: '/users/me', access: 'user', handler: ({ principal }) => userService.get(principal.userId) }),
  route({ method: 'PATCH', path: '/users/me', access: 'user', body: profileUpdate, handler: ({ principal, body }) => userService.updateProfile(principal.userId, body) }),
  route({ method: 'PATCH', path: '/users/me/preferences', access: 'user', body: preferencesUpdate, handler: ({ principal, body }) => userService.updatePreferences(principal.userId, body) }),
  route({
    method: 'POST', path: '/users/me/password', access: 'user', body: changePasswordInput,
    handler: ({ principal, body }) => authService.changePassword(principal.userId, body.currentPassword, body.newPassword),
  }),
  route({
    method: 'POST', path: '/users/me/delete', access: 'user', body: deleteAccountInput,
    handler: async ({ principal, body }) => {
      await authService.assertPassword(principal.userId, body.password);
      await accountService.deleteAccount(principal.userId);
    },
  }),
];
