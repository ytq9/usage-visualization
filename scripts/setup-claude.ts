import { installClaudeTap } from "../src/main/claudeSettings";

const result = installClaudeTap();
console.log(result.message);
process.exit(result.ok ? 0 : 1);
