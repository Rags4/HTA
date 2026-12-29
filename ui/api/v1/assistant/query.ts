import { assistant } from "../../../server/http.ts";

export default { fetch: (request: Request) => assistant(request, false) };
