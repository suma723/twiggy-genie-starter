import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Prevent tests that temporarily mutate shared dish rows from racing each other.
    fileParallelism: false,
  },
});
