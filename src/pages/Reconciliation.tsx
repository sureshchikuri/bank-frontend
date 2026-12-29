import { useRef, useState } from "react";
import { Alert, Button, Chip } from "@mui/material";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { api, get } from "../api/client";

const count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const id=count.positive();
const runSchema=z.object({
  id, startedAt:z.string(), completedAt:z.string().nullable(),
  phase:z.enum(["ACCOUNTS","TRANSACTIONS","COMPLETE"]), cursorId:count,
  accountCeiling:count, transactionCeiling:count,
  accountsChecked:count, transactionsChecked:count, discrepancies:count,
});
const findingSchema=z.object({
  id, kind:z.enum(["ACCOUNT","TRANSACTION"]), resourceId:id,
  postingCount:count.nullable(), difference:z.string().regex(/^-?\d+\.\d{2}$/), observedAt:z.string(),
  reviewStatus:z.enum(["OPEN","INVESTIGATING","RESOLVED","DISMISSED"]),reviewReason:z.string().nullable(),reviewedAt:z.string().nullable(),
});
const base="/admin/reconciliation";

type Finding=z.infer<typeof findingSchema>;
const reasons={
  RECHECK_MATCHED:"Independent recheck matched",
  CORRECTION_VERIFIED:"Authorized correction independently verified",
  TRANSIENT_OBSERVATION:"Transient observation verified",
} as const;
type Reason=keyof typeof reasons;

