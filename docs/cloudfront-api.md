# Connect the CloudFront site to the backend

The published frontend is `https://d1vuwiun8n04c3.cloudfront.net/`. On 2026-12-11, `/api/health` returned HTTP 200 with `text/html` and `X-Cache: Error from cloudfront`. The React app expects JSON at `/api/*`; a static S3 origin cannot run the Node backend.

## 1. Deploy the backend

Deploy this repository's `backend` Node service to a public HTTPS host. The process command is `npm start` from `backend`; include the repository's `data` and `models` directories because the API reads them at runtime. Apply the Supabase migrations and set the production environment described in [backend/README.md](../backend/README.md): at minimum `DATABASE_URL`, `OTP_PEPPER`, `FRONTEND_ORIGIN=https://d1vuwiun8n04c3.cloudfront.net`, `COOKIE_SECURE=true`, and an SMS provider. `DEV_FIXED_OTP` is for local development only. Keep all secrets on the backend host.

Check `https://BACKEND_HOST/api/health` before changing CloudFront. It must return `200` and JSON, not an HTML page. `https://BACKEND_HOST/api/me` without a session should return `401` and JSON.

## 2. Add the CloudFront API origin and behavior

In the distribution for `d1vuwiun8n04c3.cloudfront.net`, add the backend HTTPS hostname as a **custom origin**. Leave Origin path empty: the backend already expects URLs beginning with `/api`.

Add a cache behavior with path pattern `api/*` pointing to that origin. Allow `GET, HEAD, OPTIONS, PUT, POST, PATCH, DELETE`; use HTTPS for viewers and origin. Use the managed `CachingDisabled` cache policy. Use an origin request policy that forwards all viewer headers except `Host`, all cookies, and all query strings (for example, `AllViewerExceptHostHeader`). The session cookie, `Origin`, and `Content-Type` must reach the backend. See [CloudFront behavior ordering](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesCacheBehavior.html) and [origin request policies](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/controlling-origin-requests.html).

This app uses `#/` routes, so it does not need a distribution-wide `403` or `404` rewrite to `index.html`. Remove any such custom error response; otherwise real API errors can become HTML. Keep the default behavior on the existing frontend origin.

## 3. Verify

After CloudFront finishes deploying, invalidate `/api/*` if the old HTML response is cached. Then check:

```powershell
Invoke-WebRequest 'https://d1vuwiun8n04c3.cloudfront.net/api/health'
```

The response must have `Content-Type: application/json`. Open the website and sign in after that check passes.
