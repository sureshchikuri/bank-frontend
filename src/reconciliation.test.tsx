// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { api, cache } from "./api/client";
import { ReconciliationPanel } from "./pages/Reconciliation";
afterEach(()=>{cleanup();cache.clear();vi.restoreAllMocks();});
const run={id:4,startedAt:"2026-01-01T00:00:00Z",completedAt:null,phase:"TRANSACTIONS",cursorId:0,accountCeiling:3,transactionCeiling:140,accountsChecked:3,transactionsChecked:0,discrepancies:1};
function mount(){render(<QueryClientProvider client={cache}><ReconciliationPanel/></QueryClientProvider>);}
it("advances the displayed run and shows persisted exact discrepancy details",async()=>{
  let current={...run};
  vi.spyOn(api,"get").mockImplementation(async(url)=>({data:url.endsWith("/findings")?[{id:1,kind:"ACCOUNT",resourceId:5,postingCount:null,difference:"9007199254740993.01",observedAt:run.startedAt,reviewStatus:"OPEN",reviewReason:null,reviewedAt:null}]:[current]}));
  const post=vi.spyOn(api,"post").mockImplementation(async()=>({data:current={...run,phase:"COMPLETE",transactionsChecked:140}}));
  mount();
  await screen.findByText(/1 discrepancies recorded/);
  fireEvent.click(screen.getByRole("button",{name:"Advance next batch"}));
  await screen.findByText("9007199254740993.01");
  expect(post).toHaveBeenCalledWith("/admin/reconciliation/advance",{}, {params:{expectedRunId:4,startNew:false}});
  await screen.findByRole("button",{name:"Start new run"});
});
it("starts an empty history with the expected zero run ID",async()=>{
  vi.spyOn(api,"get").mockResolvedValue({data:[]});
  const post=vi.spyOn(api,"post").mockResolvedValue({data:run});
  mount();
  fireEvent.click(await screen.findByRole("button",{name:"Start new run"}));
  await waitFor(()=>expect(post).toHaveBeenCalledWith("/admin/reconciliation/advance",{}, {params:{expectedRunId:0,startNew:true}}));
});
it("does not offer a start action when the server response is invalid",async()=>{
  vi.spyOn(api,"get").mockResolvedValue({data:[{invalid:true}]});
  mount();
  await screen.findByText(/Reconciliation reports unavailable/);
  expect(screen.queryByRole("button",{name:"Start new run"})).toBeNull();
});

it("requires a verified disposition and never provides a balance-change action",async()=>{
  let reviewStatus="OPEN",reviewReason:string|null=null;
  vi.spyOn(api,"get").mockImplementation(async(url)=>({data:url.endsWith("/findings")?[{id:1,kind:"ACCOUNT",resourceId:5,postingCount:null,difference:"0.01",observedAt:run.startedAt,reviewStatus,reviewReason,reviewedAt:null}]:[run]}));
  const post=vi.spyOn(api,"post").mockImplementation(async(_url,data)=>{
    const d=data as {status:string,reason:string|null};
    reviewStatus=d.status;reviewReason=d.reason;
    return {data:{}};
  });
  mount();
  fireEvent.click(await screen.findByRole("button",{name:"Review findings for run 4"}));
  fireEvent.click(await screen.findByRole("button",{name:"Investigate finding 1"}));
  await screen.findByText("INVESTIGATING");
  expect((screen.getByRole("button",{name:"Record disposition"}) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Disposition for finding 1"),{target:{value:"RECHECK_MATCHED"}});
  fireEvent.click(screen.getByRole("button",{name:"Record disposition"}));
  await screen.findByText("RESOLVED");
  expect(post).toHaveBeenLastCalledWith("/admin/reconciliation/findings/1/review",{expectedStatus:"INVESTIGATING",status:"RESOLVED",reason:"RECHECK_MATCHED"});
  expect(screen.getByText("0.01")).toBeTruthy();
});