function ReviewAction({row}:{row:Finding}) {
  const client=useQueryClient();
  const [reason,setReason]=useState<Reason|"">("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const lock=useRef(false);
  async function submit() {
    if(lock.current || (row.reviewStatus!=="OPEN" && (row.reviewStatus!=="INVESTIGATING"||!reason)))return;
    lock.current=true;setBusy(true);setError(false);
    const status=row.reviewStatus==="OPEN"?"INVESTIGATING":reason==="TRANSIENT_OBSERVATION"?"DISMISSED":"RESOLVED";
    try {
      await api.post(base+"/findings/"+row.id+"/review",{expectedStatus:row.reviewStatus,status,reason:row.reviewStatus==="OPEN"?null:reason});
      await client.invalidateQueries({queryKey:[base,"findings"]});
      setReason("");
    } catch {
      setError(true);await client.invalidateQueries({queryKey:[base,"findings"]});
    } finally {lock.current=false;setBusy(false);}
  }
  return <div>
    <Chip size="small" label={row.reviewStatus} color={row.reviewStatus==="OPEN"?"warning":"default"}/>
    {row.reviewReason&&<p>{reasons[row.reviewReason as Reason]??row.reviewReason}</p>}
    {row.reviewStatus==="OPEN"&&<Button disabled={busy} onClick={()=>void submit()} aria-label={"Investigate finding "+row.id}>Investigate</Button>}
    {row.reviewStatus==="INVESTIGATING"&&<>
      <label>Disposition for finding {row.id}
        <select value={reason} onChange={e=>setReason(e.target.value as Reason|"")} disabled={busy}>
          <option value="">Select verified disposition</option>
          {Object.entries(reasons).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <Button disabled={!reason||busy} onClick={()=>void submit()}>{reason==="TRANSIENT_OBSERVATION"?"Dismiss finding":"Record disposition"}</Button>
    </>}
    {error&&<Alert severity="error">Review not confirmed. Refresh findings and verify the current status.</Alert>}
  </div>;
}

function Findings({runId}:{runId:number}) {
  const [cursors,setCursors]=useState([0]);
  const cursor=cursors[cursors.length-1];
  const q=useQuery({
    queryKey:[base,"findings",runId,cursor],
    queryFn:async ({signal})=>z.array(findingSchema).max(50).parse(await get<unknown>(base+"/runs/"+runId+"/findings",{afterId:cursor,limit:50},signal)),
    gcTime:0,
  });
  const rows=q.isSuccess?q.data:[];
  const last=rows.at(-1)?.id;
  return <>
    <h2>Findings for run #{runId}</h2>
    <p>Review dispositions record an administrator’s assessment only; they cannot change or repair ledger entries.</p>
    {q.isLoading && <p role="status">Loading findings…</p>}
    {q.isError && <Alert severity="error">Could not load findings.</Alert>}
    {q.isSuccess && (rows.length===0?<p>No discrepancies recorded on this page.</p>:<div className="scroll"><table>
      <thead><tr>{["Type","Internal record ID","Posting count","Difference (INR)","Observed at","Investigation"].map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.map(row=><tr key={row.id}><td>{row.kind}</td><td>{row.resourceId}</td><td>{row.postingCount??"—"}</td><td>{row.difference}</td><td>{new Date(row.observedAt).toLocaleString()}</td><td><ReviewAction row={row}/></td></tr>)}</tbody>
    </table></div>)}
    <div className="monitor-toolbar">
      <Button disabled={q.isFetching||cursors.length===1} onClick={()=>setCursors(values=>values.slice(0,-1))}>Previous findings</Button>
      <span>Findings page {cursors.length}</span>
      <Button disabled={q.isFetching||rows.length!==50||last===undefined||last<=cursor} onClick={()=>{if(last!==undefined&&last>cursor)setCursors(values=>[...values,last]);}}>Next findings</Button>
    </div>
  </>;
}

export function ReconciliationPanel() {
  const client=useQueryClient();
  const [cursors,setCursors]=useState([0]);
  const [selected,setSelected]=useState<number>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const lock=useRef(false);
  const beforeId=cursors[cursors.length-1];
  const query=useQuery({
    queryKey:[base,"runs",beforeId],
    queryFn:async ({signal})=>z.array(runSchema).max(20).parse(await get<unknown>(base+"/runs",{beforeId,limit:20},signal)),
    gcTime:0,
  });
  const rows=query.isSuccess?query.data:[];
  const latest=beforeId===0?rows[0]:undefined;
  const last=rows.at(-1)?.id;
  async function advance(startNew:boolean) {
    if(lock.current||!query.isSuccess||beforeId!==0)return;
    lock.current=true;setBusy(true);setError("");
    try {
      const response=await api.post(base+"/advance",{}, {params:{expectedRunId:latest?.id??0,startNew}});
      const run=runSchema.parse(response.data);
      setSelected(run.id);
      await client.invalidateQueries({queryKey:[base]});
    } catch {
      setError("Could not advance reconciliation. Refresh runs before trying again; another worker may have progressed the scan.");
      await client.invalidateQueries({queryKey:[base]});
    } finally { lock.current=false;setBusy(false); }
  }
  return <div role="tabpanel" aria-label="Reconciliation runs">
    <p>Persistent per-batch observations of the deposit-account ledger. Each run is bounded by record IDs captured at startup; it is not a bank-wide point-in-time snapshot. No balances are changed.</p>
    <div className="monitor-toolbar">
      <Button onClick={()=>void client.invalidateQueries({queryKey:[base]})} disabled={query.isFetching||busy}>Refresh runs</Button>
      {beforeId===0&&query.isSuccess && (latest&&latest.phase!=="COMPLETE"?
        <Button variant="contained" disabled={query.isFetching||busy} onClick={()=>void advance(false)}>Advance next batch</Button>:
        <Button variant="contained" disabled={query.isFetching||busy} onClick={()=>void advance(true)}>Start new run</Button>)}
    </div>
    {busy && <p role="status">Checking next batch…</p>}
    {error&&<Alert severity="error">{error}</Alert>}
    {query.isLoading&&<p role="status">Loading reconciliation runs…</p>}
    {query.isError&&<Alert severity="error">Reconciliation reports unavailable. Confirm the server feature is enabled.</Alert>}
    {query.isSuccess&& <>
      {latest&&latest.discrepancies>0&&<Alert severity="warning">{latest.discrepancies} discrepancies recorded in the latest run. Review findings; do not adjust balances automatically.</Alert>}
      {rows.length===0?<p>No reconciliation runs recorded.</p>:<div className="scroll"><table>
        <thead><tr>{["Run ID","Started","Phase","Accounts checked","Transactions checked","Discrepancies","Details"].map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{rows.map(run=><tr key={run.id}><td>{run.id}</td><td>{new Date(run.startedAt).toLocaleString()}</td>
          <td><Chip size="small" label={run.phase==="COMPLETE"?"Complete":run.phase==="ACCOUNTS"?"Scanning accounts":"Scanning transactions"} color={run.phase==="COMPLETE"?"success":"warning"}/></td>
          <td>{run.accountsChecked}</td><td>{run.transactionsChecked}</td><td>{run.discrepancies}</td>
          <td><Button onClick={()=>setSelected(run.id)} aria-label={"Review findings for run "+run.id}>Findings</Button></td></tr>)}</tbody>
      </table></div>}
      <div className="monitor-toolbar">
        <Button disabled={query.isFetching||busy||cursors.length===1} onClick={()=>{setCursors(values=>values.slice(0,-1));setSelected(undefined);}}>Newer runs</Button>
        <span>Runs page {cursors.length}</span>
        <Button disabled={query.isFetching||busy||rows.length!==20||last===undefined} onClick={()=>{if(last!==undefined){setCursors(values=>[...values,last]);setSelected(undefined);}}}>Older runs</Button>
      </div>
    </>}
    {selected!==undefined&&<Findings key={selected} runId={selected}/>}
  </div>;
}
