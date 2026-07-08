import { restoreClaudeTap } from "../src/main/claudeSettings";

const result = restoreClaudeTap();
console.log(result.message);
process.exit(result.ok ? 0 : 1);
