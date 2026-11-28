# VYBE mobile (Expo) — kickoff

A React Native app (Expo Router) that talks to the same `/api/v1` as the web app and reuses `@vybe/domain` for validation.

**Status: scaffold.** The source is written, but its dependencies are not installed by default and it has **not been run on a device yet**. It's kept outside the pnpm workspace so `pnpm install` at the repo root stays small.

## What's here

| Screen | File | Notes |
|---|---|---|
| Feed (For You) | `app/index.tsx` | Vertical paging. Only the visible video plays. "Sponsored" labels match the web. |
| Log in | `app/login.tsx` | Email and password, then the authenticator code if two-step verification is on. Same API and rules as the web. |
| My rewards | `app/rewards.tsx` | Read-only wallet with the same status labels. Claiming opens the web flow for now. |

**Sessions** use the same httpOnly cookie as the web: React Native's networking keeps cookies per host, so no token is stored in JavaScript. The API's CSRF Origin check only applies to browser requests that send an `Origin` header.

## Run it

```bash
cd apps/mobile
npm install            # or: pnpm install --ignore-workspace
npx expo install --fix # aligns native package versions with the installed Expo SDK
npx expo start         # scan the QR code with Expo Go
```

**API address.** Set `expo.extra.apiBaseUrl` in `app.json` to the **web** origin, which proxies `/api` to the API service. A phone can't reach `localhost` on your computer, so use your machine's LAN address, for example `http://192.168.1.20:3000`. If you do, also add that origin to the API's `WEB_ORIGIN`.

## Next steps (not built yet)

- Push notifications: an APNs/FCM adapter in the API, and the "Push" channel in notification settings.
- Native claim flow, inbox, competitions entry, stories and live.
- Upload and record.
- App Store / Play submission: EAS build profiles, privacy nutrition labels, age rating.
