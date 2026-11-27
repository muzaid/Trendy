import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Fast password hashing in tests only; production default is N=2^17.
    env: { PASSWORD_SCRYPT_N: "1024", NODE_ENV: "test" },
    testTimeout: 30000,
    hookTimeout: 60000,
  },
});
