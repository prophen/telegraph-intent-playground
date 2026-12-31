import { test, expect } from "@playwright/test";
import { starters, normalize, sample } from "../lib/model";
const items = starters.map(({ id }, i) => ({
  intent_id: id,
  description: "Example " + i,
  family: "Topic " + i,
  lifecycle_state: i === 1 ? "registered" : "active",
  miner_count: i * 25 + 5,
  class: i ? "judgment" : "deterministic",
}));
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const item = items.find((i) => path.endsWith(i.intent_id));
    if (item) {
      const starter = starters.find((s) => s.id === item.intent_id)!;
      return route.fulfill({
        json: {
          ...item,
          miners: [],
          request:
            item.lifecycle_state === "active"
              ? {
                  params: [
                    {
                      name: Object.keys(starter.params)[0],
                      type: "string",
                      required: true,
                    },
                  ],
                }
              : null,
        },
      });
    }
    if (path === "/api/ask") {
      const { execution, request } = route.request().postDataJSON();
      if (execution !== "mock")
        return route.fulfill({
          status: 504,
          json: { error: "Timeout; may be billed." },
        });
      const upstream = sample(request);
      return route.fulfill({
        json: {
          upstream,
          data: normalize(upstream),
          request,
          mode: "mock",
          roundTripMs: 2,
        },
      });
    }
    return route.fulfill({
      json: path === "/api/config" ? { shared: false } : { intents: items },
    });
  });
});
test("filter intersection and null schemas", async ({ page }) => {
  await page.goto("/");
  await page.getByText("Filters & sort").click();
  await page.getByLabel("Lifecycle").selectOption("registered");
  await page.getByLabel("Class").selectOption("judgment");
  await page.getByLabel("Family").selectOption("Topic 1");
  await page.getByLabel("Minimum miners").selectOption("10");
  await page.getByLabel("Search Intents").fill("example");
  await expect(page.locator(".rows button")).toHaveCount(1);
  await page.locator(".rows button").click();
  await expect(page.getByText("Structured", { exact: true })).toBeDisabled();
  await expect(page.getByLabel("Question")).toBeVisible();
});
test("keyboard run, receipt, frozen history and redacted visitor errors", async ({
  page,
}) => {
  await page.goto("/");
  const entry = page.getByLabel("location", { exact: true });
  await expect(entry).toHaveValue("Sacramento");
  await entry.press("Enter");
  await page.getByText("View receipt").click();
  await expect(page.getByText("Look up signal")).toBeDisabled();
  await entry.fill("Paris");
  const receipt = page.getByRole("tab", { name: "Receipt" });
  await receipt.focus();
  await receipt.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page.locator("#explorer pre")).toContainText("Paris");
  await page.getByRole("checkbox").check();
  await expect(page.locator("#explorer pre")).toContainText("Sacramento");
  await page.getByLabel("Credentials").selectOption("visitor");
  const sentinel = "anjoman_" + "test_marker";
  await page.getByLabel("Anjoman API key").fill(sentinel);
  await entry.press("Enter");
  await expect(page.locator("#issue")).toContainText("billed");
  await expect(page.locator("#explorer")).not.toContainText("Sample miner");
  await expect(entry).toHaveValue("Paris");
  expect(
    await page.evaluate(() =>
      JSON.stringify([
        localStorage,
        sessionStorage,
        document.cookie,
        document.body.innerText,
        location.href,
      ]),
    ),
  ).not.toContain(sentinel);
});
for (const width of [320, 390, 768, 1024, 1440]) {
  test("run example without overflow " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 840 });
    await page.goto("/");
    if (width < 768)
      await page.getByRole("button", { name: "Request", exact: true }).click();
    await page.getByLabel("location", { exact: true }).fill("Seattle");
    const sent = page.waitForRequest("**/api/ask");
    await page.getByRole("button", { name: /Starter examples/ }).click();
    await page
      .getByRole("button", { name: "Run mock", exact: true })
      .first()
      .click();
    expect((await sent).postDataJSON()).toEqual({
      execution: "mock",
      request: { intent: starters[0].id, params: starters[0].params },
    });
    await expect(page.getByText("Sample miner")).toBeVisible();
    await expect(page.getByText("Round trip")).toBeVisible();
    await expect(page.locator(".submitted")).toContainText("Sacramento");
    await expect(page.getByText("Miner execution")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.getByRole("button", { name: "View receipt" }).press("Enter");
    const receipt = page.getByRole("tab", { name: "Receipt" });
    await expect(receipt).toBeFocused();
    await expect(receipt).toBeInViewport();
  });
}
for (const [state, count] of [
  ["active", 0],
  ["registered", 3],
] as const) {
  test(
    "blocks unavailable structured run but not plain or mock: " + state,
    async ({ page }) => {
      await page.route("**/api/intents", (route) =>
        route.fulfill({
          json: {
            intents: [
              { ...items[0], lifecycle_state: state, miner_count: count },
            ],
          },
        }),
      );
      await page.goto("/");
      await expect(page.getByLabel("location", { exact: true })).toHaveValue(
        "Sacramento",
      );
      await page.getByLabel("Credentials").selectOption("visitor");
      await expect(page.locator(".primary")).toBeDisabled();
      await page.getByRole("button", { name: /Starter examples/ }).click();
      await expect(
        page
          .locator("article")
          .first()
          .getByText(/Run live/),
      ).toBeDisabled();
      await page.getByRole("tab", { name: "Plain language" }).click();
      await expect(page.locator(".primary")).toBeEnabled();
      await page.getByRole("tab", { name: "Structured" }).click();
      await page.getByLabel("Credentials").selectOption("mock");
      await page.locator(".primary").click();
      await expect(page.getByText("Sample miner")).toBeVisible();
    },
  );
}
test("blank questions stay local and edits clear stale errors", async ({
  page,
}) => {
  let calls = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/ask")) calls++;
  });
  await page.goto("/");
  await page.getByRole("tab", { name: "Plain language" }).click();
  const q = page.getByLabel("Question");
  await q.fill("    ");
  await page.locator(".primary").click();
  await expect(page.locator("#issue")).toContainText("Enter a question");
  await q.fill("hello");
  await expect(page.locator("#issue")).toHaveCount(0);
  await page.getByLabel("Credentials").selectOption("visitor");
  await page.locator(".primary").click();
  await expect(page.locator("#issue")).toBeVisible();
  await page.getByLabel("Credentials").selectOption("mock");
  await expect(page.locator("#issue")).toHaveCount(0);
  await expect(q).toHaveValue("hello");
  expect(calls).toBe(0);
  await page.getByRole("button", { name: /Starter examples/ }).click();
  await page
    .getByRole("button", { name: "Run mock", exact: true })
    .first()
    .click();
  await expect(page.getByText("Sample miner")).toBeVisible();
  await expect(q).toHaveValue("hello");
});
test("copy feedback belongs to displayed snippet; invalid drafts cannot be copied", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async () => {} },
    }),
  );
  await page.goto("/");
  const location = page.getByLabel("location", { exact: true });
  await expect(location).toHaveValue("Sacramento");
  await page.getByRole("tab", { name: "Code", exact: true }).click();
  const explorer = page.locator("#explorer");
  await explorer.getByText("Copy", { exact: true }).click();
  await expect(explorer.getByText("Copied")).toBeVisible();
  await page.getByRole("tab", { name: "TypeScript" }).click();
  await expect(explorer.getByText("Copy", { exact: true })).toBeVisible();
  await expect(explorer.locator("pre")).toContainText("ESM");
  await location.fill("");
  await expect(explorer.locator("pre")).toHaveCount(0);
  await expect(explorer).toContainText("location is required");
  await expect(page.locator(".runner .code button")).toBeDisabled();
  await page.getByRole("tab", { name: "MCP" }).click();
  await expect(explorer.locator("pre")).toHaveCount(1);
  await expect(explorer.locator("pre")).toContainText("mcpServers");
  await explorer.getByText("Copy", { exact: true }).click();
  await expect(explorer.getByText("Copied")).toBeVisible();
  await expect(explorer).toContainText("location is required");
});
test("history distinguishes drafts, keeps tabs and recalls submitted code", async ({
  page,
}) => {
  await page.goto("/");
  const field = page.getByLabel("location", { exact: true });
  await expect(field).toHaveValue("Sacramento");
  for (const city of ["Oslo", "Seattle"]) {
    await field.fill(city);
    await page.locator(".primary").click();
    await expect(page.getByText("Sample miner")).toBeVisible();
  }
  await page.getByRole("tab", { name: "Raw JSON" }).click();
  await page.locator("#history summary").click();
  const oslo = page.locator("#history .row").filter({ hasText: "Oslo" });
  await oslo.click();
  await expect(oslo).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#explorer pre")).toContainText("Oslo");
  await page.getByRole("tab", { name: "Code", exact: true }).click();
  await expect(page.locator("#explorer pre")).toContainText("Oslo");
  await expect(field).toHaveValue("Seattle");
  await page.getByRole("button", { name: "Clear run history" }).click();
  await expect(
    page.getByText("Run history cleared. Draft unchanged."),
  ).toBeVisible();
  await expect(field).toHaveValue("Seattle");
});
test("catalog restores selections and edits; never serializes search or request", async ({
  page,
}) => {
  await page.goto("/");
  const field = page.getByLabel("location", { exact: true });
  await expect(field).toHaveValue("Sacramento");
  await field.fill("Kyoto");
  const search = page.getByLabel("Search Intents");
  await search.fill("  Example 2  ");
  await expect(page.locator(".rows button")).toHaveCount(1);
  await expect(page.getByText("Show selected Intent")).toBeVisible();
  await page.getByText("Show selected Intent").click();
  await page
    .locator(".rows button")
    .filter({ hasText: "CODE_REVIEW_GENERAL" })
    .click();
  await expect(page.getByLabel("code", { exact: true })).toBeVisible();
  await page
    .locator(".rows button")
    .filter({ hasText: "VULNERABILITY_TRIAGE_GENERAL" })
    .click();
  await expect(page.getByLabel("cve_id", { exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel("code", { exact: true })).toBeVisible();
  await page.goBack();
  await expect(field).toHaveValue("Kyoto");
  await page.getByText("Filters & sort").click();
  await page.getByLabel("Minimum miners").selectOption("50");
  await page.getByLabel("Sort by").selectOption("Miner count");
  await search.fill("secret words");
  expect(decodeURIComponent(page.url())).not.toMatch(/Kyoto|secret|Example/);
  await page.reload();
  await expect(page.locator(".rows button")).toHaveCount(2);
  await expect(search).toHaveValue("");
  await expect(page.getByLabel("Sort by")).toHaveValue("Miner count");
});
test("unknown link recovers to search", async ({ page }) => {
  await page.goto("/?intent=NOT_FOUND");
  await page.getByText("Browse catalog").click();
  await expect(page.getByLabel("Search Intents")).toBeFocused();
});
test("preserves drafts between starter loads and labels sample context", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto("/");
  const field = page.getByLabel("location", { exact: true });
  await expect(field).toHaveValue("Sacramento");
  await expect(page.locator(".primary")).toBeInViewport();
  await field.fill("Oslo");
  for (const index of [2, 0]) {
    await page.getByRole("button", { name: /Starter examples/ }).click();
    await page
      .getByRole("button", { name: "Load example" })
      .nth(index)
      .press("Enter");
    await expect(page.locator("#Request")).toBeFocused();
    await expect(
      page.getByLabel(index ? "code" : "location", { exact: true }),
    ).toBeVisible();
  }
  await expect(field).toHaveValue("Oslo");
  await page.locator(".primary").click();
  await expect(page.getByText(/Fixed sample output/)).toBeVisible();
  await field.fill("Paris");
  await expect(page.getByText(/Draft differs/)).toBeVisible();
  await page.getByText(/Prior run · submitted input/).click();
  await expect(page.locator(".results details pre").first()).toContainText(
    "Oslo",
  );
});

test("reload restores public search and sort but not draft or key-like input", async ({
  page,
}) => {
  await page.goto("/");
  const search = page.getByLabel("Search Intents");
  const field = page.getByLabel("location", { exact: true });
  await expect(field).toHaveValue("Sacramento");
  await field.fill("private draft");
  await search.fill("Example 2");
  await page.getByText("Filters & sort").click();
  await page.getByLabel("Sort by").selectOption("Miner count");
  expect(decodeURIComponent(page.url())).not.toContain("Example");
  expect(
    await page.evaluate(() => JSON.stringify(history.state)),
  ).not.toContain("private draft");
  await page.reload();
  await expect(search).toHaveValue("Example 2");
  await expect(page.locator(".rows button")).toHaveCount(1);
  await expect(field).toHaveValue("Sacramento");
  await search.fill("anjoman_test_placeholder");
  expect(
    await page.evaluate(() => JSON.stringify(history.state)),
  ).not.toContain("anjoman_");
});
test("Back and Forward restore the search used to select each Intent", async ({
  page,
}) => {
  await page.goto("/");
  const search = page.getByLabel("Search Intents");
  await expect(page.locator(".rows button")).toHaveCount(4);
  for (const term of ["code", "vulnerability"]) {
    await search.fill(term);
    await page.locator(".rows button").click();
    await expect(page.locator(".rows [aria-pressed=true]")).toHaveCount(1);
  }
  await page.goBack();
  await expect(search).toHaveValue("code");
  await expect(page.locator(".rows [aria-pressed=true]")).toContainText(
    "CODE_REVIEW",
  );
  await page.goForward();
  await expect(search).toHaveValue("vulnerability");
  await expect(page.locator(".rows [aria-pressed=true]")).toContainText(
    "VULNERABILITY",
  );
});
test("Back to Browse clears the selection and runnable form even after reload", async ({
  page,
}) => {
  await page.goto("/?intent=NOT_FOUND");
  await page.getByText("Browse catalog").click();
  await page.getByLabel("Search Intents").fill("academic");
  await page.locator(".rows button").click();
  await expect(page.getByLabel("Question", { exact: true })).toBeVisible();
  await page.goBack();
  for (const reload of [false, true]) {
    if (reload) await page.reload();
    await expect(page.locator(".rows button")).toHaveCount(4);
    await expect(page.locator(".rows [aria-pressed=true]")).toHaveCount(0);
    await expect(page.locator(".runner")).not.toContainText(
      "ACADEMIC_SEARCH_GENERAL",
    );
    await expect(page.locator(".primary")).toBeDisabled();
  }
  await page.goForward();
  await expect(page.getByLabel("Question", { exact: true })).toBeVisible();
});
test("catalog failure on refresh allows immediate plain mock and keeps Retry", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByLabel("location", { exact: true })).toBeVisible();
  await page.route(
    "**/api/intents",
    (route) => route.fulfill({ status: 503, json: { error: "Offline" } }),
    { times: 1 },
  );
  await page.reload();
  const retry = page.getByRole("button", { name: "Retry" });
  await expect(retry).toBeVisible();
  await expect(
    page.getByRole("tab", { name: "Plain language" }),
  ).toHaveAttribute("aria-selected", "true");
  const question = page.getByLabel("Question", { exact: true });
  await question.fill("How warm is it?");
  const preview = page.locator(".runner .code pre").first();
  await expect(preview).toContainText('"query": "How warm is it?"');
  await expect(preview).not.toContainText('"intent"');
  const sent = page.waitForRequest("**/api/ask");
  await page.locator(".primary").click();
  expect((await sent).postDataJSON()).toEqual({
    execution: "mock",
    request: { query: "How warm is it?" },
  });
  await expect(page.getByText("Sample miner")).toBeVisible();
  await expect(
    page.getByText(/Could not load the public catalog/),
  ).toBeVisible();
  await retry.click();
  await expect(page.getByLabel("location", { exact: true })).toBeVisible();
  await expect(retry).toHaveCount(0);
});
test("history comparisons retain expanded payments and MCP with submitted arguments", async ({
  page,
}) => {
  await page.goto("/");
  for (const city of ["Oslo", "Seattle"]) {
    await page.getByLabel("location", { exact: true }).fill(city);
    await page.locator(".primary").click();
    await expect(page.getByText("Sample miner")).toBeVisible();
  }
  await page.getByRole("tab", { name: "Receipt" }).click();
  await page.getByText("Route and payment details").click();
  await page.locator("#history summary").click();
  const history = page.locator("#history .row");
  await history.filter({ hasText: "Oslo" }).click();
  await expect(
    page.getByRole("heading", { name: "Payment receipt" }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Code", exact: true }).click();
  const mcp = page.getByRole("tab", { name: "MCP" });
  await mcp.click();
  for (const city of ["Seattle", "Oslo"]) {
    await history.filter({ hasText: city }).click();
    await expect(mcp).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#explorer pre").last()).toContainText(city);
  }
  await page.getByRole("tab", { name: "Receipt" }).click();
  await expect(
    page.getByRole("heading", { name: "Payment receipt" }),
  ).toBeVisible();
  await page.getByText("Route and payment details").click();
  await history.filter({ hasText: "Seattle" }).click();
  await expect(
    page.getByRole("heading", { name: "Payment receipt" }),
  ).not.toBeVisible();
});
test("Original receipt keeps open and closed preferences but replaces masked data on each history switch", async ({
  page,
}) => {
  await page.route("**/api/ask", (route) => {
    const { request } = route.request().postDataJSON();
    const city = request.params.location;
    const sampleRun = sample(request);
    const upstream = {
      ...sampleRun,
      receipt: {
        ...sampleRun.receipt,
        receipt_hash: "receipt-" + city,
        payer: "private-" + city,
      },
    };
    return route.fulfill({
      json: {
        upstream,
        data: normalize(upstream),
        mode: "shared",
        request,
        roundTripMs: 1,
      },
    });
  });
  await page.goto("/");
  for (const city of ["Oslo", "Seattle"]) {
    await page.getByLabel("location", { exact: true }).fill(city);
    await page.locator(".primary").click();
    await expect(page.getByText("Sample miner")).toBeVisible();
  }
  await page.getByRole("tab", { name: "Receipt" }).click();
  await page.getByText("Route and payment details").click();
  await page.locator("#history summary").click();
  const original = page.getByText("Original receipt", { exact: true });
  const receipt = page.locator("#explorer details details pre");
  await expect(receipt).toBeHidden();
  for (const open of [true, false]) {
    await original.press("Enter");
    for (const city of ["Oslo", "Seattle"]) {
      await page.locator("#history .row").filter({ hasText: city }).click();
      await expect(receipt).toContainText("receipt-" + city);
      await expect(receipt).toBeVisible({ visible: open });
      await expect(receipt).toContainText("Masked");
      await expect(page.locator("#explorer")).not.toContainText("private-");
      await expect(receipt).not.toContainText(
        city === "Oslo" ? "Seattle" : "Oslo",
      );
    }
  }
});
test("augmented shared responses are masked in Raw JSON, clipboard and recalled runs", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text: string) => {
          document.body.dataset.copied = text;
        },
        readText: async () => document.body.dataset.copied,
      },
    }),
  );
  await page.route("**/api/ask", (route) => {
    const { request } = route.request().postDataJSON();
    const city = request.params.location;
    const base = sample(request);
    const upstream = {
      ...base,
      receipt: {
        ...base.receipt,
        payer: "private-" + city,
        receipt_hash: "receipt-" + city,
      },
      extra: [{ payerAddress: "sensitive-" + city }],
    };
    return route.fulfill({
      json: {
        mode: "shared",
        request,
        upstream,
        data: normalize(upstream),
        roundTripMs: 1,
      },
    });
  });
  await page.goto("/");
  for (const city of ["Oslo", "Seattle"]) {
    await page.getByLabel("location", { exact: true }).fill(city);
    await page.locator(".primary").click();
    await expect(page.getByText("Sample miner")).toBeVisible();
  }
  await page.getByRole("tab", { name: "Raw JSON" }).click();
  await page.locator("#history summary").click();
  for (const city of ["Seattle", "Oslo", "Seattle"]) {
    const raw = page.locator("#explorer pre");
    await expect(raw).toContainText("receipt-" + city);
    await expect(raw).not.toContainText(/private-|sensitive-/);
    await page.locator("#explorer .code button").click();
    await expect(page.locator("#explorer .code button")).toContainText(
      "Copied",
    );
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toEqual(await raw.textContent());
    expect(JSON.parse(text)).toMatchObject({
      receipt: { payer: "Masked" },
      extra: [{ payerAddress: "Masked" }],
    });
    await page
      .locator("#history .row")
      .filter({ hasText: city === "Seattle" ? "Oslo" : "Seattle" })
      .click();
  }
});
