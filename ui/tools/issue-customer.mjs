import { randomBytes, createHash } from "node:crypto";
const [id,days="7"] = process.argv.slice(2);
if (!id || !/^[a-zA-Z0-9_-]{1,64}$/.test(id) || !/^[1-9]\d?$/.test(days))
  throw Error("Use node tools/issue-customer.mjs customer-id [days 1-99]");
if (!process.stdout.isTTY) throw Error("Use an interactive private terminal");
const code=randomBytes(32).toString("base64url");
const hash=createHash("sha256").update(code).digest("hex");
const expires=new Date(Date.now()+Number(days)*86400000).toISOString();
console.log("Merge this entry into the server HTA_CUSTOMERS JSON");
console.log(JSON.stringify({[hash]:{id,expires}}));
console.log("Private customer code. Share once over a secure channel.");
console.log(code);
