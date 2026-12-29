import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { Env } from "./providers.ts";

const project = "hta-assistant";
const google = createRemoteJWKSet(new URL(
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"
), {timeoutDuration:5000});

export function firebaseMode(env: Env) {
  if (!env.HTA_FIREBASE_AUTH_ENABLED || env.HTA_FIREBASE_AUTH_ENABLED === "false") return false;
  if (env.HTA_FIREBASE_AUTH_ENABLED !== "true") throw Error("Invalid authentication setting");
  return true;
}

export async function verifyIdentity(req: Request, keys: JWTVerifyGetKey = google) {
  const token = /^Bearer ([\w.-]{1,8192})$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) return null;
  try {
    const {payload,protectedHeader} = await jwtVerify(token, keys, {
      algorithms:["RS256"], audience:project, issuer:"https://securetoken.google.com/"+project,
      requiredClaims:["exp","iat","sub","auth_time"], maxTokenAge:"1h",
    });
    const firebase = payload.firebase as {sign_in_provider?:string} | undefined;
    if (!protectedHeader.kid || payload.aud !== project || typeof payload.sub !== "string" ||
        !payload.sub.trim() || payload.sub.length > 128 || typeof payload.auth_time !== "number" ||
        payload.auth_time <= 0 || payload.auth_time > payload.iat! ||
        !["google.com","password"].includes(firebase?.sign_in_provider ?? "")) return null;
    return {uid:payload.sub};
  } catch {
    return null;
  }
}
