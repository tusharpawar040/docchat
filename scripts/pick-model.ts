import { config } from "dotenv";

async function main() {
  config({ path: ".env.local" });

  const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!apiKey) {
    throw new Error("GOOGLE_GENERATIVE_AI_API_KEY is missing from .env.local");
  }

  const apiRoot = "https://generativelanguage.googleapis.com/v1beta";
  const modelsResponse = await fetch(`${apiRoot}/models?pageSize=100`, {
    headers: { "x-goog-api-key": apiKey },
    signal: AbortSignal.timeout(15_000),
  });

  if (!modelsResponse.ok) {
    throw new Error(`Model list request failed with HTTP ${modelsResponse.status}`);
  }

  type Model = {
    name: string;
    supportedGenerationMethods?: string[];
  };

  const modelList = (await modelsResponse.json()) as { models?: Model[] };
  const models = (modelList.models ?? []).filter(
    (model) =>
      model.supportedGenerationMethods?.includes("generateContent") &&
      /flash|lite/i.test(model.name),
  );

  const results = await Promise.all(
    models.map(async (model) => {
      const startedAt = performance.now();
      try {
        const response = await fetch(`${apiRoot}/${model.name}:generateContent`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            contents: [{ parts: [{ text: "Say hi" }] }],
          }),
          signal: AbortSignal.timeout(15_000),
        });
        return {
          name: model.name.replace(/^models\//, ""),
          status: response.status,
          latency: Math.round(performance.now() - startedAt),
        };
      } catch {
        return {
          name: model.name.replace(/^models\//, ""),
          status: "ERR",
          latency: Math.round(performance.now() - startedAt),
        };
      }
    }),
  );

  console.table(
    results.map(({ name, status, latency }) => ({
      model: name,
      status,
      "latency (ms)": latency,
    })),
  );

  const successful = results
    .filter((result) => result.status === 200)
    .sort((a, b) => a.latency - b.latency);
  console.log("HTTP 200 models, fastest first:");
  for (const result of successful) {
    console.log(result.name);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
