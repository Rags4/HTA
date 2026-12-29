import { checkCustomer, protectedRuntime } from "../../../server/security.ts";
import { pilotAllowed } from "../../../server/http.ts";
import type { Env } from "../../../server/providers.ts";
declare const process: { env: Env };

export default {
  async fetch(req:Request) {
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
