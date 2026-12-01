import { expect, test } from "@playwright/test";

// The Gmail signature images (scripts/gmail-identity) are hotlinked from every
// sent email: they must load for anyone, and stay out of search.
for (const file of ["as-signature-name.png", "as-signature-name-ut.png"]) {
  test(`${file} serves as a fetchable png marked noindex`, async ({ request }) => {
    const res = await request.get(`/brand/${file}`);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("image/png");
    expect(res.headers()["x-robots-tag"]).toBe("noindex");
  });
}

test("other brand files are not marked noindex", async ({ request }) => {
  const res = await request.get("/brand/as-mark-ink.svg");
  expect(res.status()).toBe(200);
  expect(res.headers()["x-robots-tag"]).toBeUndefined();
});
