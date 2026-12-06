import { defineConfig } from "orval";

export default defineConfig({
  runningMan: {
    input: {
      target: "../../contracts/v1/openapi.json",
    },
    output: {
      mode: "tags-split",
      target: "./shared/api/generated/endpoints/clients.ts",
      schemas: {
        path: "./shared/api/generated/model",
        type: "zod",
      },
      client: "fetch",
      baseUrl: "",
      override: {
        fetch: {
          runtimeValidation: true,
          useRuntimeFetcher: true,
        },
      },
    },
  },
});
