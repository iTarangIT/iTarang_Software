import { describe, expect, it } from "vitest";
import { progressStreamResponse, readProgressStream } from "../progressStream";

const ok = (data: unknown) => Response.json({ success: true, data });

describe("progressStream", () => {
    it("reports every step and returns the job's answer", async () => {
        const seen: number[] = [];
        const res = progressStreamResponse(async (p) => {
            for (let i = 1; i <= 3; i++) p(i, 3);
            return ok({ affected: 3 });
        });
        expect(await readProgressStream(res, (d) => seen.push(d))).toEqual({ affected: 3 });
        expect(seen).toEqual([0, 1, 2, 3]);
    });

    it("sends the first bytes before the job has finished", async () => {
        let finish!: () => void;
        const gate = new Promise<void>((r) => (finish = r));
        const res = progressStreamResponse(async () => (await gate, ok({})));
        const first = await res.body!.getReader().read();
        expect(first.done).toBe(false);
        finish();
    });

    it("passes on a refusal from inside the job", async () => {
        const res = progressStreamResponse(async () =>
            Response.json({ success: false, error: { message: "Target user is inactive." } }, { status: 400 }),
        );
        await expect(readProgressStream(res)).rejects.toThrow("Target user is inactive.");
    });

    it("keeps working after the browser goes away", async () => {
        let finished = false;
        const res = progressStreamResponse(async (p) => {
            await new Promise((r) => setTimeout(r, 10));
            p(1, 1);
            finished = true;
            return ok({});
        });
        await res.body!.cancel();
        await new Promise((r) => setTimeout(r, 40));
        expect(finished).toBe(true);
    });

    it("reads a plain JSON refusal, and never shows a JSON parse error for an HTML page", async () => {
        await expect(
            readProgressStream(Response.json({ success: false, error: { message: "No" } }, { status: 403 })),
        ).rejects.toThrow("No");
        await expect(
            readProgressStream(new Response("<html> <head>", { status: 504, headers: { "Content-Type": "text/html" } })),
        ).rejects.toThrow(/did not answer properly \(504\)/);
    });

    it("says how far it got when the connection drops", async () => {
        const res = new Response('{"progress":{"done":40,"total":200}}\n{"prog', {
            headers: { "Content-Type": "application/x-ndjson" },
        });
        await expect(readProgressStream(res)).rejects.toThrow("Connection lost after 40 of 200 leads");
    });
});
