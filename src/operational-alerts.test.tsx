// @vitest-environment jsdom
import { afterEach,expect,it,vi } from "vitest";
import { cleanup,render,screen,fireEvent,waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { api,cache } from "./api/client";
import { OperationalAlerts } from "./pages/OperationalAlerts";
afterEach(()=>{cleanup();cache.clear();vi.restoreAllMocks();});
it("shows terminal delivery failure and refreshes without a send action",async()=>{
  const read=vi.spyOn(api,"get").mockResolvedValue({data:[{id:1,runId:7,status:"FAILED",attempts:5,createdAt:"2026-01-01T10:00:00Z",availableAt:"2026-01-01T10:05:00Z",sentAt:null}]});
  render(<QueryClientProvider client={cache}><OperationalAlerts/></QueryClientProvider>);
  await screen.findByText(/exhausted delivery attempts/);
  expect(screen.getByText("5/5")).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Refresh alerts"}));
  await waitFor(()=>expect(read).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole("button",{name:/send email/i})).toBeNull();
});
