// @vitest-environment jsdom
import { it, expect } from "vitest";
import { api } from "./api/client";

it.each([["60", "Wait 60 seconds."], ["invalid", "Please wait."], ["99999999", "Please wait."]])(
  "reports a bounded wait for 429 (%s) without replaying a payment", async (retry, message) => {
    let calls = 0;
    const notices: string[] = [];
    const listener = (e: Event) => notices.push((e as CustomEvent).detail);
    window.addEventListener("notice", listener);
    try {
      await expect(api.post("/transactions/transfer-by-number", {}, {
        adapter: async config => {
          calls++;
          throw {config, response:{status:429,headers:{"retry-after":retry}}};
        },
      })).rejects.toMatchObject({cause:429});
      expect(calls).toBe(1);
      expect(notices).toEqual(["Too many requests. " + message + " Check transfer status before sending again."]);
    } finally {
      window.removeEventListener("notice", listener);
    }
  }
);
