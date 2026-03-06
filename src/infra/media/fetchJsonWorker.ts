const [url, timeoutArg] = Bun.argv.slice(2);
const timeoutMs = Number(timeoutArg || 45000);

if (!url) {
  process.stderr.write("Missing URL");
  process.exit(1);
}

const controller = new AbortController();
const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

try {
  const response = await fetch(url, {
    signal: controller.signal,
    headers: {
      Accept: "application/json",
    },
  });

  clearTimeout(timeoutHandle);

  const bodyText = await response.text();
  process.stdout.write(
    JSON.stringify({
      status: response.status,
      bodyText,
    }),
  );
} catch (error: any) {
  clearTimeout(timeoutHandle);

  if (error?.name === "AbortError") {
    process.stderr.write(`TIMEOUT:${timeoutMs}`);
    process.exit(1);
  }

  process.stderr.write(error?.message || "Unknown worker error");
  process.exit(1);
}
