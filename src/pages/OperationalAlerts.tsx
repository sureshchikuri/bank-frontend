import { useState } from "react";
import { Alert, Button, Chip } from "@mui/material";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { get } from "../api/client";

const id=z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const schema=z.array(z.object({id,runId:id,status:z.enum(["PENDING","SENT","FAILED"]),
  attempts:z.number().int().min(0).max(5),createdAt:z.string(),availableAt:z.string(),sentAt:z.string().nullable()})).max(50);
export function OperationalAlerts() {
  const [cursors,setCursors]=useState([0]);
  const cursor=cursors[cursors.length-1];
  const q=useQuery({queryKey:["/admin/reconciliation/alerts",cursor],
    queryFn:async ({signal})=>schema.parse(await get<unknown>("/admin/reconciliation/alerts",{afterId:cursor,limit:50},signal)),
    gcTime:0});
  const rows=q.isSuccess?q.data:[];
  const last=rows.at(-1)?.id;
  return <div role="tabpanel" aria-label="Operational alerts">
    <p>One notification record per completed discrepant run. Pending records wait for the explicitly enabled email worker. Sent means the mail transport accepted the message, not proof of receipt.</p>
    <Button disabled={q.isFetching} onClick={()=>void q.refetch()}>Refresh alerts</Button>
    {q.isLoading&&<p role="status">Loading alerts…</p>}
    {q.isError&&<Alert severity="error">Operational alerts unavailable.</Alert>}
    {q.isSuccess&&<>
      {rows.some(r=>r.status==="FAILED")&&<Alert severity="warning">An alert exhausted delivery attempts on this page. Review the mail configuration and escalate through the approved operations process.</Alert>}
      {!rows.length?<p>No operational alerts on this page.</p>:<div className="scroll"><table>
        <thead><tr>{["Alert ID","Run ID","Delivery status","Attempts","Created","Available for retry","Sent"].map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{rows.map(row=><tr key={row.id}><td>{row.id}</td><td>{row.runId}</td><td><Chip size="small" label={row.status} color={row.status==="FAILED"?"error":row.status==="SENT"?"success":"warning"}/></td>
          <td>{row.attempts}/5</td><td>{new Date(row.createdAt).toLocaleString()}</td><td>{row.status==="PENDING"?new Date(row.availableAt).toLocaleString():"—"}</td><td>{row.sentAt?new Date(row.sentAt).toLocaleString():"—"}</td></tr>)}</tbody>
      </table></div>}
    </>}
    <div className="monitor-toolbar">
      <Button disabled={q.isFetching||cursors.length===1} onClick={()=>setCursors(values=>values.slice(0,-1))}>Previous alerts</Button>
      <span>Alerts page {cursors.length}</span>
      <Button disabled={q.isFetching||rows.length!==50||last===undefined||last<=cursor} onClick={()=>{if(last!==undefined&&last>cursor)setCursors(values=>[...values,last]);}}>Next alerts</Button>
    </div>
  </div>;
}
