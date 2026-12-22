import { WAIVER, WAIVER_SHA256 } from "../../src/lib/consent/waiver";

console.log(JSON.stringify({ version: WAIVER.version, sha256: WAIVER_SHA256 }));
