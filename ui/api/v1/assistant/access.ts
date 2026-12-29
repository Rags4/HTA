import { firestoreQuota } from "../../../server/firestoreQuota.ts";
import { firebaseMode, verifyIdentity } from "../../../server/firebaseIdentity.ts";
import { checkCustomer, protectedRuntime } from "../../../server/security.ts";
import { pilotAllowed } from "../../../server/http.ts";
import type { Env } from "../../../server/providers.ts";
declare const process: { env: Env };

const reserve = firestoreQuota(process.env);
export default {
  async fetch(req:Request) {
    if (firebaseMode(process.env)) {
      if (req.method !== "GET") return new Response(null,{status:405,headers:{Allow:"GET"}});
      const ip = process.env.VERCEL === "1" ? req.headers.get("x-forwarded-for")?.split(",")[0].trim() : null;
      const rejected = await reserve("login",ip || "shared");
      if (rejected) return rejected;
      const valid = !!await verifyIdentity(req);
      return Response.json({status:valid},{status:valid?200:401,headers:{"Cache-Control":"no-store"}});
    }
    if (protectedRuntime(process.env)) {
      if (req.method !== "GET") return new Response(null,{status:405,headers:{Allow:"GET"}});
      return await checkCustomer(req,process.env,fetch,"access") ?? Response.json({status:true},{headers:{"Cache-Control":"no-store"}});
    }
    const allowed = req.method === "GET" && pilotAllowed(req, process.env);
    return Response.json({status:allowed}, {
      status:allowed ? 200 : 401, headers:{"Cache-Control":"private, no-store"},
    });
  },
};
